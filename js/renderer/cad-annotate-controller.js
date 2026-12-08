/**
 * js/renderer/cad-annotate-controller.js
 *
 * Interactive 2D CAD Dimensioning & Annotations Controller.
 * - DIM_LINEAR: Horizontal / Vertical orthogonal distance dimensions.
 * - DIM_ALIGNED: True aligned segment distance dimensions.
 * - DIM_RADIUS: Circle / Arc radial callout dimensions.
 * - MTEXT: Planar multi-line note annotations (editable in Inspector).
 *
 * Commits native DXF DIMENSION (with anonymous *D<n> blocks) and MTEXT
 * entities via AddEntityCommand for full Undo/Redo, spatial picking, and DXF export.
 */

import { DxfEntity } from '../../formats/dxf/model/dxf-entity.js';
import { AddEntityCommand, CompositeCadCommand } from '../../core/commands/cad/index.js';
import { buildRegularPolygonVertices } from '../../core/geometry/cad-primitive-generators.js';
import { getDocumentUnitLabel } from '../../core/geometry/cad-unit-format.js';
import { CadInlineTextPrompt } from '../ui/cad/cad-inline-text-prompt.js';

export const CadAnnotateTool = Object.freeze({
  DIM_LINEAR: 'DIM_LINEAR',
  DIM_ALIGNED: 'DIM_ALIGNED',
  DIM_RADIUS: 'DIM_RADIUS',
  MTEXT: 'MTEXT',
  LEADER: 'LEADER',
  HATCH: 'HATCH',
});

function fmtDimValue(val, unitSuffix = '') {
  const rounded = Math.abs(val - Math.round(val)) < 1e-2 ? String(Math.round(val)) : val.toFixed(2);
  return unitSuffix ? `${rounded} ${unitSuffix}` : rounded;
}

export class CadAnnotateController {
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    gripController = null,
    snapController = null,
    onPromptChange = null,
    emit = null,
    standaloneKeyEvents = true,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.gripController = gripController;
    this.snapController = snapController;
    this.onPromptChange = onPromptChange || (() => {});
    this.emit = emit || (() => {});
    this._standaloneKeyEvents = standaloneKeyEvents !== false;

    this.activeTool = null;
    this.points = [];
    this.targetCurve = null;
    this.textHeight = 220;
    this.mtextText = 'PIPE NOTE';
    this.leaderText = 'NOTE';
    this.pendingText = 'PIPE NOTE';
    this._explicitMtext = false;
    this._explicitLeader = false;
    this.unitSuffix = 'mm';
    this.unitExplicit = false;
    this.hatchPattern = 'ANSI31'; this.hatchSolid = false; this.hatchAngle = 45; this.hatchScale = 1;
    this._textPrompt = this.container ? new CadInlineTextPrompt({ container: this.container }) : null;

    this.THREE = renderer?.getThree?.() || renderer?._three || (typeof window !== 'undefined' && window.THREE) || null;
    this._previewGroup = null;
    this._initPreviewGroup();

