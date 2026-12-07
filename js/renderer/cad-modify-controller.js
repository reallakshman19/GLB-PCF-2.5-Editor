import {sourcePlaneZ} from '../../core/geometry/cad-source-plane.js';
/**
 * js/renderer/cad-modify-controller.js
 *
 * Interactive CAD Extended Modify Toolset Controller.
 * Manages prompt-guided, multi-step state machines for:
 * - FILLET: Tangent arc or sharp corner join between two lines.
 * - CHAMFER: Beveled segment at distances D1, D2 between two lines.
 * - OFFSET: Concentric / parallel geometry copies at specified distance.
 * - TRIM: Trims geometry at cutting intersection edges.
 * - EXTEND: Extends lines to boundary intersections.
 */

import {
  FilletCommand,
  ChamferCommand,
  OffsetCommand,
  TrimEntitiesCommand,
  ExtendEntitiesCommand,
  DeleteEntitiesCommand,
} from '../../core/commands/cad/index.js';
import {
  CadTransformController,
  CadTransformTool,
} from './cad-transform-controller.js';
import {
  CadBreakJoinController,
  CadBreakJoinTool,
} from './cad-break-join-controller.js';
import {
  CadRoutingModifyController,
  CadRoutingTool,
} from './cad-routing-modify-controller.js';
import {
  CadUtilityToolsController,
  CadUtilityTool,
} from './cad-utility-tools-controller.js';

export const CadModifyTool = Object.freeze({
  FILLET: 'FILLET',
  CHAMFER: 'CHAMFER',
  OFFSET: 'OFFSET',
  TRIM: 'TRIM',
  EXTEND: 'EXTEND',
  MOVE: 'MOVE',
  COPY: 'COPY',
  ROTATE: 'ROTATE',
  SCALE: 'SCALE',
  MIRROR: 'MIRROR',
  STRETCH: 'STRETCH',
  BREAK: 'BREAK',
  JOIN: 'JOIN',
  AUTO_BEND: 'AUTO_BEND',
  AUTO_TEE: 'AUTO_TEE',
  EXPLODE: 'EXPLODE',
  MATCHPROP: 'MATCHPROP',
  DELETE: 'DELETE',
  DIST: 'DIST',
  AREA: 'AREA',
  ARRAY: 'ARRAY',
  SELECTSIMILAR: 'SELECTSIMILAR',
});

export class CadModifyController {
  /**
   * @param {Object} options
   * @param {HTMLElement} [options.container]
   * @param {import('./scene-renderer.js').SceneRenderer} [options.renderer]
   * @param {import('../ui/cad/cad-document-session.js').CadDocumentSession} [options.cadSession]
   * @param {Function} [options.onPromptChange] Callback to update UI status prompt text
   * @param {Function} [options.emit] Custom event emitter
   */
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    overlay = null,
    gripController = null,
    snapController = null,
    onPromptChange = null,
    onSelectSimilar = null,
    standaloneKeyEvents = true,
    emit = null,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.overlay = overlay;
    this.gripController = gripController;
    this._snapController = snapController;
    this._standaloneKeyEvents = standaloneKeyEvents !== false;
    this.onPromptChange = onPromptChange || (() => {});
    this.emit = emit || (() => {});

    const subOpts = { container, renderer, cadSession, overlay, gripController, snapController, onPromptChange: (p) => this.onPromptChange(p), onSelectSimilar, emit: this.emit, autoAttach: false, standaloneKeyEvents: false };
    this.transformController = new CadTransformController(subOpts);
    this.breakJoinController = new CadBreakJoinController(subOpts);
    this.routingModifyController = new CadRoutingModifyController(subOpts);
    this.utilityController = new CadUtilityToolsController({
      ...subOpts,
      onPromptChange: (p) => this.onPromptChange(p),
    });

    this.activeTool = null;
    this.step = 0;
    this.pickedEntity1 = null;
    this.pickedEntity2 = null;
    this.targetEntityIds = [];
    this.basePoint = null;
    this.shouldAllowShortcut = null;

    // Tool parameters (in CAD drawing units, default mm)
    this.params = {
      filletRadius: 50,
      chamferDist1: 50,
      chamferDist2: 50,
      offsetDistance: 100,
    };

