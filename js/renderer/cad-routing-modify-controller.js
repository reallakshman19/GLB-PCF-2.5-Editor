/**
 * js/renderer/cad-routing-modify-controller.js
 *
 * Interactive 2D CAD Auto-Bend (Elbow/Fillet) & Auto-Tee (Branch Junction) Controller.
 * - AUTO_BEND: Supports preselected pair, 1-click corner/intersection detection (LINE+LINE or LWPOLYLINE vertex),
 *   and 2-click line picking to insert tangential bend arcs.
 * - AUTO_TEE: Supports preselected pair, 1-click T-junction detection, and 2-click Header + Branch picking
 *   to trim/extend branch onto header, optionally split header, and place an oriented SYM_TEE block.
 */

import { FilletCommand, AutoTeeCommand, AutoBendPolylineCommand } from '../../core/commands/cad/index.js';
import { intersectLineLine, pointDistance } from '../../core/geometry/cad-intersections.js';

export const CadRoutingTool = Object.freeze({
  AUTO_BEND: 'AUTO_BEND',
  AUTO_TEE: 'AUTO_TEE',
});

export class CadRoutingModifyController {
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    overlay = null,
    gripController = null,
    snapController = null,
    onPromptChange = null,
    emit = null,
    autoAttach = false,
    standaloneKeyEvents = true,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.overlay = overlay;
    this.gripController = gripController;
    this.snapController = snapController;
    this.onPromptChange = onPromptChange || (() => {});
    this.emit = emit || (() => {});
    this._standaloneKeyEvents = standaloneKeyEvents !== false;

    this.activeTool = null;
    this.step = 0;
    this.pickedEntity1 = null;
    this.bendRadius = 150;
    this.splitHeaderOnTee = true;
    this.insertTeeSymbol = true;

    this.THREE = renderer?.getThree?.() || renderer?._three || (typeof window !== 'undefined' && window.THREE) || null;
    this._markerGroup = null;
    this._initMarkerGroup();