    this._boundHandlers = null;
    if (this.container) this.attachEvents(this.container);
  }

  _initPreviewGroup() {
    if (!this.THREE || !this.renderer) return;
    this._previewGroup = new this.THREE.Group();
    this._previewGroup.name = 'CadAnnotatePreview';
    this._previewGroup.visible = false;
    this.renderer.addOverlayGroup?.(this._previewGroup,{cadOnly:true});
  }

  attachEvents(container) {
    if (!container || typeof window === 'undefined') return;
    this.detachEvents();
    this.container = container;
    this._boundHandlers = {
      click: (ev) => this.handlePointerClick(ev),
      move: (ev) => this.handlePointerMove(ev),
      keydown: (ev) => this.handleKeyDown(ev),
    };
    container.addEventListener('click', this._boundHandlers.click);
    container.addEventListener('pointermove', this._boundHandlers.move);
    if (this._standaloneKeyEvents) window.addEventListener('keydown', this._boundHandlers.keydown);
  }

  detachEvents() {
    if (!this._boundHandlers) return;
    if (this.container) {
      this.container.removeEventListener('click', this._boundHandlers.click);
      this.container.removeEventListener('pointermove', this._boundHandlers.move);
    }
    if (typeof window !== 'undefined') window.removeEventListener('keydown', this._boundHandlers.keydown);
    this._boundHandlers = null;
  }

  isToolActive() {
    return Boolean(this.activeTool);
  }

  _docUnit() {
    return this.unitExplicit ? this.unitSuffix : getDocumentUnitLabel(this.cadSession?.document);
  }

  setPendingText(toolName, text) {
    const clean = String(text || '').trim() || 'NOTE';
    const up = String(toolName || '').toUpperCase();
    if (up === CadAnnotateTool.LEADER) { this.leaderText = clean; this._explicitLeader = true; }
    else { this.mtextText = clean; this.pendingText = clean; this._explicitMtext = true; }
    this._updatePrompt();
  }

  activateTool(toolName, options = {}) {
    const upper = String(toolName || '').toUpperCase();
    if (!Object.values(CadAnnotateTool).includes(upper)) {
      this.cancelTool();
      return false;
    }
    this.activeTool = upper;
    this.points = [];
    this.targetCurve = null;
    this._explicitMtext = false;
    this._explicitLeader = false;
    if (Number.isFinite(options.height) && options.height > 0) this.textHeight = options.height;
    if (typeof options.text === 'string' && options.text.trim()) this.setPendingText(upper, options.text);
    if (typeof options.unitSuffix === 'string') { this.unitSuffix = options.unitSuffix; this.unitExplicit = true; } else { this.unitExplicit = false; }
    if (this.container) this.container.style.cursor = 'crosshair';
    this._updatePrompt();
    this.emit('debug:trace', { scope: 'cad-annotate', event: 'TOOL_ACTIVATE', ok: true, timestamp: Date.now(), details: { tool: upper } });
    return true;
  }

  cancelTool() {
    this._textPrompt?.close?.();
    if (!this.activeTool) return;
    const prior = this.activeTool;
    this.activeTool = null;
    this.points = [];
    this.targetCurve = null;
    this._clearPreview();
    this.renderer?.clearSnapGlyph?.();
    if (this.container) this.container.style.cursor = '';
    this.onPromptChange('');
    this.emit('debug:trace', { scope: 'cad-annotate', event: 'TOOL_CANCEL', ok: true, timestamp: Date.now(), details: { tool: prior } });
  }

  _updatePrompt() {
    if (!this.activeTool) return;
    if (this.activeTool === CadAnnotateTool.MTEXT) {
      this.onPromptChange(`MTEXT ("${this.mtextText}"): Click text point [type text or T=.. in CMD, Esc: Cancel]`);
    } else if (this.activeTool === CadAnnotateTool.LEADER) {
      this.onPromptChange(this.points.length === 0
        ? `LEADER ("${this.leaderText}"): Click arrow tip point [Esc: Cancel]`
        : `LEADER ("${this.leaderText}"): Click landing point [Esc: Cancel]`);
    } else if (this.activeTool === CadAnnotateTool.HATCH) {
      const pat = this.hatchSolid ? 'SOLID' : this.hatchPattern;
      this.onPromptChange(`HATCH (${pat}): Click inside or on closed Polyline / Circle [SOLID|ANSI31, Esc: Cancel]`);
    } else if (this.activeTool === CadAnnotateTool.DIM_RADIUS) {
      this.onPromptChange(this.targetCurve
        ? 'DIM RADIUS: Click leader text location [Esc: Cancel]'
        : 'DIM RADIUS: Click a Circle or Arc to measure radius [Esc: Cancel]');
    } else {
      const n = this.points.length;
      if (n === 0) this.onPromptChange(`${this.activeTool}: Specify first extension origin (O-Snap) [Esc: Cancel]`);
      else if (n === 1) this.onPromptChange(`${this.activeTool}: Specify second extension origin [Esc: Cancel]`);
      else this.onPromptChange(`${this.activeTool}: Click dimension line placement [Esc: Cancel]`);
    }
  }

  _pickWorldPoint(ev, planeZ = 0) {
    if (!this.renderer || !this.container) return null;
    const rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    return this.renderer.pickPlane ? this.renderer.pickPlane(ndcX, ndcY, planeZ) : null;
  }

  _findNearbyCurve(pt) {
    if (!pt || !this.cadSession?.hasDocument?.()) return null;
    const tol = Math.max(120, this.snapController?.calculateWorldTolerance?.(this.renderer?._camera, this.container?.clientHeight || 800) || 280);
    const ids = this.cadSession.spatialIndex?.searchPoint?.(pt.x, pt.y, tol) || [];
    for (const id of ids) {
      const ent = this.cadSession.getEntity(id);
      if (ent && !ent.state?.deleted && ['CIRCLE', 'ARC'].includes(ent.type)) return ent;
    }
    return null;
  }

  handlePointerMove(ev) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    const rawPt = this._pickWorldPoint(ev, 0);
    if (!rawPt) return;
    const shiftKey = Boolean(ev?.shiftKey);
    const shouldResolve = this.snapController?.shouldResolvePoint?.(shiftKey) ?? this.snapController?.isSnapEnabled?.();
    const snap = shouldResolve ? this.snapController.resolveSnap(rawPt, this.points[0], { shiftKey }) : null;
    const pt = snap?.point || rawPt;
    if (snap?.isObjectSnap || snap?.isConstrained) this.renderer?.setSnapGlyph?.(snap);
    else this.renderer?.clearSnapGlyph?.();

    if ((this.activeTool === CadAnnotateTool.DIM_LINEAR || this.activeTool === CadAnnotateTool.DIM_ALIGNED) && this.points.length === 2) {
      const geom = this._computeDimGeometry(this.activeTool, this.points[0], this.points[1], pt);
      if (geom) this._renderDimPreview(geom);
    } else if (this.activeTool === CadAnnotateTool.LEADER && this.points.length === 1) {
      this._renderPreviewLines([[this.points[0], pt]]);
    } else if (this.activeTool === CadAnnotateTool.DIM_RADIUS && this.targetCurve) {
      const rGeom = this._computeRadiusDimGeometry(this.targetCurve, pt);
      if (rGeom) this._renderPreviewLines([[rGeom.center, rGeom.pOut]]);
    }
  }

  handlePointerClick(ev) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar, .cad-inline-text-prompt')) return;
    const rawPt = this._pickWorldPoint(ev, 0) || { x: 0, y: 0, z: 0 };
    const shiftKey = Boolean(ev?.shiftKey);
    const shouldResolve = this.snapController?.shouldResolvePoint?.(shiftKey) ?? this.snapController?.isSnapEnabled?.();
    const snap = shouldResolve ? this.snapController.resolveSnap(rawPt, this.points[0], { shiftKey }) : null;
    const pt = snap?.point || rawPt;
    if (this.activeTool === CadAnnotateTool.MTEXT && !this._explicitMtext && this._textPrompt) {
      const rect = this.container.getBoundingClientRect();
      this._textPrompt.open({
        screenX: ev.clientX - rect.left + 8, screenY: ev.clientY - rect.top + 8,
        worldPt: pt, renderer: this.renderer,
        initialText: this.mtextText, multiline: true, title: 'MTEXT Annotation',
        onCommit: (txt) => { this.mtextText = txt; this.processAction(pt, null, { text: txt }); },
      });
      ev.stopPropagation();
      return;
    }
    if (this.activeTool === CadAnnotateTool.LEADER && this.points.length === 1 && !this._explicitLeader && this._textPrompt) {
      const rect = this.container.getBoundingClientRect();
      this._textPrompt.open({
        screenX: ev.clientX - rect.left + 8, screenY: ev.clientY - rect.top + 8,
        worldPt: pt, renderer: this.renderer,
        initialText: this.leaderText, multiline: false, title: 'LEADER Callout',
        onCommit: (txt) => { this.leaderText = txt; this.processAction(pt, null, { text: txt }); },
        onCancel: () => { this.points = []; this._clearPreview(); this._updatePrompt(); },
      });
      ev.stopPropagation();
      return;
    }
    let target = null;
    if (this.activeTool === CadAnnotateTool.DIM_RADIUS && !this.targetCurve) target = this._findNearbyCurve(pt);
    else if (this.activeTool === CadAnnotateTool.HATCH) target = this._findNearbyBoundary(pt);
    this.processAction(pt, target);
    ev.stopPropagation();
  }

  processAction(point, hitEntity = null, options = {}) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return null;
    const p = { x: point.x, y: point.y, z: point.z ?? 0 };

    if (this.activeTool === CadAnnotateTool.MTEXT) {
      const text = options.text || this.mtextText;
      const height = options.height || this.textHeight;
      return this._commitMText(p, text, height);
    }

    if (this.activeTool === CadAnnotateTool.LEADER) {
      this.points.push(p);
      if (this.points.length < 2) {
        this._updatePrompt();
        return { step: 2, point: p };
      }
      const [tip, landing] = this.points;
      const res = this._commitLeader(tip, landing, options.text || this.leaderText, options.height || this.textHeight);
      this.points = [];
      this._clearPreview();
      return res;
    }

    if (this.activeTool === CadAnnotateTool.HATCH) {
      const boundaryEnt = (hitEntity && ['CIRCLE', 'LWPOLYLINE', 'POLYLINE'].includes(hitEntity.type)) ? hitEntity : this._findNearbyBoundary(p);
      if (!boundaryEnt) {
        this.onPromptChange('HATCH: No closed Circle or Polyline boundary found at cursor.');
        return { ok: false, error: 'No closed boundary found' };
      }
      return this._commitHatchFromEntity(boundaryEnt, options);
    }

    if (this.activeTool === CadAnnotateTool.DIM_RADIUS) {
      if (!this.targetCurve) {
        const curve = (hitEntity && ['CIRCLE', 'ARC'].includes(hitEntity.type)) ? hitEntity : this._findNearbyCurve(p);
        if (!curve) {
          this.onPromptChange('DIM RADIUS: No Circle or Arc found at cursor.');
          return null;
        }
        this.targetCurve = curve;
        this._updatePrompt();
        return { step: 2, entityId: curve.id };
      }
      const res = this._commitRadiusDim(this.targetCurve, p);
      this.targetCurve = null;
      this._clearPreview();
      return res;
    }

    // DIM_LINEAR / DIM_ALIGNED (3-click)
    this.points.push(p);
    if (this.points.length < 3) {
      this._updatePrompt();
      return { step: this.points.length + 1, point: p };
    }
    const [p1, p2, p3] = this.points;
    const res = this._commitLinearOrAlignedDim(this.activeTool, p1, p2, p3);
    this.points = [];
    this._clearPreview();
    return res;
  }

  _computeDimGeometry(mode, p1, p2, p3) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const z = p1.z ?? 0;
    let ext1, ext2, value, rotDeg;

    if (mode === CadAnnotateTool.DIM_LINEAR) {
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const forceVert = Math.abs(dx) < 1e-3;
      const forceHoriz = Math.abs(dy) < 1e-3;
      const useHoriz = !forceVert && (forceHoriz || Math.abs(p3.y - mid.y) >= Math.abs(p3.x - mid.x));
      if (useHoriz) {
        ext1 = { x: p1.x, y: p3.y, z };
        ext2 = { x: p2.x, y: p3.y, z };
        value = Math.abs(dx);
        rotDeg = 0;
      } else {
        ext1 = { x: p3.x, y: p1.y, z };
        ext2 = { x: p3.x, y: p2.y, z };
        value = Math.abs(dy);
        rotDeg = 90;
      }
    } else {
      const len = Math.hypot(dx, dy);
      if (len < 1e-4) return null;
      const ux = dx / len, uy = dy / len;
      const nx = -uy, ny = ux;
      const offset = (p3.x - p1.x) * nx + (p3.y - p1.y) * ny;
      ext1 = { x: p1.x + offset * nx, y: p1.y + offset * ny, z };
      ext2 = { x: p2.x + offset * nx, y: p2.y + offset * ny, z };
      value = len;
      rotDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
      if (rotDeg > 90 || rotDeg <= -90) rotDeg = ((rotDeg + 180) % 360 + 360) % 360;
    }

    const span = Math.max(value, 100);
    const over = Math.max(80, Math.min(span * 0.05, 160));
    const tick = Math.max(70, Math.min(span * 0.04, 150));
    const h = Math.max(120, Math.min(span * 0.075, this.textHeight));

    const extEnd1 = this._extendBeyond(p1, ext1, over);
    const extEnd2 = this._extendBeyond(p2, ext2, over);
    const midDim = { x: (ext1.x + ext2.x) / 2, y: (ext1.y + ext2.y) / 2, z };
    const dimDir = { x: ext2.x - ext1.x, y: ext2.y - ext1.y };
    const dLen = Math.hypot(dimDir.x, dimDir.y) || 1;
    const ux = dimDir.x / dLen, uy = dimDir.y / dLen;
    const nx = -uy, ny = ux;
    const textPos = { x: midDim.x + nx * (h * 0.75), y: midDim.y + ny * (h * 0.75), z };

    const tA1 = { x: ext1.x - (ux + nx) * tick * 0.5, y: ext1.y - (uy + ny) * tick * 0.5, z };
    const tA2 = { x: ext1.x + (ux + nx) * tick * 0.5, y: ext1.y + (uy + ny) * tick * 0.5, z };
    const tB1 = { x: ext2.x - (ux + nx) * tick * 0.5, y: ext2.y - (uy + ny) * tick * 0.5, z };
    const tB2 = { x: ext2.x + (ux + nx) * tick * 0.5, y: ext2.y + (uy + ny) * tick * 0.5, z };

    return { p1, p2, ext1, ext2, extEnd1, extEnd2, midDim, textPos, tA1, tA2, tB1, tB2, value, h, rotDeg, text: fmtDimValue(value, this._docUnit()) };
  }

  _extendBeyond(origin, target, over) {
    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-6) return { ...target };
    return { x: target.x + (dx / d) * over, y: target.y + (dy / d) * over, z: target.z ?? 0 };
  }

  _computeRadiusDimGeometry(curve, p3) {
    const c = curve.geometry.center;
    const r = curve.geometry.radius;
    let dx = p3.x - c.x, dy = p3.y - c.y;
    let d = Math.hypot(dx, dy);
    if (d < 1e-4) { dx = 1; dy = 0; d = 1; }
    const ux = dx / d, uy = dy / d;
    const pEdge = { x: c.x + r * ux, y: c.y + r * uy, z: c.z ?? 0 };
    const outLen = Math.max(r * 1.45, d);
    const pOut = { x: c.x + outLen * ux, y: c.y + outLen * uy, z: c.z ?? 0 };
    const h = Math.max(120, Math.min(r * 0.25, this.textHeight));
    return { center: c, r, pEdge, pOut, h, text: `R${fmtDimValue(r, this._docUnit())}` };
  }

  _commitLinearOrAlignedDim(mode, p1, p2, p3) {
    const g = this._computeDimGeometry(mode, p1, p2, p3);
    if (!g) {
      this.onPromptChange(`${mode}: Zero-length measurement skipped.`);
      return { ok: false, error: 'Zero-length measurement' };
    }
    const layerId = this.cadSession.activeLayer || '0';
    const dim = new DxfEntity({
      type: 'DIMENSION',
      layerId,
      geometry: { defPoints: { p10: g.ext2, p11: g.midDim, p13: p1, p14: p2 } },
      attributes: { dimType: mode === CadAnnotateTool.DIM_ALIGNED ? 1 : 0, text: g.text },
      state: { generated: true, modified: true },
    });
    return this._commitEntity(dim, 'DIM_COMMIT', { mode, text: g.text, value: g.value, rotDeg: g.rotDeg });
  }

  _commitRadiusDim(curve, p3) {
    const g = this._computeRadiusDimGeometry(curve, p3);
    const layerId = this.cadSession.activeLayer || '0';
    const dim = new DxfEntity({
      type: 'DIMENSION',
      layerId,
      geometry: { defPoints: { p10: g.center, p11: g.pOut, p13: g.pEdge, p14: g.pOut } },
      attributes: { dimType: 4, text: g.text },
      state: { generated: true, modified: true },
    });
    return this._commitEntity(dim, 'DIM_RADIUS_COMMIT', { text: g.text, radius: g.r });
  }

  _commitMText(pt, text, height) {
    const layerId = this.cadSession.activeLayer || '0';
    const mtext = new DxfEntity({
      type: 'MTEXT',
      layerId,
      geometry: { insertionPoint: { ...pt }, direction: { x: 1, y: 0, z: 0 }, extrusion: { x: 0, y: 0, z: 1 } },
      attributes: {
        text: String(text || 'NOTE'),
        height: Math.max(10, Number(height) || this.textHeight),
        rotation: 0,
        attachmentPoint: 1,
        rectWidth: Math.max(1200, String(text || '').length * (Number(height) || this.textHeight) * 0.8),
        width: Math.max(1200, String(text || '').length * (Number(height) || this.textHeight) * 0.8),
      },
      state: { generated: true, modified: true },
    });
    return this._commitEntity(mtext, 'MTEXT_COMMIT', { text: mtext.attributes.text, height: mtext.attributes.height });
  }

  _findNearbyBoundary(pt) {
    if (!pt || !this.cadSession?.hasDocument?.()) return null;
    const doc = this.cadSession.document;
    const tol = Math.max(120, this.snapController?.calculateWorldTolerance?.(this.renderer?._camera, this.container?.clientHeight || 800) || 280);
    const ids = this.cadSession.spatialIndex?.searchPoint?.(pt.x, pt.y, tol) || [];
    for (const id of ids) {
      const ent = this.cadSession.getEntity(id);
      if (ent && !ent.state?.deleted && (ent.type === 'CIRCLE' || ((ent.type === 'LWPOLYLINE' || ent.type === 'POLYLINE') && (ent.geometry?.vertices?.length || 0) >= 3))) {
        return ent;
      }
    }
    for (const ent of doc?.entities || []) {
      if (!ent || ent.state?.deleted) continue;
      if (ent.type === 'CIRCLE' && ent.geometry?.center && ent.geometry?.radius > 0) {
        if (Math.hypot(pt.x - ent.geometry.center.x, pt.y - ent.geometry.center.y) <= ent.geometry.radius) return ent;
      } else if ((ent.type === 'LWPOLYLINE' || ent.type === 'POLYLINE') && (ent.geometry?.vertices?.length || 0) >= 3) {
        const verts = ent.geometry.vertices;
        let inside = false;
        for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
          const xi = verts[i].x, yi = verts[i].y, xj = verts[j].x, yj = verts[j].y;
          if (((yi > pt.y) !== (yj > pt.y)) && (pt.x < ((xj - xi) * (pt.y - yi)) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
        }
        if (inside) return ent;
      }
    }
    return null;
  }

  _commitLeader(tip, landing, text, height) {
    const layerId = this.cadSession.activeLayer || '0';
    const cleanText = String(text || 'NOTE');
    const leader = new DxfEntity({
      type: 'LEADER',
      layerId,
      geometry: { vertices: [{ ...tip }, { ...landing }] },
      state: { generated: true, modified: true },
    });
    const dx = landing.x - tip.x;
    const h = Math.max(10, Number(height) || this.textHeight);
    const labelPt = { x: landing.x + (dx >= 0 ? 40 : -40), y: landing.y + h * 0.5, z: landing.z || 0 };
    const mtext = new DxfEntity({
      type: 'MTEXT',
      layerId,
      geometry: { insertionPoint: labelPt, direction: { x: 1, y: 0, z: 0 }, extrusion: { x: 0, y: 0, z: 1 } },
      attributes: { text: cleanText, height: h, rotation: 0, attachmentPoint: dx >= 0 ? 1 : 3, rectWidth: Math.max(1200, cleanText.length * h * 0.8), width: Math.max(1200, cleanText.length * h * 0.8) },
      state: { generated: true, modified: true },
    });
    try {
      const cmd = new CompositeCadCommand([new AddEntityCommand(leader), new AddEntityCommand(mtext)], 'ADD_LEADER', 'Create Leader Callout');
      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
      this.cadSession.selectionManager?.select?.([leader.id, mtext.id]);
      this.gripController?.setSelectedEntities?.([leader, mtext], this.cadSession.document);
      this.onPromptChange(`LEADER created ("${cleanText}"). Click arrow tip for next [Esc: Cancel]`);
      return { ok: true, entity: leader, textEntity: mtext, entities: [leader, mtext], renderModel: res.renderModel };
    } catch (err) {
      this.onPromptChange(`Leader error: ${err.message}`);
      return { ok: false, error: err.message };
    }
  }

  _commitHatchFromEntity(entity, options = {}) {
    const layerId = this.cadSession.activeLayer || entity.layerId || '0';
    const g = entity.geometry || {};
    let pts = [];
    if (entity.type === 'CIRCLE' && g.center && g.radius > 0) {
      pts = buildRegularPolygonVertices(g.center, { x: g.center.x + g.radius, y: g.center.y, z: g.center.z || 0 }, 48);
    } else if (Array.isArray(g.vertices) && g.vertices.length >= 3) {
      pts = g.vertices.map((v) => ({ x: v.x, y: v.y, z: v.z ?? g.elevation ?? 0 }));
    }
    const isSolid = options.isSolid != null ? Boolean(options.isSolid) : this.hatchSolid;
    const patternName = String(options.patternName || (isSolid ? 'SOLID' : this.hatchPattern));
    const hatch = new DxfEntity({
      type: 'HATCH',
      layerId,
      geometry: { boundaries: [{ points: pts }], elevation: g.elevation ?? 0 },
      attributes: { patternName, isSolid, scale: Number(options.scale ?? this.hatchScale ?? 1) || 1, angle: Number(options.angle ?? this.hatchAngle ?? 45) },
      state: { generated: true, modified: true },
    });
    return this._commitEntity(hatch, 'HATCH_COMMIT', { patternName, isSolid });
  }

  _commitEntity(entity, eventName, details) {
    try {
      const res = this.cadSession.executeCommand(new AddEntityCommand(entity));
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
      if (this.cadSession.selectionManager) {
        this.cadSession.selectionManager.select([entity.id]);
        this.gripController?.setSelectedEntities?.([entity], this.cadSession.document);
      }
      this.emit('debug:trace', { scope: 'cad-annotate', event: eventName, ok: true, timestamp: Date.now(), details: { entityId: entity.id, ...details } });
      this.onPromptChange(`${entity.type} created: ${details.text || entity.id}. Click to place another [Esc: Cancel]`);
      return { ok: true, entity, renderModel: res.renderModel, ...details };
    } catch (err) {
      this.onPromptChange(`Annotation error: ${err.message}`);
      return { ok: false, error: err.message };
    }
  }

  handleKeyDown(ev) {
    if (ev.key === 'Escape' && this.activeTool) {
      this.cancelTool();
      ev.preventDefault?.();
      ev.stopPropagation?.();
      return true;
    }
    return false;
  }

  _renderDimPreview(g) {
    this._renderPreviewLines([
      [g.p1, g.extEnd1], [g.p2, g.extEnd2], [g.ext1, g.ext2], [g.tA1, g.tA2], [g.tB1, g.tB2],
    ]);
  }

  _renderPreviewLines(pairs) {
    if (!this.THREE || !this._previewGroup) return;
    this._clearPreview();
    const positions = [];
    for (const [a, b] of pairs) positions.push(a.x, a.y, (a.z ?? 0) + 1, b.x, b.y, (b.z ?? 0) + 1);
    const geom = new this.THREE.BufferGeometry();
    geom.setAttribute('position', new this.THREE.Float32BufferAttribute(positions, 3));
    const mat = new this.THREE.LineBasicMaterial({ color: 0x38bdf8, depthTest: false });
    this._previewGroup.add(new this.THREE.LineSegments(geom, mat));
    this._previewGroup.visible = true;
    this.renderer?.renderNow?.();
  }

  _clearPreview() {
    if (!this._previewGroup) return;
    while (this._previewGroup.children.length > 0) {
      const c = this._previewGroup.children[0];
      this._previewGroup.remove(c);
      c.geometry?.dispose?.();
      c.material?.dispose?.();
    }
    this._previewGroup.visible = false;
  }

  destroy() {
    this.cancelTool();
    this._textPrompt?.close?.();
    this.detachEvents();
    if (this._previewGroup && this.renderer) this.renderer.removeOverlayGroup?.(this._previewGroup);
  }
}
