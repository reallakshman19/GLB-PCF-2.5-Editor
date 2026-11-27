/**
 * core/commands/cad/edit-commands/edit-geometry-command.js
 *
 * Pure geometry property update command for Inspector-driven edits
 * (`LINE` endpoints, `CIRCLE`/`ARC` center/radius/angles, `LWPOLYLINE` closed/elevation,
 * `INSERT` insertionPoint/rotation/scale) with validation and snapshot Undo/Redo.
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 */

import { CadCommand } from '../cad-command.js';
import { ChangeSet, snapshotEntityState, restoreEntityState } from '../change-set.js';

const SUPPORTED_TYPES = new Set(['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'POLYLINE', 'INSERT']);
const normDeg = (deg) => ((Number(deg) % 360) + 360) % 360;

function mergePoint(base, patch) {
  const prev = base || { x: 0, y: 0, z: 0 };
  return {
    x: patch.x != null ? Number(patch.x) : (prev.x ?? 0),
    y: patch.y != null ? Number(patch.y) : (prev.y ?? 0),
    z: patch.z != null ? Number(patch.z) : (prev.z ?? 0),
  };
}

function validatePointPatch(patch, label) {
  if (!patch || typeof patch !== 'object') throw new Error(`Invalid ${label} point update`);
  for (const axis of ['x', 'y', 'z']) {
    if (patch[axis] != null && !Number.isFinite(Number(patch[axis]))) {
      throw new Error(`Invalid non-finite ${label}.${axis}`);
    }
  }
}

export class EditGeometryCommand extends CadCommand {
  /**
   * @param {string} entityId
   * @param {Object} updates
   */
  constructor(entityId, updates = {}) {
    super({ name: 'EDIT_GEOMETRY', description: `Edit geometry for ${entityId}` });
    this.entityId = entityId;
    this.updates = updates && typeof updates === 'object' ? { ...updates } : {};
    this.beforeSnapshot = null;
  }

  validateOperands(_document, entities) {
    if (entities.length !== 1) throw new Error('EditGeometryCommand requires exactly 1 entity');
    const entity = entities[0];
    const type = String(entity.type || '').toUpperCase();
    if (!SUPPORTED_TYPES.has(type)) {
      throw new Error(`EditGeometryCommand unsupported for entity type '${type}'`);
    }
    const u = this.updates;
    for (const ptKey of ['start', 'end', 'center', 'insertionPoint']) {
      if (u[ptKey] != null) validatePointPatch(u[ptKey], ptKey);
    }
    if (u.radius != null) {
      const r = Number(u.radius);
      if (!Number.isFinite(r) || r <= 0) throw new Error('Radius must be a positive finite number');
    }
    for (const numKey of ['startAngle', 'endAngle', 'rotation', 'elevation']) {
      if (u[numKey] != null && !Number.isFinite(Number(u[numKey]))) {
        throw new Error(`${numKey} must be a finite number`);
      }
    }
    if (u.scale != null) {
      validatePointPatch(u.scale, 'scale');
      for (const axis of ['x', 'y', 'z']) {
        if (u.scale[axis] != null && Math.abs(Number(u.scale[axis])) < 1e-6) {
          throw new Error(`Scale.${axis} must be non-zero`);
        }
      }
    }
    if (type === 'LINE' && (u.start != null || u.end != null)) {
      const nextStart = u.start ? mergePoint(entity.geometry?.start, u.start) : entity.geometry?.start;
      const nextEnd = u.end ? mergePoint(entity.geometry?.end, u.end) : entity.geometry?.end;
      const len = Math.hypot((nextEnd.x - nextStart.x), (nextEnd.y - nextStart.y), ((nextEnd.z || 0) - (nextStart.z || 0)));
      if (len <= 1e-6) throw new Error('LINE endpoints must not collapse to zero length');
    }
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    const entity = document.getEntity(this.entityId);
    if (!entity) return changeSet;

    this.beforeSnapshot = snapshotEntityState(entity);
    const g = entity.geometry || (entity.geometry = {});
    const type = String(entity.type || '').toUpperCase();
    const u = this.updates;

    if (type === 'LINE') {
      if (u.start != null) g.start = mergePoint(g.start, u.start);
      if (u.end != null) g.end = mergePoint(g.end, u.end);
    } else if (type === 'CIRCLE' || type === 'ARC') {
      if (u.center != null) g.center = mergePoint(g.center, u.center);
      if (u.radius != null) g.radius = Number(u.radius);
      if (type === 'ARC') {
        if (u.startAngle != null) g.startAngle = normDeg(u.startAngle);
        if (u.endAngle != null) g.endAngle = normDeg(u.endAngle);
      }
    } else if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
      if (u.closed != null) g.closed = Boolean(u.closed);
      if (u.elevation != null) g.elevation = Number(u.elevation);
    } else if (type === 'INSERT') {
      if (u.insertionPoint != null) g.insertionPoint = mergePoint(g.insertionPoint, u.insertionPoint);
      if (u.rotation != null) g.rotation = normDeg(u.rotation);
      if (u.scale != null) g.scale = mergePoint(g.scale || { x: 1, y: 1, z: 1 }, u.scale);
    }

    entity.markModified();
    const after = snapshotEntityState(entity);
    changeSet.addModified(entity.id, entity, this.beforeSnapshot, after);
    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);
    const entity = document.getEntity(this.entityId);
    if (!entity || !this.beforeSnapshot) return changeSet;

    const current = snapshotEntityState(entity);
    restoreEntityState(entity, this.beforeSnapshot, document);
    changeSet.addModified(entity.id, entity, current, this.beforeSnapshot);
    this.executed = false;
    return changeSet;
  }
}
