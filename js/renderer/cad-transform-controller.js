/**
 * js/renderer/cad-transform-controller.js
 *
 * Interactive CAD Transform Controller.
 * Manages prompt-guided state machines for 2D CAD drafting transforms:
 * - MOVE: Displaces selected entities by (dx, dy).
 * - COPY: Copies selected entities by (dx, dy) allocating new DXF handles.
 * - ROTATE: Rotates selected entities around a base point by specified angle.
 * - SCALE: Scales selected entities from a base point by scale factor.
 * - STRETCH: Stretches boundary-crossing vertices and moves enclosed entities.
 */

import {
  MoveEntitiesCommand,
  RotateEntitiesCommand,
  ScaleEntitiesCommand,
  CopyEntitiesCommand,
  MirrorEntitiesCommand,
  CompositeCadCommand,
} from '../../core/commands/cad/index.js';
import { GripEditCommand } from '../../core/grips/grip-edit-command.js';
import { GripRole } from '../../core/grips/grip-point.js';

export const CadTransformTool = Object.freeze({
  MOVE: 'MOVE',
  COPY: 'COPY',
  ROTATE: 'ROTATE',
  SCALE: 'SCALE',
  STRETCH: 'STRETCH',
  MIRROR: 'MIRROR',
});

function isPointInBox(pt, box) {
  if (!pt || !box) return false;
  if (typeof box.contains === 'function') return Boolean(box.contains(pt));
  return (
    pt.x >= box.minX &&
    pt.x <= box.maxX &&
    pt.y >= box.minY &&
    pt.y <= box.maxY
  );
}

function entityStretchAnchor(entity) {
  const g = entity?.geometry || {};
  return g.center || g.insertionPoint || g.point || g.anchor || g.controlPoints?.[0] || g.points?.[0] || g.corners?.[0] || g.defPoints?.p11 || null;
}