    this._boundPointerHandler = null;
    if (this.container) {
      this.attachEvents(this.container);
    }
  }

  attachEvents(container) {
    if (!container || typeof window === 'undefined') return;
    this.detachEvents();
    this.container = container;

    const onPointerClick = (ev) => this.handlePointerClick(ev);
    const onPointerMove = (ev) => this.handlePointerMove(ev);
    const onKeyDown = (ev) => this.handleKeyDown(ev);

    container.addEventListener('click', onPointerClick);
    container.addEventListener('pointermove', onPointerMove);
    if (this._standaloneKeyEvents) window.addEventListener('keydown', onKeyDown);

    this._boundPointerHandler = { onPointerClick, onPointerMove, onKeyDown };
  }

  detachEvents() {
    if (!this._boundPointerHandler) return;
    const { onPointerClick, onPointerMove, onKeyDown } = this._boundPointerHandler;
    if (this.container) {
      this.container.removeEventListener('click', onPointerClick);
      this.container.removeEventListener('pointermove', onPointerMove);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onKeyDown);
    }
    this._boundPointerHandler = null;
  }

  setParam(name, value) {
    const num = Number(value);
    if (Number.isFinite(num) && num >= 0) {
      this.params[name] = num;
      this._updatePrompt();
    }
  }

  setTool(toolName, options = {}) {
    return this.activateTool(toolName, options);
  }

  activateTool(toolName, options = {}) {
    const upper = String(toolName || '').toUpperCase();
    this.cancelTool();
    if (!Object.values(CadModifyTool).includes(upper)) {
      return false;
    }

    if ([CadTransformTool.MOVE, CadTransformTool.COPY, CadTransformTool.ROTATE, CadTransformTool.SCALE, CadTransformTool.STRETCH, CadTransformTool.MIRROR].includes(upper)) {
      return this.transformController.activateTool(upper, options);
    }
    if ([CadBreakJoinTool.BREAK, CadBreakJoinTool.JOIN].includes(upper)) {
      return this.breakJoinController.activateTool(upper, options);
    }
    if ([CadRoutingTool.AUTO_BEND, CadRoutingTool.AUTO_TEE].includes(upper)) {
      return this.routingModifyController.activateTool(upper, options);
    }
    if ([CadUtilityTool.EXPLODE, CadUtilityTool.MATCHPROP, CadUtilityTool.DIST, CadUtilityTool.AREA, CadUtilityTool.ARRAY, CadUtilityTool.SELECTSIMILAR].includes(upper)) {
      return this.utilityController.activateTool(upper, options);
    }
    if (upper === CadModifyTool.DELETE && (this.cadSession?.selectionManager?.count || 0) > 0) {
      return this.deleteSelection();
    }

    this.activeTool = upper;
    this.pickedEntity1 = null;
    this.pickedEntity2 = null;
    this.basePoint = null;
    this.step = 1;

    if (Number.isFinite(options.radius)) this.params.filletRadius = Math.max(0, options.radius);
    if (Number.isFinite(options.dist1)) this.params.chamferDist1 = Math.max(0, options.dist1);
    if (Number.isFinite(options.dist2)) this.params.chamferDist2 = Math.max(0, options.dist2);
    if (Number.isFinite(options.distance)) this.params.offsetDistance = Math.max(0.1, options.distance);

    if (this.container) {
      this.container.style.cursor = 'crosshair';
    }

    this._updatePrompt();
    this.emit('debug:trace', {
      scope: 'cad-modify',
      event: 'TOOL_ACTIVATE',
      ok: true,
      timestamp: Date.now(),
      details: { tool: this.activeTool, params: { ...this.params } },
    });
    return true;
  }

  _delegates() {
    return [this.transformController, this.breakJoinController, this.routingModifyController, this.utilityController].filter(Boolean);
  }

  cancelTool() {
    for (const d of this._delegates()) d.cancelTool?.();
    if (!this.activeTool) return;
    const priorTool = this.activeTool;
    this.activeTool = null;
    this.step = 0;
    this.pickedEntity1 = null;
    this.pickedEntity2 = null;
    this.basePoint = null;
    this.targetEntityIds = [];
    this.overlay?.clearPreviewStretch?.();
    this.renderer?.clearSnapGlyph?.();

    if (this.container) {
      this.container.style.cursor = '';
    }

    this.onPromptChange('');
    this.emit('debug:trace', {
      scope: 'cad-modify',
      event: 'TOOL_CANCEL',
      ok: true,
      timestamp: Date.now(),
      details: { tool: priorTool },
    });
  }

  get snapController() {
    return this._snapController;
  }

  set snapController(v) {
    this._snapController = v;
    for (const d of this._delegates()) d.snapController = v;
  }

  isToolActive() {
    return Boolean(this.activeTool || this._delegates().some((d) => d.activeTool));
  }

  getStatusPrompt() {
    const active = this._delegates().find((d) => d.activeTool);
    if (active) return active.getStatusPrompt();
    if (!this.activeTool) return '';
    switch (this.activeTool) {
      case CadModifyTool.MOVE:
        if (this.step === 0) return 'MOVE: Select objects to move, then click base point';
        if (this.step === 1) return 'MOVE: Specify base point';
        return 'MOVE: Specify second point or displacement';
      case CadModifyTool.FILLET:
        return this.step === 1
          ? `FILLET (R=${this.params.filletRadius}): Select first line`
          : `FILLET (R=${this.params.filletRadius}): Select second line to connect`;
      case CadModifyTool.CHAMFER:
        return this.step === 1
          ? `CHAMFER (D1=${this.params.chamferDist1}, D2=${this.params.chamferDist2}): Select first line`
          : `CHAMFER: Select second line to bevel`;
      case CadModifyTool.OFFSET:
        return this.step === 1
          ? `OFFSET (D=${this.params.offsetDistance}): Select entity to offset`
          : `OFFSET: Click on side to place offset`;
      case CadModifyTool.TRIM:
        return `TRIM: Click section of entity to cut`;
      case CadModifyTool.EXTEND:
        return `EXTEND: Click end of line to extend`;
      case CadModifyTool.DELETE:
        return `DELETE: Click entity to erase [Esc: Cancel]`;
      default:
        return '';
    }
  }

  _updatePrompt() {
    this.onPromptChange(this.getStatusPrompt());
  }

  _getTolerance() {
    return Math.max(80, this.snapController?.calculateWorldTolerance?.(this.renderer?._camera, this.container?.clientHeight || 800) || 250);
  }

  _resolveNearbyEntity(pt) {
    if (!pt || !this.cadSession?.hasDocument?.()) return null;
    const ids = this.cadSession.spatialIndex?.searchPoint?.(pt.x, pt.y, this._getTolerance(), { preferSmallest: true }) || [];
    for (const id of ids) {
      const ent = this.cadSession.getEntity(id);
      if (ent && !ent.state?.deleted) return ent;
    }
    return null;
  }

  _pickEntityAt(ev, fallbackWorldPt = null) {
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
    return this._resolveNearbyEntity(fallbackWorldPt);
  }

  _pickWorldPoint(ev, planeZ = 0) {
    if (!this.renderer || !this.container) return null;
    const rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    return this.renderer.pickPlane ? this.renderer.pickPlane(ndcX, ndcY, planeZ) : null;
  }

  handlePointerClick(ev) {
    if (this.transformController?.activeTool) {
      this.transformController.handlePointerClick(ev);
      ev.stopPropagation();
      return;
    }
    for (const d of [this.breakJoinController, this.routingModifyController, this.utilityController]) {
      if (d?.activeTool) { d.handlePointerClick(ev); return; }
    }

    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar')) return;

    const rawPt = this._pickWorldPoint(ev, 0) || { x: 0, y: 0, z: 0 };
    const snap = this.snapController?.isSnapEnabled?.() ? this.snapController.resolveSnap(rawPt) : null;
    const clickPoint = snap?.point || rawPt;
    let hitEntity = this._pickEntityAt(ev, clickPoint);
    if (!hitEntity && snap?.entityId) hitEntity = this.cadSession.getEntity(snap.entityId);

    this.processAction(hitEntity, clickPoint);
    ev.stopPropagation();
  }

  processAction(hitEntity, clickPoint) {
    for (const d of [this.breakJoinController, this.routingModifyController, this.utilityController]) {
      if (d?.activeTool) return d.processAction(hitEntity, clickPoint);
    }
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return null;

    const target = hitEntity || (this.activeTool !== CadModifyTool.OFFSET || this.step === 1 ? this._resolveNearbyEntity(clickPoint) : null);
    switch (this.activeTool) {
      case CadModifyTool.FILLET:
        return this._processFillet(target);
      case CadModifyTool.CHAMFER:
        return this._processChamfer(target);
      case CadModifyTool.OFFSET:
        return this._processOffset(target, clickPoint);
      case CadModifyTool.TRIM:
        return this._processTrim(target, clickPoint);
      case CadModifyTool.EXTEND:
        return this._processExtend(target, clickPoint);
      case CadModifyTool.DELETE:
        return this._processDelete(target);
      default:
        return null;
    }
  }

  _processDelete(entity) {
    if (!entity) return null;
    const res = this._execModify(new DeleteEntitiesCommand([entity.id]), 'DELETE_SELECTION_COMMIT', { count: 1, ids: [entity.id] });
    if (res.ok) {
      this.cadSession.selectionManager?.remove?.([entity.id]);
      this.gripController?.clearSelection?.();
      this.onPromptChange(`Deleted ${entity.type}. Click next entity to delete [Esc: Cancel]`);
    }
    return res;
  }

  handlePointerMove(ev) {
    for (const d of this._delegates()) if (d.activeTool) d.handlePointerMove(ev);
    if (this.activeTool && this.snapController?.isSnapEnabled?.()) {
      const rawPt = this._pickWorldPoint(ev, 0);
      if (rawPt) {
        const snap = this.snapController.resolveSnap(rawPt);
        if (snap?.point) this.renderer?.setSnapGlyph?.(snap);
        else this.renderer?.clearSnapGlyph?.();
      }
    }
  }

  deleteSelection() {
    if (!this.cadSession?.hasDocument?.()) return null;
    const ids = this.cadSession.selectionManager?.getIds() || [];
    if (!ids.length) return null;

    try {
      const cmd = new DeleteEntitiesCommand(ids);
      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
      this.cadSession.selectionManager?.clear();
      this.renderer?.highlightEntityIds?.([]);
      this.renderer?.clearSnapGlyph?.();
      this.gripController?.clearSelection();
      this.emit('debug:trace', {
        scope: 'cad-modify',
        event: 'DELETE_SELECTION_COMMIT',
        ok: true,
        timestamp: Date.now(),
        details: { count: ids.length, ids },
      });
      this.onPromptChange(`Deleted ${ids.length} entity(s)`);
      return { ok: true, ...res };
    } catch (err) {
      const msg = err?.message || String(err);
      this.emit('debug:trace', { scope: 'cad-modify', event: 'DELETE_SELECTION_FAIL', ok: false, timestamp: Date.now(), details: { message: msg, ids } });
      this.onPromptChange(`DELETE error: ${msg}`);
      return { ok: false, error: msg };
    }
  }

  handleEntityClick(entity, pickPoint = null) {
    return this.processAction(entity, pickPoint);
  }

  handleCanvasClick(worldPoint) {
    return this.processAction(null, worldPoint);
  }

  _execModify(cmd, eventName, details) {
    try {
      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
      this.emit('debug:trace', { scope: 'cad-modify', event: eventName, ok: true, timestamp: Date.now(), details });
      return { ok: true, ...res };
    } catch (err) {
      this.onPromptChange(`${cmd.name} error: ${err.message}`);
      return { ok: false, error: err.message };
    }
  }

  _coplanarEdgeIds(target, types = ['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE']) {
    const doc = this.cadSession.document;
    if (!doc || !Array.isArray(doc.entities)) return [];
    const targetZ=sourcePlaneZ(target);
    if(targetZ==null)return [];
    return doc.entities.filter(e=>{
      if(!e||e.id===target.id||e.state?.deleted||!types.includes(e.type))return false;
      const z=sourcePlaneZ(e);return z!=null&&Math.abs(z-targetZ)<=1e-8;
    }).map(e=>e.id);
  }

  _processFillet(entity) {
    if (!entity || entity.type !== 'LINE') return null;
    if (this.step === 1) {
      this.pickedEntity1 = entity;
      this.step = 2;
      this._updatePrompt();
      return { step: 2, entity1: entity };
    }
    if (this.step === 2 && this.pickedEntity1) {
      if (entity.id === this.pickedEntity1.id) return null;
      const cmd = new FilletCommand({ entity1Id: this.pickedEntity1.id, entity2Id: entity.id, radius: this.params.filletRadius });
      const res = this._execModify(cmd, 'FILLET_COMMIT', { entity1Id: this.pickedEntity1.id, entity2Id: entity.id, radius: this.params.filletRadius });
      this.step = 1;
      this.pickedEntity1 = null;
      if (res.ok) this._updatePrompt();
      return res;
    }
    return null;
  }

  _processChamfer(entity) {
    if (!entity || entity.type !== 'LINE') return null;
    if (this.step === 1) {
      this.pickedEntity1 = entity;
      this.step = 2;
      this._updatePrompt();
      return { step: 2, entity1: entity };
    }
    if (this.step === 2 && this.pickedEntity1) {
      if (entity.id === this.pickedEntity1.id) return null;
      const cmd = new ChamferCommand({ entity1Id: this.pickedEntity1.id, entity2Id: entity.id, dist1: this.params.chamferDist1, dist2: this.params.chamferDist2 });
      const res = this._execModify(cmd, 'CHAMFER_COMMIT', { entity1Id: this.pickedEntity1.id, entity2Id: entity.id, dist1: this.params.chamferDist1, dist2: this.params.chamferDist2 });
      this.step = 1;
      this.pickedEntity1 = null;
      if (res.ok) this._updatePrompt();
      return res;
    }
    return null;
  }

  _processOffset(entity, clickPoint) {
    if (this.step === 1) {
      if (!entity) return null;
      this.pickedEntity1 = entity;
      this.step = 2;
      this._updatePrompt();
      return { step: 2, entity };
    }
    if (this.step === 2 && this.pickedEntity1) {
      const sidePt = clickPoint || { x: 0, y: 0 };
      const cmd = new OffsetCommand({ entityId: this.pickedEntity1.id, distance: this.params.offsetDistance, sidePoint: sidePt });
      const res = this._execModify(cmd, 'OFFSET_COMMIT', { entityId: this.pickedEntity1.id, distance: this.params.offsetDistance, sidePoint: sidePt });
      this.step = 1;
      this.pickedEntity1 = null;
      if (res.ok) this._updatePrompt();
      return res;
    }
    return null;
  }

  _processTrim(entity, clickPoint) {
    if (!entity) return null;
    const cuttingEdgeIds = this._coplanarEdgeIds(entity, ['LINE', 'CIRCLE', 'ARC', 'ELLIPSE', 'SPLINE', 'LWPOLYLINE', 'POLYLINE']);
    return this._execModify(new TrimEntitiesCommand({ entityId: entity.id, cuttingEdgeIds, clickPoint }), 'TRIM_COMMIT', { entityId: entity.id, clickPoint });
  }

  _processExtend(entity, clickPoint) {
    if (!entity || entity.type !== 'LINE') return null;
    const boundaryEdgeIds = this._coplanarEdgeIds(entity, ['LINE','CIRCLE','ARC','ELLIPSE','SPLINE','LWPOLYLINE','POLYLINE']);
    return this._execModify(new ExtendEntitiesCommand({ entityId: entity.id, boundaryEdgeIds, pickPoint: clickPoint }), 'EXTEND_COMMIT', { entityId: entity.id, pickPoint: clickPoint });
  }

  handleKeyDown(ev) {
    if (ev.defaultPrevented) return;
    if (this.transformController?.activeTool) {
      this.transformController.handleKeyDown(ev);
    }
    for (const d of [this.breakJoinController, this.routingModifyController, this.utilityController]) {
      if (d?.activeTool && d.handleKeyDown(ev)) return;
    }
    const isTyping = /input|textarea|select/i.test(ev.target?.tagName || '');
    if (ev.key === 'Escape') {
      if (this.isToolActive()) {
        this.cancelTool();
        ev.preventDefault?.();
        ev.stopPropagation?.();
      }
    } else if (!isTyping && this.activeTool && (ev.key === '+' || ev.key === '=' || ev.key === '-')) {
      const delta = ev.key === '-' ? -10 : 10;
      if (this.activeTool === CadModifyTool.FILLET) this.setParam('filletRadius', Math.max(0, this.params.filletRadius + delta));
      else if (this.activeTool === CadModifyTool.OFFSET) this.setParam('offsetDistance', Math.max(1, this.params.offsetDistance + delta));
      else if (this.activeTool === CadModifyTool.CHAMFER) {
        this.setParam('chamferDist1', Math.max(0, this.params.chamferDist1 + delta));
        this.setParam('chamferDist2', Math.max(0, this.params.chamferDist2 + delta));
      }
      ev.preventDefault?.();
    } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
      if (!isTyping && this.cadSession?.hasDocument?.()) {
        const res = this.deleteSelection();
        if (res) { ev.preventDefault?.(); ev.stopPropagation?.(); }
      }
    } else if (!isTyping && !(ev.ctrlKey || ev.metaKey || ev.altKey) && this.cadSession?.hasDocument?.() && !this.isToolActive()) {
      if (typeof this.shouldAllowShortcut === 'function' && !this.shouldAllowShortcut(ev)) return;
      const map = { M: 'MOVE', S: 'STRETCH', R: 'ROTATE', B: 'BREAK', J: 'JOIN', T: 'TRIM', E: 'EXTEND', O: 'OFFSET', F: 'FILLET', C: 'CHAMFER', X: 'EXPLODE' };
      const tool = map[ev.key?.toUpperCase()];
      if (tool) { this.activateTool(tool); ev.preventDefault?.(); }
    }
  }

  destroy() {
    for (const d of this._delegates()) d.destroy?.();
    this.cancelTool();
    this.detachEvents();
  }
}
