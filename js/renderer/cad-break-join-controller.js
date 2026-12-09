/**
 * js/renderer/cad-break-join-controller.js
 *
 * Interactive CAD Break / Split and Join Tool Controller.
 * - BREAK: Supports 1-click Split at Point (Enter or duplicate point) and 2-point Break with Gap
 *   across LINE, ARC, CIRCLE, and LWPOLYLINE, with magnetic O-Snap and visual break markers.
 * - JOIN: Chains contiguous LINE, ARC, and open LWPOLYLINE entities into a single continuous LWPOLYLINE.
 */

import { BreakEntityCommand, JoinCommand } from '../../core/commands/cad/index.js';
import { pointDistance } from '../../core/geometry/cad-intersections.js';

export const CadBreakJoinTool = Object.freeze({
  BREAK: 'BREAK',
  JOIN: 'JOIN',
});

const BREAKABLE_TYPES = new Set(['LINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'SPLINE', 'LWPOLYLINE', 'POLYLINE']);
const requiresTwoPoints=e=>{if(e?.type==='CIRCLE'||(e?.type==='SPLINE'&&(e.attributes?.flags&1)))return true;if(e?.type!=='ELLIPSE')return false;const sweep=Math.abs((e.geometry?.endParam??2*Math.PI)-(e.geometry?.startParam??0));return sweep<1e-12||sweep>=2*Math.PI-1e-9;};
const JOINABLE_TYPES = new Set(['LINE', 'ARC', 'LWPOLYLINE']);

export class CadBreakJoinController {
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
    this.targetEntity = null;
    this.breakPoint1 = null;
    this.splitOnly = false;
    this.pickedIds = [];

    this.THREE = renderer?.getThree?.() || renderer?._three || (typeof window !== 'undefined' && window.THREE) || null;
    this._markerGroup = null;
    this._initMarkerGroup();

    this._boundPointerHandler = null;
    if (autoAttach && this.container) {
      this.attachEvents(this.container);
    }
  }

  _initMarkerGroup() {
    if (!this.THREE || !this.renderer) return;
    this._markerGroup = new this.THREE.Group();
    this._markerGroup.name = 'CadBreakMarkerOverlay';
    this._markerGroup.visible = false;
    this.renderer.addOverlayGroup?.(this._markerGroup,{cadOnly:true});
  }

  attachEvents(container) {
    if (!container || typeof window === 'undefined') return;
    this.detachEvents();
    this.container = container;
    this._boundPointerHandler = {
      click: (ev) => this.handlePointerClick(ev),
      move: (ev) => this.handlePointerMove(ev),
      keydown: (ev) => this.handleKeyDown(ev),
    };
    container.addEventListener('click', this._boundPointerHandler.click);
    container.addEventListener('pointermove', this._boundPointerHandler.move);
    if (this._standaloneKeyEvents) window.addEventListener('keydown', this._boundPointerHandler.keydown);
  }

  detachEvents() {
    if (!this._boundPointerHandler) return;
    if (this.container) {
      this.container.removeEventListener('click', this._boundPointerHandler.click);
      this.container.removeEventListener('pointermove', this._boundPointerHandler.move);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._boundPointerHandler.keydown);
    }
    this._boundPointerHandler = null;
  }

  isToolActive() {
    return Boolean(this.activeTool);
  }

  activateTool(toolName, options = {}) {
    const upper = String(toolName || '').toUpperCase();
    if (!Object.values(CadBreakJoinTool).includes(upper)) {
      this.cancelTool();
      return false;
    }

    if (upper === CadBreakJoinTool.JOIN) {
      const preIds = (this.cadSession?.selectionManager?.getIds() || []).filter((id) => {
        const ent = this.cadSession?.getEntity?.(id);
        return ent && JOINABLE_TYPES.has(String(ent.type).toUpperCase());
      });
      if (preIds.length >= 2 && !options.interactivePick) {
        const res = this.executeJoin(preIds);
        if (res?.ok) return res;
      }
      this.activeTool = CadBreakJoinTool.JOIN;
      this.step = 1;
      this.pickedIds = [...preIds];
      this.targetEntity = null;
      this.breakPoint1 = null;
    } else {
      this.activeTool = CadBreakJoinTool.BREAK;
      this.step = 1;
      this.targetEntity = null;
      this.breakPoint1 = null;
      this.splitOnly = Boolean(options.splitAtPoint);
      this.pickedIds = [];
    }

    if (this.container) this.container.style.cursor = 'crosshair';
    this._updatePrompt();
    this.emit('debug:trace', {
      scope: 'cad-break-join',
      event: 'TOOL_ACTIVATE',
      ok: true,
      timestamp: Date.now(),
      details: { tool: this.activeTool, splitOnly: this.splitOnly, preselected: this.pickedIds.length },
    });
    return true;
  }

  cancelTool() {
    if (!this.activeTool) return;
    const prior = this.activeTool;
    this.activeTool = null;
    this.step = 0;
    this.targetEntity = null;
    this.breakPoint1 = null;
    this.splitOnly = false;
    this.pickedIds = [];
    this._clearMarkers();
    this.renderer?.clearSnapGlyph?.();
    if (this.container) this.container.style.cursor = '';
    this.onPromptChange('');
    this.emit('debug:trace', {
      scope: 'cad-break-join',
      event: 'TOOL_CANCEL',
      ok: true,
      timestamp: Date.now(),
      details: { tool: prior },
    });
  }

  getStatusPrompt() {
    if (!this.activeTool) return '';
    if (this.activeTool === CadBreakJoinTool.BREAK) {
      if (this.step === 1) {
        return this.splitOnly
          ? 'SPLIT: Click line, arc, ellipse, spline, or polyline at split point (O-Snap enabled) [Esc: Cancel]'
          : 'BREAK: Click entity at first break point (O-Snap enabled) [Esc: Cancel]';
      }
      if (requiresTwoPoints(this.targetEntity)) {
        return 'BREAK (closed curve): Click 2nd point to remove CCW interval [Esc: Cancel]';
      }
      return 'BREAK: Click 2nd point for gap, or press Enter / click same point to split [Esc: Cancel]';
    }
    return `JOIN: Click contiguous lines/arcs/polylines (${this.pickedIds.length} picked), press Enter to join [Esc: Cancel]`;
  }

  _updatePrompt() {
    this.onPromptChange(this.getStatusPrompt());
  }

  _pickWorldPoint(ev, planeZ = 0) {
    if (!this.renderer || !this.container) return null;
    const rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    return this.renderer.pickPlane ? this.renderer.pickPlane(ndcX, ndcY, planeZ) : null;
  }

  _pickEntityAt(ev, fallbackWorldPoint = null) {
    if (this.renderer && this.container) {
      const rect = this.container.getBoundingClientRect();
      if (rect.width && rect.height) {
        const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        const hit = this.renderer.pick(ndcX, ndcY);
        if (hit?.comp && this.cadSession?.hasDocument?.()) {
          const entityId = hit.comp.sourceEntityId || hit.comp.id;
          const ent = this.cadSession.getEntity(entityId);
          if (ent) return ent;
        }
      }
    }
    return this._resolveNearbyEntity(fallbackWorldPoint);
  }

  _resolveNearbyEntity(worldPt, allowedSet = BREAKABLE_TYPES) {
    if (!worldPt || !this.cadSession?.hasDocument?.()) return null;
    const spatial = this.cadSession.spatialIndex;
    if (!spatial?.searchPoint) return null;
    const tol = this.snapController?.calculateWorldTolerance?.(this.renderer?._camera, this.container?.clientHeight || 800) || 250;
    const ids = spatial.searchPoint(worldPt.x, worldPt.y, Math.max(tol, 50));
    for (const id of ids) {
      const ent = this.cadSession.getEntity(id);
      if (ent && !ent.state?.deleted && allowedSet.has(String(ent.type).toUpperCase())) return ent;
    }
    return null;
  }

  _resolveSnappedPoint(rawPt) {
    if (!rawPt) return null;
    if (this.snapController?.isSnapEnabled?.()) {
      const cand = this.snapController.resolveSnap(rawPt, this.breakPoint1);
      if (cand?.point) {
        this.renderer?.setSnapGlyph?.(cand);
        return cand;
      }
      this.renderer?.clearSnapGlyph?.();
    }
    return { point: { x: rawPt.x, y: rawPt.y, z: rawPt.z || 0 }, entityId: null };
  }

  handlePointerMove(ev) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    if (this.activeTool !== CadBreakJoinTool.BREAK) return;
    const rawPt = this._pickWorldPoint(ev, this.targetEntity?.geometry?.start?.z || 0);
    if (!rawPt) return;
    const snap = this._resolveSnappedPoint(rawPt);
    const hoverPt = snap?.point || rawPt;
    this._renderMarkers(this.breakPoint1, hoverPt);
  }

  handlePointerClick(ev) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar')) return;
    const rawPt = this._pickWorldPoint(ev, this.targetEntity?.geometry?.start?.z || 0) || { x: 0, y: 0, z: 0 };
    const snap = this._resolveSnappedPoint(rawPt);
    const pt = snap?.point || rawPt;
    let hitEntity = this._pickEntityAt(ev, pt);
    if (!hitEntity && snap?.entityId) hitEntity = this.cadSession.getEntity(snap.entityId);
    this.processAction(hitEntity, pt);
    ev.stopPropagation();
  }

  processAction(hitEntity, clickPoint) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return null;
    if (this.activeTool === CadBreakJoinTool.BREAK) return this._processBreak(hitEntity, clickPoint);
    if (this.activeTool === CadBreakJoinTool.JOIN) return this._processJoinPick(hitEntity, clickPoint);
    return null;
  }

  _processBreak(entity, clickPoint) {
    const allowed = entity && BREAKABLE_TYPES.has(String(entity.type).toUpperCase())
      ? entity
      : (this.step === 1 ? this._resolveNearbyEntity(clickPoint, BREAKABLE_TYPES) : this.targetEntity);

    if (this.step === 1) {
      if (!allowed) {
        this.onPromptChange('BREAK: No breakable entity found. Click a line, arc, circle, ellipse, spline, or polyline.');
        return null;
      }
      const pt1 = clickPoint || allowed.geometry?.start || allowed.geometry?.center || { x: 0, y: 0, z: 0 };
      if (this.splitOnly && !requiresTwoPoints(allowed)) {
        return this._commitBreak(allowed, pt1, null);
      }
      this.targetEntity = allowed;
      this.breakPoint1 = { x: pt1.x, y: pt1.y, z: pt1.z ?? 0 };
      this.step = 2;
      this._renderMarkers(this.breakPoint1, null);
      this._updatePrompt();
      return { step: 2, entityId: allowed.id, point1: this.breakPoint1 };
    }

    if (this.step === 2 && this.targetEntity) {
      const pt2 = clickPoint || this.breakPoint1;
      const dist = pointDistance(this.breakPoint1, pt2);
      const splitTol = this.snapController?.calculateWorldTolerance?.(this.renderer?._camera, this.container?.clientHeight || 800) * 0.25 || 1e-2;
      const useSplit = dist <= Math.max(splitTol, 1e-3) && !requiresTwoPoints(this.targetEntity);
      return this._commitBreak(this.targetEntity, this.breakPoint1, useSplit ? null : pt2);
    }
    return null;
  }

  _commitBreak(target, point1, point2 = null) {
    try {
      const cmd = new BreakEntityCommand({ entityId: target.id, point1, point2 });
      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });

      const activeIds = [target.id, ...(cmd.createdEntities || []).map((e) => e.id)].filter((id) => this.cadSession.getEntity(id));
      if (activeIds.length) {
        this.cadSession.selectionManager?.select(activeIds);
        const entities = activeIds.map((id) => this.cadSession.getEntity(id)).filter(Boolean);
        this.gripController?.setSelectedEntities?.(entities, this.cadSession.document);
      }

      const mode = point2 ? 'gap' : 'split';
      this.emit('debug:trace', {
        scope: 'cad-break-join',
        event: 'BREAK_COMMIT',
        ok: true,
        timestamp: Date.now(),
        details: { entityId: target.id, mode, createdCount: cmd.createdEntities?.length || 0 },
      });

      this.targetEntity = null;
      this.breakPoint1 = null;
      this.step = 1;
      this._clearMarkers();
      this.onPromptChange(`BREAK (${mode}): Completed. Click next entity to break [Esc: Cancel]`);
      return { ok: true, mode, entityId: target.id, createdEntities: cmd.createdEntities, renderModel: res.renderModel };
    } catch (err) {
      this.targetEntity = null;
      this.breakPoint1 = null;
      this.step = 1;
      this._clearMarkers();
      this.onPromptChange(`BREAK error: ${err.message}`);
      return { ok: false, error: err.message };
    }
  }

  _processJoinPick(entity, clickPoint) {
    const picked = entity && JOINABLE_TYPES.has(String(entity.type).toUpperCase())
      ? entity
      : this._resolveNearbyEntity(clickPoint, JOINABLE_TYPES);
    if (!picked) {
      this.onPromptChange('JOIN: Click a line, arc, or open polyline to include.');
      return null;
    }
    if (!this.pickedIds.includes(picked.id)) {
      this.pickedIds.push(picked.id);
    }
    this.cadSession.selectionManager?.select(this.pickedIds);
    const entities = this.pickedIds.map((id) => this.cadSession.getEntity(id)).filter(Boolean);
    this.gripController?.setSelectedEntities?.(entities, this.cadSession.document);
    this._updatePrompt();
    return { pickedIds: [...this.pickedIds] };
  }

  executeJoin(entityIds = this.pickedIds) {
    if (!this.cadSession?.hasDocument?.()) return null;
    const ids = Array.isArray(entityIds) ? entityIds : [];
    if (ids.length < 2) {
      this.onPromptChange('JOIN: Select at least 2 contiguous entities first.');
      return { ok: false, error: 'Select at least 2 contiguous entities' };
    }
    try {
      const cmd = new JoinCommand(ids);
      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });

      if (cmd.createdPolyline) {
        this.cadSession.selectionManager?.select([cmd.createdPolyline.id]);
        this.gripController?.setSelectedEntities?.([cmd.createdPolyline], this.cadSession.document);
      }

      this.emit('debug:trace', {
        scope: 'cad-break-join',
        event: 'JOIN_COMMIT',
        ok: true,
        timestamp: Date.now(),
        details: { mergedCount: ids.length, createdId: cmd.createdPolyline?.id || null },
      });

      this.cancelTool();
      this.onPromptChange(`JOIN: Merged ${ids.length} entities into LWPOLYLINE.`);
      return { ok: true, createdPolyline: cmd.createdPolyline, renderModel: res.renderModel };
    } catch (err) {
      this.onPromptChange(`JOIN error: ${err.message}`);
      return { ok: false, error: err.message };
    }
  }

  confirmAction() {
    if (this.activeTool === CadBreakJoinTool.BREAK && this.step === 2 && this.targetEntity) {
      if (requiresTwoPoints(this.targetEntity)) {
        this.onPromptChange('BREAK (closed curve): Pick a 2nd point to remove a curve interval.');
        return null;
      }
      return this._commitBreak(this.targetEntity, this.breakPoint1, null);
    }
    if (this.activeTool === CadBreakJoinTool.JOIN && this.pickedIds.length >= 2) {
      return this.executeJoin(this.pickedIds);
    }
    return null;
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
    if (ev.key === 'Enter') {
      const res = this.confirmAction();
      if (res) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        return true;
      }
    }
    return false;
  }

  _renderMarkers(anchorPt, hoverPt) {
    if (!this.THREE || !this._markerGroup) return;
    this._clearMarkers();
    const pts = [anchorPt, hoverPt].filter(Boolean);
    if (!pts.length) return;
    const size = 120;
    const positions = [];
    for (const p of pts) {
      const z = (p.z || 0) + 1;
      positions.push(p.x - size, p.y - size, z, p.x + size, p.y + size, z);
      positions.push(p.x - size, p.y + size, z, p.x + size, p.y - size, z);
    }
    const geom = new this.THREE.BufferGeometry();
    geom.setAttribute('position', new this.THREE.Float32BufferAttribute(positions, 3));
    const mat = new this.THREE.LineBasicMaterial({ color: 0xf59e0b, depthTest: false });
    this._markerGroup.add(new this.THREE.LineSegments(geom, mat));
    this._markerGroup.visible = true;
    this.renderer?.renderNow?.();
  }

  _clearMarkers() {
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
    if (this._markerGroup && this.renderer) {
      this.renderer.removeOverlayGroup?.(this._markerGroup);
    }
  }
}