export class CadTransformController {
  /**
   * @param {Object} options
   * @param {HTMLElement} [options.container]
   * @param {import('./scene-renderer.js').SceneRenderer} [options.renderer]
   * @param {import('../ui/cad/cad-document-session.js').CadDocumentSession} [options.cadSession]
   * @param {import('./cad-grip-overlay.js').CadGripOverlay} [options.overlay]
   * @param {import('./cad-grip-controller.js').CadGripController} [options.gripController]
   * @param {import('./cad-snap-controller.js').CadSnapController} [options.snapController]
   * @param {Function} [options.onPromptChange]
   * @param {Function} [options.emit]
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
    autoAttach = false,
    standaloneKeyEvents = true,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.overlay = overlay;
    this.gripController = gripController;
    this.snapController = snapController;
    this._standaloneKeyEvents = standaloneKeyEvents !== false;
    this.onPromptChange = onPromptChange || (() => {});
    this.emit = emit || (() => {});

    this.activeTool = null;
    this.step = 0; // 0 = select, 1 = base point, 2 = target point / displacement
    this.targetEntityIds = [];
    this.basePoint = null;
    this.crossingBox = null;

    this._boundPointerHandler = null;
    if (autoAttach && this.container) {
      this.attachEvents(this.container);
    }
  }

  attachEvents(container) {
    if (!container) return;
    this.container = container;

    this._boundPointerHandler = {
      click: (ev) => this.handlePointerClick(ev),
      move: (ev) => this.handlePointerMove(ev),
      keydown: (ev) => this.handleKeyDown(ev),
    };

    container.addEventListener('click', this._boundPointerHandler.click);
    container.addEventListener('pointermove', this._boundPointerHandler.move);
    if (this._standaloneKeyEvents && typeof window !== 'undefined') {
      window.addEventListener('keydown', this._boundPointerHandler.keydown);
    }
  }

  detachEvents() {
    if (!this.container || !this._boundPointerHandler) return;
    this.container.removeEventListener('click', this._boundPointerHandler.click);
    this.container.removeEventListener('pointermove', this._boundPointerHandler.move);
    window.removeEventListener('keydown', this._boundPointerHandler.keydown);
    this._boundPointerHandler = null;
  }

  activateTool(toolName, options = {}) {
    if (!Object.values(CadTransformTool).includes(toolName)) {
      console.warn(`[CadTransformController] Unknown tool: ${toolName}`);
      return false;
    }

    this.activeTool = toolName;
    this.basePoint = null;
    this.crossingBox = options.crossingBox || null;

    const currentSelected = this.cadSession?.selectionManager?.getIds() || [];
    if (currentSelected.length > 0) {
      this.targetEntityIds = [...currentSelected];
      this.step = 1; // Direct jump to specify base point
    } else {
      this.targetEntityIds = [];
      this.step = 0;
    }

    this._updatePrompt();
    this.emit('debug:trace', {
      scope: 'cad-transform',
      event: 'TOOL_ACTIVATED',
      tool: toolName,
      step: this.step,
      targetCount: this.targetEntityIds.length,
    });
    return true;
  }

  cancelTool() {
    const wasActive = this.activeTool;
    this.activeTool = null;
    this.step = 0;
    this.basePoint = null;
    this.crossingBox = null;
    this.targetEntityIds = [];

    this.overlay?.clearPreviewStretch?.();
    this.renderer?.clearSnapGlyph?.();
    this._updatePrompt();

    if (wasActive) {
      this.emit('debug:trace', { scope: 'cad-transform', event: 'TOOL_CANCELLED', tool: wasActive });
    }
  }

  getStatusPrompt() {
    if (!this.activeTool) return '';
    const name = this.activeTool;

    switch (this.activeTool) {
      case CadTransformTool.MOVE:
        if (this.step === 0) return 'MOVE: Select objects to move, then click base point';
        if (this.step === 1) return 'MOVE: Specify base point';
        return 'MOVE: Specify second point or displacement';

      case CadTransformTool.COPY:
        if (this.step === 0) return 'COPY: Select objects to copy, then click base point';
        if (this.step === 1) return 'COPY: Specify base point';
        return 'COPY: Specify second point (or displacement)';

      case CadTransformTool.ROTATE:
        if (this.step === 0) return 'ROTATE: Select objects to rotate, then click pivot base point';
        if (this.step === 1) return 'ROTATE: Specify pivot base point';
        return 'ROTATE: Specify rotation angle or click reference point';

      case CadTransformTool.SCALE:
        if (this.step === 0) return 'SCALE: Select objects to scale, then click base point';
        if (this.step === 1) return 'SCALE: Specify base point';
        return 'SCALE: Specify factor, XYZ=2,1,1, or target point';

      case CadTransformTool.STRETCH:
        if (this.step === 0) return 'STRETCH: Select objects by crossing window, then click base point';
        if (this.step === 1) return 'STRETCH: Specify base point';
        return 'STRETCH: Specify second point (displacement)';

      case CadTransformTool.MIRROR:
        if (this.step === 0) return 'MIRROR: Select objects to mirror, then click first mirror axis point';
        if (this.step === 1) return 'MIRROR: Specify first point of mirror line';
        return 'MIRROR: Specify second point of mirror line';

      default:
        return `${name}: Select target`;
    }
  }

  _updatePrompt(extraMsg = null) {
    this.onPromptChange(extraMsg || this.getStatusPrompt());
  }

  _pickEntityAt(ev) {
    if (!this.renderer || !this.container) return null;
    const rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    const hit = this.renderer.pick?.(ndcX, ndcY);

    if (hit?.comp && this.cadSession?.hasDocument?.()) {
      const entityId = hit.comp.sourceEntityId || hit.comp.id;
      return this.cadSession.getEntity(entityId) || hit.comp;
    }
    const spatial = this.cadSession?.spatialIndex;
    if (spatial?.searchProjectedPoint && this.renderer?.projectWorldToNdc) {
      const tol = Math.max(24 / Math.max(Math.min(rect.width, rect.height), 1), 0.025);
      const hits = spatial.searchProjectedPoint({ x: ndcX, y: ndcY }, (x, y, z) => this.renderer.projectWorldToNdc(x, y, z), tol, { preferSmallest: true });
      if (hits.length > 0) return this.cadSession.getEntity(hits[0]);
    }
    return null;
  }

  _pickWorldPoint(ev, anchorOrZ = 0) {
    if (!this.renderer || !this.container) return null;
    const rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    const anchor = typeof anchorOrZ === 'object' && anchorOrZ ? anchorOrZ : { x: 0, y: 0, z: Number(anchorOrZ) || 0 };
    if (typeof this.renderer.pickViewPlane === 'function') {
      return this.renderer.pickViewPlane(ndcX, ndcY, anchor);
    }
    return this.renderer.pickPlane ? this.renderer.pickPlane(ndcX, ndcY, anchor.z || 0) : null;
  }

  handlePointerClick(ev) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar')) return;

    const hitEntity = this._pickEntityAt(ev);
    const anchor = this.basePoint || hitEntity?.geometry?.start || entityStretchAnchor(hitEntity) || 0;
    const clickPoint = this._pickWorldPoint(ev, anchor) || (this.basePoint ? { ...this.basePoint } : { x: 0, y: 0, z: 0 });

    this.processAction(hitEntity, clickPoint, { shiftKey: Boolean(ev?.shiftKey) });
  }

  processAction(hitEntity, clickPoint, options = {}) {
    const shiftKey = Boolean(options?.shiftKey);
    const shouldResolve = this.snapController?.shouldResolvePoint?.(shiftKey) ?? this.snapController?.isSnapEnabled?.();

    // Step 0: Object selection phase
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

    // Step 1: Base point phase
    if (this.step === 1) {
      let basePt = clickPoint;
      if (shouldResolve) {
        const snap = this.snapController.resolveSnap(clickPoint, null, { shiftKey });
        if (snap?.point) basePt = snap.point;
      }
      this.basePoint = { ...basePt };
      this.step = 2;
      this._updatePrompt();
      return null;
    }

    // Step 2: Target / Displacement phase
    if (this.step === 2 && this.basePoint) {
      let targetPt = clickPoint;
      if (shouldResolve) {
        const snap = this.snapController.resolveSnap(clickPoint, this.basePoint, { shiftKey });
        if (snap?.point) targetPt = snap.point;
      }

      this.overlay?.clearPreviewStretch?.();
      this.renderer?.clearSnapGlyph?.();

      return this._executeActiveTool(targetPt);
    }

    return null;
  }

  handlePointerMove(ev) {
    if (!this.activeTool || this.step !== 2 || !this.basePoint) return;

    let targetPt = this._pickWorldPoint(ev, this.basePoint) || { ...this.basePoint };
    const shiftKey = Boolean(ev?.shiftKey);
    const shouldResolve = this.snapController?.shouldResolvePoint?.(shiftKey) ?? this.snapController?.isSnapEnabled?.();
    if (shouldResolve) {
      const snap = this.snapController.resolveSnap(targetPt, this.basePoint, { shiftKey });
      if (snap?.point) targetPt = snap.point;
    }

    const dx = targetPt.x - this.basePoint.x;
    const dy = targetPt.y - this.basePoint.y;
    const dz = (targetPt.z || 0) - (this.basePoint.z || 0);

    this.overlay?.setPreviewStretch?.(this.basePoint, targetPt);

    if (this.activeTool === CadTransformTool.ROTATE) {
      const angleRad = Math.atan2(dy, dx);
      let angleDeg = (angleRad * 180) / Math.PI;
      if (angleDeg < 0) angleDeg += 360;
      this._updatePrompt(`ROTATE: Angle = ${angleDeg.toFixed(1)}° (click to commit)`);
    } else if (this.activeTool === CadTransformTool.SCALE) {
      const dist = Math.hypot(dx, dy);
      const factor = dist > 1 ? dist / 100 : 1;
      this._updatePrompt(`SCALE: Factor ~ ${factor.toFixed(2)}x (click to commit)`);
    } else {
      const dist = Math.hypot(dx, dy, dz);
      const zNote = Math.abs(dz) > 1e-4 ? `, ΔZ=${dz.toFixed(2)}` : '';
      this._updatePrompt(`${this.activeTool}: ΔX=${dx.toFixed(2)}, ΔY=${dy.toFixed(2)}${zNote} [Len=${dist.toFixed(2)}]`);
    }
  }

  _executeActiveTool(targetPt) {
    const dx = targetPt.x - this.basePoint.x;
    const dy = targetPt.y - this.basePoint.y;
    const dz = (targetPt.z || 0) - (this.basePoint.z || 0);

    const ids = this.targetEntityIds.length
      ? this.targetEntityIds
      : (this.cadSession.selectionManager?.getIds() || []);

    if (!ids.length) {
      this.cancelTool();
      return null;
    }

    let result = null;

    switch (this.activeTool) {
      case CadTransformTool.MOVE:
        result = this._executeMove(ids, dx, dy, dz);
        break;

      case CadTransformTool.COPY:
        result = this._executeCopy(ids, dx, dy, dz);
        break;

      case CadTransformTool.ROTATE: {
        let angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (angleDeg < 0) angleDeg += 360;
        result = this._executeRotate(ids, this.basePoint, angleDeg);
        break;
      }

      case CadTransformTool.SCALE: {
        const dist = Math.hypot(dx, dy);
        const factor = dist > 1 ? dist / 100 : 1;
        result = this._executeScale(ids, this.basePoint, factor);
        break;
      }

      case CadTransformTool.STRETCH:
        result = this._executeStretch(ids, dx, dy, dz);
        break;

      case CadTransformTool.MIRROR:
        result = this._executeMirror(ids, this.basePoint, targetPt);
        break;
    }

    this.cancelTool();
    return result;
  }

  executeScalarParam(val) {
    if (!this.activeTool || this.step !== 2 || !this.basePoint || !Number.isFinite(Number(val))) return null;
    const ids = this.targetEntityIds.length ? this.targetEntityIds : (this.cadSession.selectionManager?.getIds() || []);
    if (!ids.length) { this.cancelTool(); return null; }
    let res = null;
    if (this.activeTool === CadTransformTool.ROTATE) res = this._executeRotate(ids, this.basePoint, Number(val));
    else if (this.activeTool === CadTransformTool.SCALE) res = this._executeScale(ids,this.basePoint,typeof val==='object'?val:Number(val));
    if (res) this.cancelTool();
    return res;
  }

  _executeMove(ids, dx, dy, dz = 0) {
    if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4 && Math.abs(dz) < 1e-4) return null;
    const cmd = new MoveEntitiesCommand(ids, dx, dy, dz);
    const res = this.cadSession.executeCommand(cmd);
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });

    const moved = ids.map((id) => this.cadSession.getEntity(id)).filter(Boolean);
    this.gripController?.setSelectedEntities(moved, this.cadSession.document);
    this.emit('debug:trace', { scope: 'cad-transform', event: 'MOVE_COMMIT', count: ids.length, dx, dy });
    return res;
  }

  _executeCopy(ids, dx, dy, dz = 0) {
    const cmd = new CopyEntitiesCommand(ids, dx, dy, dz);
    const res = this.cadSession.executeCommand(cmd);
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });

    // Select the newly copied entities
    const newEntities = cmd.createdEntities || [];
    if (newEntities.length) {
      this.cadSession.selectionManager?.select(newEntities.map((e) => e.id));
      this.gripController?.setSelectedEntities(newEntities, this.cadSession.document);
    }
    this.emit('debug:trace', { scope: 'cad-transform', event: 'COPY_COMMIT', count: newEntities.length, dx, dy });
    return res;
  }

  _executeRotate(ids, basePoint, angleDeg) {
    if (Math.abs(angleDeg) < 1e-4) return null;
    const cmd = new RotateEntitiesCommand(ids, basePoint, angleDeg);
    const res = this.cadSession.executeCommand(cmd);
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });

    const rotated = ids.map((id) => this.cadSession.getEntity(id)).filter(Boolean);
    this.gripController?.setSelectedEntities(rotated, this.cadSession.document);
    this.emit('debug:trace', { scope: 'cad-transform', event: 'ROTATE_COMMIT', count: ids.length, angleDeg });
    return res;
  }

  _executeScale(ids, basePoint, scaleFactor) {
    const factors=typeof scaleFactor==='number'?[scaleFactor,scaleFactor,scaleFactor]:[scaleFactor.x,scaleFactor.y,scaleFactor.z??1];
    if(factors.some(x=>!Number.isFinite(x)||x<=0)||factors.every(x=>Math.abs(x-1)<1e-4))return null;
    const cmd = new ScaleEntitiesCommand(ids, basePoint, scaleFactor);
    const res = this.cadSession.executeCommand(cmd);
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });

    const scaled = ids.map((id) => this.cadSession.getEntity(id)).filter(Boolean);
    this.gripController?.setSelectedEntities(scaled, this.cadSession.document);
    this.emit('debug:trace', { scope: 'cad-transform', event: 'SCALE_COMMIT', count: ids.length, scaleFactor });
    return res;
  }

  _executeMirror(ids, point1, point2) {
    if (Math.hypot((point2?.x || 0) - (point1?.x || 0), (point2?.y || 0) - (point1?.y || 0)) < 1e-4) return null;
    const cmd = new MirrorEntitiesCommand(ids, point1, point2);
    const res = this.cadSession.executeCommand(cmd);
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });

    const created = cmd.createdEntities || [];
    if (created.length) {
      this.cadSession.selectionManager?.select(created.map((e) => e.id));
      this.gripController?.setSelectedEntities(created, this.cadSession.document);
    }
    this.emit('debug:trace', { scope: 'cad-transform', event: 'MIRROR_COMMIT', count: created.length });
    return res;
  }

  _executeStretch(ids, dx, dy, dz = 0) {
    if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4 && Math.abs(dz) < 1e-4) return null;
    const doc = this.cadSession.document;
    const box = this.crossingBox;

    const commands = [];
    const fullyEnclosedIds = [];

    for (const id of ids) {
      const entity = doc.getEntity(id);
      if (!entity || !entity.geometry) continue;

      const g = entity.geometry;

      if (entity.type === 'LINE') {
        const startIn = box ? isPointInBox(g.start, box) : true;
        const endIn = box ? isPointInBox(g.end, box) : true;

        if (startIn && endIn) {
          fullyEnclosedIds.push(entity.id);
        } else if (startIn) {
          commands.push(
            new GripEditCommand({
              entityId: entity.id,
              grip: { id: `grip:${entity.id}:start`, entityId: entity.id, role: GripRole.START, point: g.start },
              newPosition: { x: g.start.x + dx, y: g.start.y + dy, z: (g.start.z || 0) + dz },
              basePosition: g.start,
            })
          );
        } else if (endIn) {
          commands.push(
            new GripEditCommand({
              entityId: entity.id,
              grip: { id: `grip:${entity.id}:end`, entityId: entity.id, role: GripRole.END, point: g.end },
              newPosition: { x: g.end.x + dx, y: g.end.y + dy, z: (g.end.z || 0) + dz },
              basePosition: g.end,
            })
          );
        }
      } else if (entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') {
        const vList = g.vertices || [];
        const is3dPoly = Boolean(entity.attributes?.flags & 8);
        const inIndices = [];
        vList.forEach((v, idx) => {
          const vPt = { x: v.x, y: v.y, z: v.z ?? g.elevation ?? 0 };
          if (!box || isPointInBox(vPt, box)) inIndices.push(idx);
        });

        if (inIndices.length === vList.length && vList.length > 0) {
          fullyEnclosedIds.push(entity.id);
        } else {
          for (const idx of inIndices) {
            const v = vList[idx];
            const zBase = v.z ?? g.elevation ?? 0;
            const vPt = { x: v.x, y: v.y, z: zBase };
            commands.push(
              new GripEditCommand({
                entityId: entity.id,
                grip: { id: `grip:${entity.id}:v:${idx}`, entityId: entity.id, role: GripRole.VERTEX, vertexIndex: idx, point: vPt },
                newPosition: { x: v.x + dx, y: v.y + dy, z: is3dPoly ? (zBase + dz) : zBase },
                basePosition: vPt,
              })
            );
          }
        }
      } else {
        const anchorPt = entityStretchAnchor(entity);
        if (!box || (anchorPt && isPointInBox(anchorPt, box))) {
          fullyEnclosedIds.push(entity.id);
        }
      }
    }

    if (fullyEnclosedIds.length > 0) {
      commands.push(new MoveEntitiesCommand(fullyEnclosedIds, dx, dy, dz));
    }

    if (!commands.length) return null;

    const compositeCmd = new CompositeCadCommand(commands, 'STRETCH');
    const res = this.cadSession.executeCommand(compositeCmd);
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });

    const affected = ids.map((id) => this.cadSession.getEntity(id)).filter(Boolean);
    this.gripController?.setSelectedEntities(affected, this.cadSession.document);
    this.emit('debug:trace', { scope: 'cad-transform', event: 'STRETCH_COMMIT', commandsCount: commands.length, dx, dy });
    return res;
  }

  handleKeyDown(ev) {
    if (ev.key === 'Escape') {
      if (this.activeTool) {
        this.cancelTool();
        ev.preventDefault();
        ev.stopPropagation();
      }
      return;
    }
    if (ev.key === 'Enter' && this.activeTool && this.step === 0) {
      const isTyping = /input|textarea|select/i.test(ev.target?.tagName || '');
      if (isTyping) return;
      const selIds = this.targetEntityIds.length
        ? this.targetEntityIds
        : (this.cadSession?.selectionManager?.getIds() || []);
      if (selIds.length > 0) {
        this.targetEntityIds = [...selIds];
        this.step = 1;
        this._updatePrompt();
        ev.preventDefault();
        ev.stopPropagation();
      }
    }
  }

  destroy() {
    this.cancelTool();
    this.detachEvents();
  }
}
