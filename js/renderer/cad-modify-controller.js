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
  MoveEntitiesCommand,
  DeleteEntitiesCommand,
} from '../../core/commands/cad/index.js';

export const CadModifyTool = Object.freeze({
  FILLET: 'FILLET',
  CHAMFER: 'CHAMFER',
  OFFSET: 'OFFSET',
  TRIM: 'TRIM',
  EXTEND: 'EXTEND',
  MOVE: 'MOVE',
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
    emit = null,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.overlay = overlay;
    this.gripController = gripController;
    this.snapController = snapController;
    this.onPromptChange = onPromptChange || (() => {});
    this.emit = emit || (() => {});

    this.activeTool = null;
    this.step = 0;
    this.pickedEntity1 = null;
    this.pickedEntity2 = null;
    this.targetEntityIds = [];
    this.basePoint = null;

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
    window.addEventListener('keydown', onKeyDown);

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
    if (!Object.values(CadModifyTool).includes(upper)) {
      this.cancelTool();
      return;
    }

    this.activeTool = upper;
    this.pickedEntity1 = null;
    this.pickedEntity2 = null;
    this.basePoint = null;

    if (upper === CadModifyTool.MOVE) {
      const selIds = this.cadSession?.selectionManager?.getIds() || [];
      if (selIds.length > 0) {
        this.targetEntityIds = [...selIds];
        this.step = 1;
      } else {
        this.targetEntityIds = [];
        this.step = 0;
      }
    } else {
      this.step = 1;
    }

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
  }

  cancelTool() {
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

  isToolActive() {
    return Boolean(this.activeTool);
  }

  getStatusPrompt() {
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
      default:
        return '';
    }
  }

  _updatePrompt() {
    this.onPromptChange(this.getStatusPrompt());
  }

  _pickEntityAt(ev) {
    if (!this.renderer || !this.container) return null;
    const rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    const hit = this.renderer.pick(ndcX, ndcY);

    if (hit?.comp && this.cadSession?.hasDocument?.()) {
      const entityId = hit.comp.sourceEntityId || hit.comp.id;
      return this.cadSession.getEntity(entityId) || hit.comp;
    }
    return null;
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
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    if (ev.target?.closest?.('.hud-overlay') || ev.target?.closest?.('.masterdb-popup-portal')) return;

    const hitEntity = this._pickEntityAt(ev);
    const clickPoint = this._pickWorldPoint(ev, hitEntity?.geometry?.start?.z || 0) || { x: 0, y: 0, z: 0 };

    this.processAction(hitEntity, clickPoint);
    ev.stopPropagation();
  }

  processAction(hitEntity, clickPoint) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return null;

    switch (this.activeTool) {
      case CadModifyTool.FILLET:
        return this._processFillet(hitEntity);
      case CadModifyTool.CHAMFER:
        return this._processChamfer(hitEntity);
      case CadModifyTool.OFFSET:
        return this._processOffset(hitEntity, clickPoint);
      case CadModifyTool.TRIM:
        return this._processTrim(hitEntity, clickPoint);
      case CadModifyTool.EXTEND:
        return this._processExtend(hitEntity, clickPoint);
      case CadModifyTool.MOVE:
        return this._processMove(hitEntity, clickPoint);
      default:
        return null;
    }
  }

  handlePointerMove(ev) {
    if (this.activeTool !== CadModifyTool.MOVE || this.step !== 2 || !this.basePoint) return;
    const rawPt = this._pickWorldPoint(ev, this.basePoint.z || 0);
    if (!rawPt) return;

    let targetPt = rawPt;
    if (this.snapController?.isSnapEnabled?.()) {
      const snap = this.snapController.resolveSnap(rawPt, this.basePoint);
      if (snap?.point) {
        targetPt = snap.point;
        this.renderer?.setSnapGlyph?.(snap);
      } else {
        this.renderer?.clearSnapGlyph?.();
      }
    }
    this.overlay?.setPreviewStretch?.(this.basePoint, targetPt);
  }

  _processMove(hitEntity, clickPoint) {
    if (this.step === 0) {
      if (hitEntity) {
        if (!this.targetEntityIds.includes(hitEntity.id)) {
          this.targetEntityIds.push(hitEntity.id);
        }
        this.cadSession.selectionManager?.select(this.targetEntityIds);
        const entities = this.targetEntityIds.map((id) => this.cadSession.getEntity(id)).filter(Boolean);
        this.gripController?.setSelectedEntities(entities, this.cadSession.document);
      }
      if (this.targetEntityIds.length > 0) {
        this.step = 1;
        this._updatePrompt();
      }
      return null;
    }

    if (this.step === 1) {
      let basePt = clickPoint;
      if (this.snapController?.isSnapEnabled?.()) {
        const snap = this.snapController.resolveSnap(clickPoint);
        if (snap?.point) basePt = snap.point;
      }
      this.basePoint = { ...basePt };
      this.step = 2;
      this._updatePrompt();
      return null;
    }

    if (this.step === 2 && this.basePoint) {
      let targetPt = clickPoint;
      if (this.snapController?.isSnapEnabled?.()) {
        const snap = this.snapController.resolveSnap(clickPoint, this.basePoint);
        if (snap?.point) targetPt = snap.point;
      }
      const dx = targetPt.x - this.basePoint.x;
      const dy = targetPt.y - this.basePoint.y;
      const dz = (targetPt.z || 0) - (this.basePoint.z || 0);

      this.overlay?.clearPreviewStretch?.();
      this.renderer?.clearSnapGlyph?.();

      const idsToMove = this.targetEntityIds.length
        ? this.targetEntityIds
        : (this.cadSession.selectionManager?.getIds() || []);

      if (idsToMove.length && (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4 || Math.abs(dz) > 1e-4)) {
        const cmd = new MoveEntitiesCommand(idsToMove, dx, dy, dz);
        const res = this.cadSession.executeCommand(cmd);
        this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
        const moved = idsToMove.map((id) => this.cadSession.getEntity(id)).filter(Boolean);
        this.gripController?.setSelectedEntities(moved, this.cadSession.document);
        this.emit('debug:trace', {
          scope: 'cad-modify',
          event: 'MOVE_COMMIT',
          ok: true,
          timestamp: Date.now(),
          details: { count: idsToMove.length, dx, dy, dz },
        });
        this.cancelTool();
        return res;
      }
      this.cancelTool();
      return null;
    }
    return null;
  }

  deleteSelection() {
    if (!this.cadSession?.hasDocument?.()) return null;
    const ids = this.cadSession.selectionManager?.getIds() || [];
    if (!ids.length) return null;

    const cmd = new DeleteEntitiesCommand(ids);
    const res = this.cadSession.executeCommand(cmd);
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    this.cadSession.selectionManager?.clear();
    this.gripController?.clearSelection();
    this.emit('debug:trace', {
      scope: 'cad-modify',
      event: 'DELETE_SELECTION_COMMIT',
      ok: true,
      timestamp: Date.now(),
      details: { count: ids.length, ids },
    });
    return res;
  }

  handleEntityClick(entity, pickPoint = null) {
    return this.processAction(entity, pickPoint);
  }

  handleCanvasClick(worldPoint) {
    return this.processAction(null, worldPoint);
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
      if (entity.id === this.pickedEntity1.id) return null; // Must be distinct lines
      this.pickedEntity2 = entity;

      const cmd = new FilletCommand({
        entity1Id: this.pickedEntity1.id,
        entity2Id: this.pickedEntity2.id,
        radius: this.params.filletRadius,
      });

      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });

      this.emit('debug:trace', {
        scope: 'cad-modify',
        event: 'FILLET_COMMIT',
        ok: true,
        timestamp: Date.now(),
        details: { entity1Id: this.pickedEntity1.id, entity2Id: this.pickedEntity2.id, radius: this.params.filletRadius },
      });

      // Reset to step 1 for repeated fillet operations
      this.step = 1;
      this.pickedEntity1 = null;
      this.pickedEntity2 = null;
      this._updatePrompt();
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
      this.pickedEntity2 = entity;

      const cmd = new ChamferCommand({
        entity1Id: this.pickedEntity1.id,
        entity2Id: this.pickedEntity2.id,
        dist1: this.params.chamferDist1,
        dist2: this.params.chamferDist2,
      });

      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });

      this.emit('debug:trace', {
        scope: 'cad-modify',
        event: 'CHAMFER_COMMIT',
        ok: true,
        timestamp: Date.now(),
        details: { entity1Id: this.pickedEntity1.id, entity2Id: this.pickedEntity2.id, dist1: this.params.chamferDist1, dist2: this.params.chamferDist2 },
      });

      this.step = 1;
      this.pickedEntity1 = null;
      this.pickedEntity2 = null;
      this._updatePrompt();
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
      return { step: 2, entity: entity };
    }

    if (this.step === 2 && this.pickedEntity1) {
      const sidePt = clickPoint || { x: 0, y: 0 };
      const cmd = new OffsetCommand({
        entityId: this.pickedEntity1.id,
        distance: this.params.offsetDistance,
        sidePoint: sidePt,
      });

      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });

      this.emit('debug:trace', { scope: 'cad-modify', event: 'OFFSET_COMMIT', ok: true, timestamp: Date.now(), details: { entityId: this.pickedEntity1.id, distance: this.params.offsetDistance, sidePoint: sidePt } });
      this.step = 1;
      this.pickedEntity1 = null;
      this._updatePrompt();
      return res;
    }
    return null;
  }

  _processTrim(entity, clickPoint) {
    if (!entity) return null;
    const doc = this.cadSession.document;
    if (!doc || !Array.isArray(doc.entities)) return null;

    const cuttingEdgeIds = doc.entities.filter((e) => e && e.id !== entity.id && !e.state?.deleted).map((e) => e.id);
    const cmd = new TrimEntitiesCommand({ entityId: entity.id, cuttingEdgeIds, clickPoint });
    const res = this.cadSession.executeCommand(cmd);
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    this.emit('debug:trace', { scope: 'cad-modify', event: 'TRIM_COMMIT', ok: true, timestamp: Date.now(), details: { entityId: entity.id, clickPoint } });
    return res;
  }

  _processExtend(entity, clickPoint) {
    if (!entity || entity.type !== 'LINE') return null;
    const doc = this.cadSession.document;
    if (!doc || !Array.isArray(doc.entities)) return null;

    const boundaryEdgeIds = doc.entities.filter((e) => e && e.id !== entity.id && !e.state?.deleted).map((e) => e.id);
    const cmd = new ExtendEntitiesCommand({ entityId: entity.id, boundaryEdgeIds, pickPoint: clickPoint });
    const res = this.cadSession.executeCommand(cmd);
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    this.emit('debug:trace', { scope: 'cad-modify', event: 'EXTEND_COMMIT', ok: true, timestamp: Date.now(), details: { entityId: entity.id, pickPoint: clickPoint } });
    return res;
  }

  handleKeyDown(ev) {
    if (ev.key === 'Escape') {
      if (this.activeTool) {
        this.cancelTool();
        ev.preventDefault();
        ev.stopPropagation();
      }
    } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
      const isTyping = /input|textarea|select/i.test(ev.target?.tagName || '');
      if (!isTyping && this.cadSession?.hasDocument?.()) {
        const res = this.deleteSelection();
        if (res) {
          ev.preventDefault();
          ev.stopPropagation();
        }
      }
    }
  }

  destroy() {
    this.cancelTool();
    this.detachEvents();
  }
}
