/**
 * js/renderer/cad-draft-controller.js
 *
 * Interactive CAD Continuous Drafting Controller.
 * Eliminates "disconnected islands" by unifying native drafting into DxfDocument:
 * - LINE: Continuous segment chaining from vertex to vertex with magnetic O-Snap welding.
 * - POLYLINE: Multi-vertex continuous LWPOLYLINE creation with polygon closing.
 * - CIRCLE: Center-radius circle creation.
 * - ARC: Center-start-end arc creation.
 *
 * Dispatches authoritative AddEntityCommand into CadDocumentSession with monotonic
 * $HANDSEED allocation, spatial index updates, and full Undo/Redo.
 */

import { DxfEntity } from '../../formats/dxf/model/dxf-entity.js';
import { AddEntityCommand } from '../../core/commands/cad/index.js';
import { buildRegularPolygonVertices, buildEllipseGeometry } from '../../core/geometry/cad-primitive-generators.js';
import { formatDocLength, getDocumentUnitLabel } from '../../core/geometry/cad-unit-format.js';

export const CadDraftTool = Object.freeze({
  LINE: 'line',
  POLYLINE: 'polyline',
  RECTANGLE: 'rectangle',
  POLYGON: 'polygon',
  SPLINE: 'spline',
  CIRCLE: 'circle',
  ARC: 'arc',
  ELLIPSE: 'ellipse',
});

export function buildClampedUniformKnots(pointCount, degree) {
  const knots = [];
  const spanCount = Math.max(1, pointCount - degree);
  for (let i = 0; i <= degree; i++) knots.push(0);
  for (let i = 1; i < spanCount; i++) knots.push(i);
  for (let i = 0; i <= degree; i++) knots.push(spanCount);
  return knots;
}

const norm = (v) => (Math.abs(v) < 1e-9 ? 0 : v);

export class CadDraftController {
  /**
   * @param {Object} options
   * @param {HTMLElement} [options.container]
   * @param {import('./scene-renderer.js').SceneRenderer} [options.renderer]
   * @param {import('../ui/cad/cad-document-session.js').CadDocumentSession} [options.cadSession]
   * @param {import('./cad-snap-controller.js').CadSnapController} [options.snapController]
   * @param {Function} [options.onPromptChange]
   * @param {Function} [options.emit]
   */
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    snapController = null,
    onPromptChange = null,
    standaloneKeyEvents = true,
    emit = null,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.snapController = snapController;
    this._standaloneKeyEvents = standaloneKeyEvents !== false;
    this.onPromptChange = onPromptChange || (() => {});
    this.emit = emit || (() => {});

    this.activeTool = null;
    this.chainPoints = [];
    this.anchorPoint = null;
    this.currentPreviewPoint = null;
    this.activeLayer = '0';
    this._explicitLayer = null;
    this.arcStartAngle = 0;
    this.arcRadius = 0;
    this.polygonSides = 6;
    this.polygonInscribed = true;

    this._boundOnPointerMove = this._onPointerMove.bind(this);
    this._boundOnPointerDown = this._onPointerDown.bind(this);
    this._boundOnDblClick = this._onDblClick.bind(this);
    this._boundOnKeyDown = this._onKeyDown.bind(this);