    this._boundHandlers = null;
    if (autoAttach && this.container) this.attachEvents(this.container);
  }

  _initMarkerGroup() {
    if (!this.THREE || !this.renderer) return;
    this._markerGroup = new this.THREE.Group();
    this._markerGroup.name = 'CadRoutingOverlay';
    this._markerGroup.visible = false;
    this.renderer.addOverlayGroup?.(this._markerGroup,{cadOnly:true});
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

  setBendRadius(radius) {
    const r = Number(radius);
    if (Number.isFinite(r) && r > 0) {
      this.bendRadius = r;
      this._updatePrompt();
    }
  }

  activateTool(toolName, options = {}) {
    const upper = String(toolName || '').toUpperCase();
    if (!Object.values(CadRoutingTool).includes(upper)) {
      this.cancelTool();
      return false;
    }

    if (Number.isFinite(options.radius) && options.radius > 0) this.bendRadius = options.radius;
    if (options.splitHeader !== undefined) this.splitHeaderOnTee = Boolean(options.splitHeader);
    if (options.insertSymbol !== undefined) this.insertTeeSymbol = Boolean(options.insertSymbol);

    // Check preselected 2-line pair for instant execution
    const preLines = (this.cadSession?.selectionManager?.getIds() || [])
      .map((id) => this.cadSession?.getEntity?.(id))
      .filter((e) => e && !e.state?.deleted && e.type === 'LINE');

    let preErr = null;
    if (preLines.length === 2 && !options.interactivePick) {
      if (upper === CadRoutingTool.AUTO_BEND) {
        const res = this._commitLineBend(preLines[0], preLines[1]);
        if (res?.ok) return res;
        preErr = res?.error || null;
      } else if (upper === CadRoutingTool.AUTO_TEE) {
        const pair = this._inferHeaderAndBranch(preLines[0], preLines[1]);
        if (pair) {
          const res = this._commitAutoTee(pair.header, pair.branch);
          if (res?.ok) return res;
          preErr = res?.error || null;
        }
      }
    }

    this.activeTool = upper;
    this.step = 1;
    this.pickedEntity1 = null;
    if (this.container) this.container.style.cursor = 'crosshair';
    if (preErr) this.onPromptChange(`${upper === CadRoutingTool.AUTO_BEND ? 'AUTO-BEND' : 'AUTO-TEE'}: ${preErr} — pick on canvas`);
    else this._updatePrompt();
    this.emit('debug:trace', {
      scope: 'cad-routing-modify',
      event: 'TOOL_ACTIVATE',
      ok: true,
      timestamp: Date.now(),
      details: { tool: this.activeTool, bendRadius: this.bendRadius },
    });
    return true;
  }

  cancelTool() {
    if (!this.activeTool) return;
    const prior = this.activeTool;
    this.activeTool = null;
    this.step = 0;
    this.pickedEntity1 = null;
    this._clearMarker();
    this.renderer?.clearSnapGlyph?.();
    if (this.container) this.container.style.cursor = '';
    this.onPromptChange('');
    this.emit('debug:trace', { scope: 'cad-routing-modify', event: 'TOOL_CANCEL', ok: true, timestamp: Date.now(), details: { tool: prior } });
  }

  getStatusPrompt() {
    if (!this.activeTool) return '';
    if (this.activeTool === CadRoutingTool.AUTO_BEND) {
      return this.step === 1
        ? `AUTO-BEND (R=${this.bendRadius}): Click corner vertex or 1st pipe line [Esc: Cancel]`
        : `AUTO-BEND (R=${this.bendRadius}): Click 2nd intersecting pipe line [Esc: Cancel]`;
    }
    return this.step === 1
      ? 'AUTO-TEE: Click T-junction or Header pipe line [Esc: Cancel]'
      : 'AUTO-TEE: Click Branch pipe line to weld tee onto Header [Esc: Cancel]';
  }

  _updatePrompt() {
    this.onPromptChange(this.getStatusPrompt());
  }

  _getSearchTolerance() {
    return this.snapController?.calculateWorldTolerance?.(this.renderer?._camera, this.container?.clientHeight || 800) || 300;
  }

  _pickWorldPoint(ev, planeZ = 0) {
    if (!this.renderer || !this.container) return null;
    const rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    return this.renderer.pickPlane ? this.renderer.pickPlane(ndcX, ndcY, planeZ) : null;
  }

  _pickEntityAt(ev, fallbackWorldPt = null) {
    if (this.renderer && this.container) {
      const rect = this.container.getBoundingClientRect();
      if (rect.width && rect.height) {
        const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        const hit = this.renderer.pick(ndcX, ndcY);
        if (hit?.comp && this.cadSession?.hasDocument?.()) {
          const id = hit.comp.sourceEntityId || hit.comp.id;
          const ent = this.cadSession.getEntity(id);
          if (ent) return ent;
        }
      }
    }
    const candidates = this._nearbyEntities(fallbackWorldPt);
    return candidates[0] || null;
  }

  _nearbyEntities(pt, radius = this._getSearchTolerance()) {
    if (!pt || !this.cadSession?.hasDocument?.()) return [];
    const spatial = this.cadSession.spatialIndex;
    if (!spatial?.searchPoint) return [];
    const ids = spatial.searchPoint(pt.x, pt.y, Math.max(radius, 80));
    return ids.map((id) => this.cadSession.getEntity(id)).filter((e) => e && !e.state?.deleted);
  }

  _findNearbyPolylineCorner(pt, candidatePoly = null) {
    const tol = this._getSearchTolerance();
    const polys = candidatePoly?.type === 'LWPOLYLINE'
      ? [candidatePoly]
      : this._nearbyEntities(pt, tol).filter((e) => e.type === 'LWPOLYLINE');

    for (const poly of polys) {
      const verts = poly.geometry?.vertices || [];
      const closed = Boolean(poly.geometry?.closed);
      const startI = closed ? 0 : 1;
      const endI = closed ? verts.length - 1 : verts.length - 2;
      let bestIdx = -1;
      let bestDist = tol;
      for (let i = startI; i <= endI; i++) {
        const d = pointDistance(pt, verts[i]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) return { poly, vertexIndex: bestIdx, point: verts[bestIdx] };
    }
    return null;
  }

  _findNearbyCornerLines(pt) {
    const tol = this._getSearchTolerance();
    const lines = this._nearbyEntities(pt, tol).filter((e) => e.type === 'LINE');
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const hit = intersectLineLine(lines[i].geometry.start, lines[i].geometry.end, lines[j].geometry.start, lines[j].geometry.end, { asSegments: false });
        if (hit && pointDistance(pt, hit.point) <= tol) {
          return { line1: lines[i], line2: lines[j], point: hit.point };
        }
      }
    }
    return null;
  }

  _inferHeaderAndBranch(l1, l2) {
    const hit = intersectLineLine(l1.geometry.start, l1.geometry.end, l2.geometry.start, l2.geometry.end, { asSegments: false });
    if (!hit) return null;
    const onL1 = hit.t >= -1e-3 && hit.t <= 1 + 1e-3;
    const onL2 = hit.u >= -1e-3 && hit.u <= 1 + 1e-3;
    const l1Mid = Math.abs(hit.t - 0.5);
    const l2Mid = Math.abs(hit.u - 0.5);
    if (onL1 && (!onL2 || l1Mid < l2Mid)) return { header: l1, branch: l2, point: hit.point };
    if (onL2) return { header: l2, branch: l1, point: hit.point };
    return null;
  }

  handlePointerMove(ev) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    const rawPt = this._pickWorldPoint(ev, 0);
    if (!rawPt) return;
    const snap = this.snapController?.isSnapEnabled?.() ? this.snapController.resolveSnap(rawPt) : null;
    const pt = snap?.point || rawPt;
    if (snap?.point) this.renderer?.setSnapGlyph?.(snap);
    else this.renderer?.clearSnapGlyph?.();

    if (this.activeTool === CadRoutingTool.AUTO_BEND && this.step === 1) {
      const polyCorner = this._findNearbyPolylineCorner(pt);
      const lineCorner = !polyCorner ? this._findNearbyCornerLines(pt) : null;
      const markerPt = polyCorner?.point || lineCorner?.point || null;
      this._renderMarker(markerPt, 0x38bdf8);
    } else if (this.activeTool === CadRoutingTool.AUTO_TEE && this.step === 1) {
      const pair = this._findNearbyCornerLines(pt);
      const junction = pair ? this._inferHeaderAndBranch(pair.line1, pair.line2) : null;
      this._renderMarker(junction?.point || null, 0x10b981);
    }
  }

  handlePointerClick(ev) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar')) return;
    const rawPt = this._pickWorldPoint(ev, 0) || { x: 0, y: 0, z: 0 };
    const snap = this.snapController?.isSnapEnabled?.() ? this.snapController.resolveSnap(rawPt) : null;
    const pt = snap?.point || rawPt;
    let hitEntity = this._pickEntityAt(ev, pt);
    if (!hitEntity && snap?.entityId) hitEntity = this.cadSession.getEntity(snap.entityId);
    this.processAction(hitEntity, pt);
    ev.stopPropagation();
  }

  processAction(hitEntity, clickPoint) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return null;
    if (this.activeTool === CadRoutingTool.AUTO_BEND) return this._processAutoBend(hitEntity, clickPoint);
    if (this.activeTool === CadRoutingTool.AUTO_TEE) return this._processAutoTee(hitEntity, clickPoint);
    return null;
  }

  _processAutoBend(entity, clickPoint) {
    if (this.step === 1) {
      if (clickPoint) {
        const polyCorner = this._findNearbyPolylineCorner(clickPoint, entity);
        if (polyCorner) return this._commitPolylineBend(polyCorner.poly, polyCorner.vertexIndex);
        if (!entity || entity.type !== 'LINE') {
          const lineCorner = this._findNearbyCornerLines(clickPoint);
          if (lineCorner) return this._commitLineBend(lineCorner.line1, lineCorner.line2);
        }
      }
      if (entity?.type === 'LINE') {
        const lineCorner = clickPoint ? this._findNearbyCornerLines(clickPoint) : null;
        if (lineCorner && (lineCorner.line1.id === entity.id || lineCorner.line2.id === entity.id)) {
          return this._commitLineBend(lineCorner.line1, lineCorner.line2);
        }
        this.pickedEntity1 = entity;
        this.step = 2;
        this._updatePrompt();
        return { step: 2, entity1: entity };
      }
      this.onPromptChange('AUTO-BEND: Click a polyline corner or 1st line.');
      return null;
    }

    if (this.step === 2 && this.pickedEntity1) {
      const line2 = entity?.type === 'LINE' ? entity : this._nearbyEntities(clickPoint).find((e) => e.type === 'LINE' && e.id !== this.pickedEntity1.id);
      if (!line2 || line2.id === this.pickedEntity1.id) return null;
      const res = this._commitLineBend(this.pickedEntity1, line2);
      this.pickedEntity1 = null;
      this.step = 1;
      this._updatePrompt();
      return res;
    }
    return null;
  }

  _processAutoTee(entity, clickPoint) {
    if (this.step === 1) {
      if (clickPoint && !entity) {
        const pair = this._findNearbyCornerLines(clickPoint);
        const inferred = pair ? this._inferHeaderAndBranch(pair.line1, pair.line2) : null;
        if (inferred) return this._commitAutoTee(inferred.header, inferred.branch);
      }
      const header = entity?.type === 'LINE' ? entity : this._nearbyEntities(clickPoint).find((e) => e.type === 'LINE');
      if (!header) {
        this.onPromptChange('AUTO-TEE: Click a Header pipe line first.');
        return null;
      }
      this.pickedEntity1 = header;
      this.step = 2;
      this._updatePrompt();
      return { step: 2, header };
    }

    if (this.step === 2 && this.pickedEntity1) {
      const branch = entity?.type === 'LINE' && entity.id !== this.pickedEntity1.id
        ? entity
        : this._nearbyEntities(clickPoint).find((e) => e.type === 'LINE' && e.id !== this.pickedEntity1.id);
      if (!branch) return null;
      const res = this._commitAutoTee(this.pickedEntity1, branch);
      this.pickedEntity1 = null;
      this.step = 1;
      this._updatePrompt();
      return res;
    }
    return null;
  }

  _commitLineBend(line1, line2) {
    try {
      const cmd = new FilletCommand({ entity1Id: line1.id, entity2Id: line2.id, radius: this.bendRadius });
      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
      if (cmd.createdArc) {
        this.cadSession.selectionManager?.select([cmd.createdArc.id]);
        this.gripController?.setSelectedEntities?.([cmd.createdArc], this.cadSession.document);
      }
      this.emit('debug:trace', { scope: 'cad-routing-modify', event: 'AUTO_BEND_COMMIT', ok: true, timestamp: Date.now(), details: { line1Id: line1.id, line2Id: line2.id, radius: this.bendRadius, arcId: cmd.createdArc?.id || null } });
      this.onPromptChange(`AUTO-BEND: Created R=${this.bendRadius} elbow arc.`);
      return { ok: true, kind: 'line-fillet', createdArc: cmd.createdArc, renderModel: res.renderModel };
    } catch (err) {
      this.onPromptChange(`AUTO-BEND error: ${err.message}`);
      return { ok: false, error: err.message };
    }
  }

  _commitPolylineBend(poly, vertexIndex) {
    try {
      const cmd = new AutoBendPolylineCommand({ entityId: poly.id, vertexIndex, radius: this.bendRadius });
      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
      this.cadSession.selectionManager?.select([poly.id]);
      this.gripController?.setSelectedEntities?.([poly], this.cadSession.document);
      this.emit('debug:trace', { scope: 'cad-routing-modify', event: 'AUTO_BEND_POLY_COMMIT', ok: true, timestamp: Date.now(), details: { entityId: poly.id, vertexIndex, radius: this.bendRadius } });
      this.onPromptChange(`AUTO-BEND: Converted vertex #${vertexIndex} to R=${this.bendRadius} bend.`);
      return { ok: true, kind: 'polyline-bulge', entityId: poly.id, vertexIndex, renderModel: res.renderModel };
    } catch (err) {
      this.onPromptChange(`AUTO-BEND error: ${err.message}`);
      return { ok: false, error: err.message };
    }
  }

  _commitAutoTee(header, branch) {
    try {
      const cmd = new AutoTeeCommand({
        headerId: header.id,
        branchId: branch.id,
        splitHeader: this.splitHeaderOnTee,
        insertSymbol: this.insertTeeSymbol,
      });
      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
      const teeInsert = cmd.createdEntities.find((e) => e.type === 'INSERT') || cmd.createdEntities[0] || branch;
      if (teeInsert) {
        this.cadSession.selectionManager?.select([teeInsert.id]);
        this.gripController?.setSelectedEntities?.([teeInsert], this.cadSession.document);
      }
      this.emit('debug:trace', {
        scope: 'cad-routing-modify',
        event: 'AUTO_TEE_COMMIT',
        ok: true,
        timestamp: Date.now(),
        details: { headerId: header.id, branchId: branch.id, junctionPoint: cmd.junctionPoint, rotation: cmd.teeRotationDeg },
      });
      this.onPromptChange(`AUTO-TEE: Connected branch onto header at (${Math.round(cmd.junctionPoint.x)}, ${Math.round(cmd.junctionPoint.y)}).`);
      return { ok: true, junctionPoint: cmd.junctionPoint, rotation: cmd.teeRotationDeg, createdEntities: cmd.createdEntities, renderModel: res.renderModel };
    } catch (err) {
      this.onPromptChange(`AUTO-TEE error: ${err.message}`);
      return { ok: false, error: err.message };
    }
  }

  handleKeyDown(ev) {
    if (!this.activeTool) return false;
    if (/input|textarea|select/i.test(ev.target?.tagName || '')) return false;
    if (ev.key === 'Escape') {
      this.cancelTool();
      ev.preventDefault?.();
      ev.stopPropagation?.();
      return true;
    }
    return false;
  }

  _renderMarker(pt, color = 0x38bdf8) {
    if (!this.THREE || !this._markerGroup) return;
    this._clearMarker();
    if (!pt) return;
    const s = 140;
    const z = (pt.z || 0) + 1;
    const geom = new this.THREE.BufferGeometry();
    geom.setAttribute('position', new this.THREE.Float32BufferAttribute([
      pt.x - s, pt.y, z, pt.x, pt.y + s, z,
      pt.x, pt.y + s, z, pt.x + s, pt.y, z,
      pt.x + s, pt.y, z, pt.x, pt.y - s, z,
      pt.x, pt.y - s, z, pt.x - s, pt.y, z,
    ], 3));
    const mat = new this.THREE.LineBasicMaterial({ color, depthTest: false });
    this._markerGroup.add(new this.THREE.LineSegments(geom, mat));
    this._markerGroup.visible = true;
    this.renderer?.renderNow?.();
  }

  _clearMarker() {
    if (!this._markerGroup) return;
    while (this._markerGroup.children.length > 0) {
      const c = this._markerGroup.children[0];
      this._markerGroup.remove(c);
      c.geometry?.dispose?.();
      c.material?.dispose?.();
    }
    this._markerGroup.visible = false;
  }

  destroy() {
    this.cancelTool();
    this.detachEvents();
    if (this._markerGroup && this.renderer) this.renderer.removeOverlayGroup?.(this._markerGroup);
  }
}