    this.attachEvents();
  }

  attachEvents() {
    if (!this.container) return;
    this.container.addEventListener('pointermove', this._boundOnPointerMove);
    this.container.addEventListener('pointerdown', this._boundOnPointerDown);
    this.container.addEventListener('dblclick', this._boundOnDblClick);
    if (typeof window !== 'undefined' && this._standaloneKeyEvents) {
      window.addEventListener('keydown', this._boundOnKeyDown);
    }
  }

  detachEvents() {
    if (this.container) {
      this.container.removeEventListener('pointermove', this._boundOnPointerMove);
      this.container.removeEventListener('pointerdown', this._boundOnPointerDown);
      this.container.removeEventListener('dblclick', this._boundOnDblClick);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._boundOnKeyDown);
    }
  }

  isToolActive() {
    return Boolean(this.activeTool);
  }

  getActiveTool() {
    return this.activeTool;
  }

  resolveActiveLayer() {
    if (!this.cadSession?.hasDocument?.()) return '0';
    const doc = this.cadSession.document;
    const candidate = this._explicitLayer || this.cadSession.activeLayer || this.activeLayer || '0';
    const preferred = doc.getLayer?.(candidate);
    if (preferred && !preferred.locked && !preferred.frozen) return preferred.name;
    const all = doc.getAllLayers?.() || [];
    for (const r of all) {
      if (r && r.name && !r.locked && !r.frozen) return r.name;
    }
    return all[0]?.name || '0';
  }

  setActiveLayer(layerName) {
    if (layerName) {
      this._explicitLayer = String(layerName);
      this.activeLayer = String(layerName);
    }
  }

  setPolygonSides(sides) {
    const n = Math.max(3, Math.min(64, Math.round(Number(sides) || 6)));
    this.polygonSides = n;
    if (this.activeTool === CadDraftTool.POLYGON) {
      this.onPromptChange(`POLYGON (sides=${this.polygonSides}): Specify ${this.anchorPoint ? 'outer radius / vertex' : 'center point'} [S=<sides>, Esc to cancel]`);
    }
    return n;
  }

  activateTool(tool, options = {}) {
    const normalized = String(tool || '').toLowerCase();
    this._clearPreview();
    this.activeTool = normalized;
    this.chainPoints = [];
    this.anchorPoint = null;
    this.currentPreviewPoint = null;
    this._explicitLayer = options.layer || null;
    if (options.sides != null) this.setPolygonSides(options.sides);
    this.activeLayer = this.resolveActiveLayer();

    const toolName = normalized.toUpperCase();
    if (normalized === CadDraftTool.POLYGON) {
      this.onPromptChange(`POLYGON (sides=${this.polygonSides}): Specify center point [S=<sides>, Esc to cancel]`);
    } else if (normalized === CadDraftTool.ELLIPSE) {
      this.onPromptChange('ELLIPSE: Specify center point [Esc to cancel]');
    } else {
      this.onPromptChange(`${toolName}: Specify first point [Esc to cancel]`);
    }
    this.emit('draft:tool-activated', { tool: normalized, layer: this.activeLayer });
  }

  deactivateTool() {
    this.activeTool = null;
    this.chainPoints = [];
    this.anchorPoint = null;
    this.currentPreviewPoint = null;
    this._clearPreview();
    this.renderer?.clearSnapGlyph?.();
    this.onPromptChange('');
    this.emit('draft:tool-deactivated', {});
  }

  cancel() {
    this.deactivateTool();
  }

  _pickWorldPoint(ev) {
    if (!this.renderer || !this.container) return null;
    const rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    return this.renderer.pickPlane ? this.renderer.pickPlane(ndcX, ndcY, 0) : null;
  }

  _onPointerMove(ev) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    const rawPoint = this._pickWorldPoint(ev);
    if (!rawPoint) return;

    // Magnetic O-Snap & Ortho/Polar constraint resolution
    let snappedPoint = rawPoint;
    const shiftKey = Boolean(ev?.shiftKey);
    const shouldResolve = this.snapController?.shouldResolvePoint?.(shiftKey) ?? this.snapController?.isSnapEnabled?.();
    if (shouldResolve) {
      const snapCandidate = this.snapController.resolveSnap(rawPoint, this.anchorPoint, { shiftKey });
      if (snapCandidate?.point) {
        snappedPoint = snapCandidate.point;
        if (snapCandidate.isObjectSnap || snapCandidate.isConstrained) {
          this.renderer?.setSnapGlyph?.(snapCandidate);
        } else {
          this.renderer?.clearSnapGlyph?.();
        }
      } else {
        this.renderer?.clearSnapGlyph?.();
      }
      this.snapController.updateSnapbarUI?.(snapCandidate);
    }

    this.currentPreviewPoint = { x: snappedPoint.x, y: snappedPoint.y, z: snappedPoint.z || 0 };

    if (this.anchorPoint) {
      const dx = this.currentPreviewPoint.x - this.anchorPoint.x;
      const dy = this.currentPreviewPoint.y - this.anchorPoint.y;
      const dist = Math.hypot(dx, dy);
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      const toolName = this.activeTool.toUpperCase();
      const doc = this.cadSession?.document;
      const unit = getDocumentUnitLabel(doc);
      const lenStr = formatDocLength(dist, doc, 1);

      if (this.activeTool === CadDraftTool.LINE) {
        this.onPromptChange(`${toolName}: Next point (L: ${lenStr}, ∠: ${angle.toFixed(1)}°) [Enter=Finish, C=Close, Segs: ${this.chainPoints.length}]`);
      } else if (this.activeTool === CadDraftTool.POLYLINE) {
        this.onPromptChange(`${toolName}: Next vertex (L: ${lenStr}, Vertices: ${this.chainPoints.length}) [Enter=Commit, C=Close]`);
      } else if (this.activeTool === CadDraftTool.SPLINE) {
        this.onPromptChange(`SPLINE: Next point (L: ${lenStr}, Pts: ${this.chainPoints.length}) [Enter=Commit, C=Close]`);
      } else if (this.activeTool === CadDraftTool.CIRCLE) {
        this.onPromptChange(`CIRCLE: Radius: ${lenStr} [Click to create]`);
      } else if (this.activeTool === CadDraftTool.RECTANGLE) {
        this.onPromptChange(`RECTANGLE: W=${Math.abs(dx).toFixed(1)} × H=${Math.abs(dy).toFixed(1)} ${unit} [Click opposite corner]`);
      } else if (this.activeTool === CadDraftTool.POLYGON) {
        this.onPromptChange(`POLYGON (${this.polygonSides} sides): Radius=${lenStr} [Click vertex, S=<sides>]`);
      } else if (this.activeTool === CadDraftTool.ELLIPSE) {
        this.onPromptChange(this.chainPoints.length === 1 ? `ELLIPSE: Major semi-axis=${lenStr} [Click major endpoint]` : `ELLIPSE: Specify minor axis point [Click to create]`);
      } else if (this.activeTool === CadDraftTool.ARC) {
        this.onPromptChange(this.chainPoints.length === 1 ? `ARC: Radius=${lenStr}, Start ∠=${angle.toFixed(1)}° [Click start point]` : `ARC: End ∠=${angle.toFixed(1)}° [Click to create]`);
      }

      this._updatePreview();
    }
  }

  _onPointerDown(ev) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    if (ev.button !== 0) return; // left click only
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar')) return;

    const rawPoint = this._pickWorldPoint(ev);
    if (!rawPoint) return;

    const shiftKey = Boolean(ev?.shiftKey);
    const shouldResolve = this.snapController?.shouldResolvePoint?.(shiftKey) ?? this.snapController?.isSnapEnabled?.();
    let pt = this.currentPreviewPoint || rawPoint;
    if (shouldResolve) {
      const snapCandidate = this.snapController.resolveSnap(rawPoint, this.anchorPoint, { shiftKey });
      if (snapCandidate?.point) pt = snapCandidate.point;
    }
    this.handlePointClick(pt);
    ev.stopPropagation();
  }

  _onDblClick(ev) {
    if (!this.activeTool || ![CadDraftTool.POLYLINE, CadDraftTool.SPLINE].includes(this.activeTool)) return;
    if (this.chainPoints.length >= 2) {
      ev.preventDefault();
      ev.stopPropagation();
      this.commitActiveChain(false);
    }
  }

  handlePointClick(pt) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    const p = { x: norm(pt.x), y: norm(pt.y), z: norm(pt.z || 0) };

    if (!this.anchorPoint) {
      this.anchorPoint = { ...p };
      this.chainPoints = [{ ...p }];
      this.currentPreviewPoint = { ...p };
      const msg = this.activeTool === CadDraftTool.ARC ? 'ARC: Specify start point on circumference'
        : this.activeTool === CadDraftTool.ELLIPSE ? 'ELLIPSE: Specify major axis endpoint'
        : `${this.activeTool.toUpperCase()}: Specify next point`;
      this.onPromptChange(msg);
      this._updatePreview();
      return;
    }

    // Subsequent click: commit geometry
    const targetLayer = this.resolveActiveLayer();

    if (this.activeTool === CadDraftTool.LINE) {
      const newLine = new DxfEntity({
        type: 'LINE',
        layerId: targetLayer,
        geometry: {
          start: { ...this.anchorPoint },
          end: { ...p },
        },
        state: { generated: true, modified: true },
      });

      this._executeAddEntity(newLine);

      // Continuous chaining: advance anchor to committed point
      this.anchorPoint = { ...p };
      this.chainPoints.push({ ...p });
      this._updatePreview();
    } else if (this.activeTool === CadDraftTool.POLYLINE) {
      // Accumulate polyline vertices
      this.chainPoints.push({ ...p });
      this.anchorPoint = { ...p };
      this.onPromptChange(`POLYLINE: Vertex added (${this.chainPoints.length} vertices) [Enter=Commit, C=Close]`);
      this._updatePreview();
    } else if (this.activeTool === CadDraftTool.SPLINE) {
      this.chainPoints.push({ ...p });
      this.anchorPoint = { ...p };
      this.onPromptChange(`SPLINE: Control point added (${this.chainPoints.length} points) [Enter=Commit, C=Close]`);
      this._updatePreview();
    } else if (this.activeTool === CadDraftTool.RECTANGLE) {
      const x1 = this.anchorPoint.x, y1 = this.anchorPoint.y;
      const x2 = p.x, y2 = p.y;
      if (Math.abs(x2 - x1) > 1e-4 && Math.abs(y2 - y1) > 1e-4) {
        const rectPoly = new DxfEntity({
          type: 'LWPOLYLINE',
          layerId: targetLayer,
          geometry: {
            vertices: [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }],
            closed: true,
          },
          state: { generated: true, modified: true },
        });
        this._executeAddEntity(rectPoly);
      }
      this.anchorPoint = null;
      this.chainPoints = [];
      this._clearPreview();
      this.onPromptChange('RECTANGLE: Specify first corner [Esc to cancel]');
    } else if (this.activeTool === CadDraftTool.POLYGON) {
      let ok = true;
      try {
        const vertices = buildRegularPolygonVertices(this.anchorPoint, p, this.polygonSides, { inscribed: this.polygonInscribed !== false });
        const poly = new DxfEntity({ type: 'LWPOLYLINE', layerId: targetLayer, geometry: { vertices, closed: true }, state: { generated: true, modified: true } });
        this._executeAddEntity(poly);
      } catch (err) { ok = false; this.onPromptChange(`POLYGON: ${err.message}`); }
      this.anchorPoint = null;
      this.chainPoints = [];
      this._clearPreview();
      if (ok) this.onPromptChange(`POLYGON (sides=${this.polygonSides}): Specify center point [S=<sides>, Esc to cancel]`);
    } else if (this.activeTool === CadDraftTool.ELLIPSE) {
      if (this.chainPoints.length === 1) {
        this.chainPoints.push({ ...p });
        this.onPromptChange('ELLIPSE: Specify minor axis distance point');
      } else if (this.chainPoints.length >= 2) {
        let ok = true;
        try {
          const geom = buildEllipseGeometry(this.anchorPoint, this.chainPoints[1], p);
          const ellipse = new DxfEntity({ type: 'ELLIPSE', layerId: targetLayer, geometry: geom, state: { generated: true, modified: true } });
          this._executeAddEntity(ellipse);
        } catch (err) { ok = false; this.onPromptChange(`ELLIPSE: ${err.message}`); }
        this.anchorPoint = null;
        this.chainPoints = [];
        this._clearPreview();
        if (ok) this.onPromptChange('ELLIPSE: Specify center point [Esc to cancel]');
      }
    } else if (this.activeTool === CadDraftTool.CIRCLE) {
      const radius = Math.hypot(p.x - this.anchorPoint.x, p.y - this.anchorPoint.y);
      if (radius > 0.001) {
        const newCircle = new DxfEntity({
          type: 'CIRCLE',
          layerId: targetLayer,
          geometry: {
            center: { ...this.anchorPoint },
            radius,
          },
          state: { generated: true, modified: true },
        });
        this._executeAddEntity(newCircle);
      }
      this.anchorPoint = null;
      this.chainPoints = [];
      this._clearPreview();
      this.onPromptChange('CIRCLE: Specify center point for next circle [Esc to cancel]');
    } else if (this.activeTool === CadDraftTool.ARC) {
      const toDeg = (dx, dy) => ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
      if (this.chainPoints.length === 1) {
        const r = Math.hypot(p.x - this.anchorPoint.x, p.y - this.anchorPoint.y);
        if (!(r > 0.001)) { this.onPromptChange('ARC: Start point must differ from center'); return; }
        this.arcRadius = r;
        this.arcStartAngle = toDeg(p.x - this.anchorPoint.x, p.y - this.anchorPoint.y);
        this.chainPoints.push({ ...p });
        this.onPromptChange('ARC: Specify end angle point');
      } else if (this.chainPoints.length >= 2) {
        const endAngle = toDeg(p.x - this.anchorPoint.x, p.y - this.anchorPoint.y);
        const newArc = new DxfEntity({ type: 'ARC', layerId: targetLayer, geometry: { center: { ...this.anchorPoint }, radius: this.arcRadius, startAngle: this.arcStartAngle, endAngle }, state: { generated: true, modified: true } });
        this._executeAddEntity(newArc);
        this.anchorPoint = null;
        this.chainPoints = [];
        this._clearPreview();
        this.onPromptChange('ARC: Specify center point for next arc [Esc to cancel]');
      }
    }
  }

  _executeAddEntity(entity) {
    try {
      const cmd = new AddEntityCommand(entity);
      const { renderModel, document: cadDoc } = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(renderModel, { autoFit: false });
      this.emit('draft:entity-created', {
        entityId: entity.id,
        handle: entity.handle,
        type: entity.type,
        layer: entity.layerId,
      });
      return true;
    } catch (err) {
      this.onPromptChange(`Drafting error: ${err.message}`);
      return false;
    }
  }

  _onKeyDown(ev) {
    if (!this.activeTool) return;
    const isTyping = /input|textarea|select/i.test(ev.target?.tagName || '');
    if (isTyping) return;
    const key = ev.key?.toLowerCase();

    if (key === 'escape') {
      ev.preventDefault();
      ev.stopPropagation?.();
      ev.stopImmediatePropagation?.();
      this.deactivateTool();
      return;
    }

    if (key === 'enter') {
      ev.preventDefault();
      ev.stopPropagation?.();
      ev.stopImmediatePropagation?.();
      this.commitActiveChain(false);
      return;
    }

    if (key === 'c') {
      ev.preventDefault();
      ev.stopPropagation?.();
      ev.stopImmediatePropagation?.();
      this.commitActiveChain(true);
    }
  }

  commitActiveChain(close = false) {
    if (!this.activeTool) return false;
    let committed = false;

    if (this.activeTool === CadDraftTool.POLYLINE) {
      if (this.chainPoints.length >= 2) {
        const targetLayer = this.resolveActiveLayer();
        const vertices = this.chainPoints.map((pt) => ({ x: pt.x, y: pt.y }));
        const poly = new DxfEntity({
          type: 'LWPOLYLINE',
          layerId: targetLayer,
          geometry: {
            vertices,
            closed: Boolean(close),
          },
          state: { generated: true, modified: true },
        });
        committed = this._executeAddEntity(poly);
      }
      this.deactivateTool();
    } else if (this.activeTool === CadDraftTool.SPLINE) {
      if (this.chainPoints.length >= 2) {
        const pts = close && this.chainPoints.length >= 3 ? [...this.chainPoints, { ...this.chainPoints[0] }] : [...this.chainPoints];
        const controlPoints = pts.map((pt) => ({ x: pt.x, y: pt.y, z: pt.z || 0 }));
        const degree = Math.min(3, controlPoints.length - 1);
        const knots = buildClampedUniformKnots(controlPoints.length, degree);
        const spline = new DxfEntity({
          type: 'SPLINE',
          layerId: this.resolveActiveLayer(),
          geometry: { degree, controlPoints, fitPoints: controlPoints.map((pt) => ({ ...pt })), knots },
          attributes: { flags: close ? 9 : 8 },
          state: { generated: true, modified: true },
        });
        committed = this._executeAddEntity(spline);
      }
      this.deactivateTool();
    } else if (this.activeTool === CadDraftTool.LINE) {
      if (close && this.chainPoints.length >= 2 && this.anchorPoint) {
        // Connect anchor back to origin of chain
        const origin = this.chainPoints[0];
        const closingLine = new DxfEntity({
          type: 'LINE',
          layerId: this.resolveActiveLayer(),
          geometry: {
            start: { ...this.anchorPoint },
            end: { ...origin },
          },
          state: { generated: true, modified: true },
        });
        committed = this._executeAddEntity(closingLine);
      }
      this.deactivateTool();
    } else {
      this.deactivateTool();
    }
    return committed;
  }

  _updatePreview() {
    if (!this.renderer || !this.anchorPoint || !this.currentPreviewPoint) return;
    const isRect = this.activeTool === CadDraftTool.RECTANGLE;
    let draftPoints = [...this.chainPoints];
    let mode = isRect ? 'polyline-draw' : `${this.activeTool}-draw`;
    if (isRect) {
      draftPoints = [
        this.anchorPoint,
        { x: this.currentPreviewPoint.x, y: this.anchorPoint.y, z: this.anchorPoint.z || 0 },
        this.currentPreviewPoint,
        { x: this.anchorPoint.x, y: this.currentPreviewPoint.y, z: this.anchorPoint.z || 0 },
        this.anchorPoint,
      ];
    } else if (this.activeTool === CadDraftTool.POLYGON) {
      try {
        const ring = buildRegularPolygonVertices(this.anchorPoint, this.currentPreviewPoint, this.polygonSides, { inscribed: this.polygonInscribed !== false });
        draftPoints = [...ring, ring[0]];
        mode = 'polyline-draw';
      } catch (_) {}
    } else if (this.activeTool === CadDraftTool.ELLIPSE && this.chainPoints.length === 1) {
      mode = 'line-draw';
    } else if (this.activeTool === CadDraftTool.ELLIPSE && this.chainPoints.length >= 2) {
      try {
        const g = buildEllipseGeometry(this.anchorPoint, this.chainPoints[1], this.currentPreviewPoint);
        const majorLen = Math.hypot(g.majorAxis.x, g.majorAxis.y);
        const minorLen = majorLen * g.ratio;
        const rot = Math.atan2(g.majorAxis.y, g.majorAxis.x);
        const pts = [];
        for (let i = 0; i <= 32; i++) {
          const t = (i / 32) * Math.PI * 2;
          const lx = majorLen * Math.cos(t), ly = minorLen * Math.sin(t);
          pts.push({
            x: g.center.x + lx * Math.cos(rot) - ly * Math.sin(rot),
            y: g.center.y + lx * Math.sin(rot) + ly * Math.cos(rot),
            z: g.center.z || 0,
          });
        }
        draftPoints = pts;
        mode = 'polyline-draw';
      } catch (_) {}
    }
    const hudState = {
      owner: 'cad-draft',
      visible: true,
      mode,
      draft: {
        anchorPoint: this.anchorPoint,
        previewPoint: this.currentPreviewPoint,
      },
      draftPoints,
      currentPreviewPoint: this.currentPreviewPoint,
    };
    this.renderer.updateHudPreview?.(hudState);
  }

  _clearPreview() {
    if (!this.renderer) return;
    this.renderer.updateHudPreview?.({ owner: 'cad-draft', visible: false, mode: 'idle' });
  }

  destroy() {
    this.detachEvents();
    this.deactivateTool();
  }
}
