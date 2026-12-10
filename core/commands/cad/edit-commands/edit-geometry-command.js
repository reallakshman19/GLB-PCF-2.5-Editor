/**
 * core/commands/cad/edit-commands/edit-geometry-command.js
 *
 * Pure geometry property update command for Inspector-driven edits
 * (`LINE` endpoints, `CIRCLE`/`ARC` center/radius/angles, `LWPOLYLINE` closed/elevation,
 * `INSERT` insertionPoint/rotation/scale, `ELLIPSE`, `SPLINE`, `LEADER`, `HATCH`)
 * with validation and snapshot Undo/Redo.
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 */

import { CadCommand } from '../cad-command.js';
import { ChangeSet, snapshotEntityState, restoreEntityState } from '../change-set.js';

const SUPPORTED_TYPES = new Set([
  'LINE',
  'CIRCLE',
  'ARC',
  'LWPOLYLINE',
  'POLYLINE',
  'INSERT',
  'ELLIPSE',
  'SPLINE',
  'LEADER',
  'HATCH',
]);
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
    for (const ptKey of ['start', 'end', 'center', 'insertionPoint', 'majorAxis']) {
      if (u[ptKey] != null) validatePointPatch(u[ptKey], ptKey);
    }
    if (u.radius != null) {
      const r = Number(u.radius);
      if (!Number.isFinite(r) || r <= 0) throw new Error('Radius must be a positive finite number');
    }
    if (u.majorRadius != null) {
      const mr = Number(u.majorRadius);
      if (!Number.isFinite(mr) || mr <= 1e-6) throw new Error('majorRadius must be a positive finite number');
    }
    if (u.ratio != null) {
      const ratio = Number(u.ratio);
      if (!Number.isFinite(ratio) || ratio <= 0 || ratio > 1 + 1e-9) {
        throw new Error('Ellipse ratio must be in (0, 1]');
      }
    }
    if (u.hatchScale != null || (type === 'HATCH' && typeof u.scale === 'number')) {
      const hs = Number(u.hatchScale ?? u.scale);
      if (!Number.isFinite(hs) || hs <= 0) throw new Error('Hatch scale must be a positive finite number');
    }
    if (u.patternName != null && (typeof u.patternName !== 'string' || !u.patternName.trim())) {
      throw new Error('Hatch patternName must be a non-empty string');
    }
    for (const numKey of ['startAngle', 'endAngle', 'rotation', 'elevation', 'startParam', 'endParam', 'angle']) {
      if (u[numKey] != null && !Number.isFinite(Number(u[numKey]))) {
        throw new Error(`${numKey} must be a finite number`);
      }
    }
    if (u.scale != null && typeof u.scale === 'object') {
      validatePointPatch(u.scale, 'scale');
      for (const axis of ['x', 'y', 'z']) {
        if (u.scale[axis] != null && Math.abs(Number(u.scale[axis])) < 1e-6) {
          throw new Error(`Scale.${axis} must be non-zero`);
        }
      }
    }
    if (Array.isArray(u.vertices)) {
      if (u.vertices.length < 2) throw new Error('Leader vertices must contain at least 2 points');
      u.vertices.forEach((v, idx) => validatePointPatch(v, `vertices[${idx}]`));
    }
    if (Array.isArray(u.controlPoints)) {
      if (u.controlPoints.length < 2) throw new Error('Spline controlPoints must contain at least 2 points');
      u.controlPoints.forEach((p, idx) => validatePointPatch(p, `controlPoints[${idx}]`));
    }
    if (type === 'LINE' && (u.start != null || u.end != null)) {
      const nextStart = u.start ? mergePoint(entity.geometry?.start, u.start) : entity.geometry?.start;
      const nextEnd = u.end ? mergePoint(entity.geometry?.end, u.end) : entity.geometry?.end;
      const len = Math.hypot((nextEnd.x - nextStart.x), (nextEnd.y - nextStart.y), ((nextEnd.z || 0) - (nextStart.z || 0)));
      if (len <= 1e-6) throw new Error('LINE endpoints must not collapse to zero length');
    }
    if (type === 'ELLIPSE' && u.majorAxis != null) {
      const nextMajor = mergePoint(entity.geometry?.majorAxis, u.majorAxis);
      if (Math.hypot(nextMajor.x, nextMajor.y, nextMajor.z || 0) <= 1e-6) {
        throw new Error('ELLIPSE majorAxis must not collapse to zero length');
      }
    }
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    const entity = document.getEntity(this.entityId);
    if (!entity) return changeSet;

    this.beforeSnapshot = snapshotEntityState(entity);
    const g = entity.geometry || (entity.geometry = {});
    const attrs = entity.attributes || (entity.attributes = {});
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
      if (u.scale != null && typeof u.scale === 'object') {
        g.scale = mergePoint(g.scale || { x: 1, y: 1, z: 1 }, u.scale);
      }
    } else if (type === 'ELLIPSE') {
      if (u.center != null) g.center = mergePoint(g.center, u.center);
      if (u.majorAxis != null) g.majorAxis = mergePoint(g.majorAxis, u.majorAxis);
      if (u.majorRadius != null || u.rotation != null) {
        const cur = g.majorAxis || { x: 1, y: 0, z: 0 };
        const curLen = Math.hypot(cur.x ?? 1, cur.y ?? 0) || 1;
        const nextLen = u.majorRadius != null ? Number(u.majorRadius) : curLen;
        const nextRad = u.rotation != null
          ? (Number(u.rotation) * Math.PI) / 180
          : Math.atan2(cur.y ?? 0, cur.x ?? 1);
        g.majorAxis = { x: nextLen * Math.cos(nextRad), y: nextLen * Math.sin(nextRad), z: cur.z ?? 0 };
      }
      if (u.ratio != null) g.ratio = Math.min(1, Math.max(0.01, Number(u.ratio)));
      if (u.startParam != null) g.startParam = Number(u.startParam);
      if (u.endParam != null) g.endParam = Number(u.endParam);
    } else if (type === 'SPLINE') {
      if (u.closed != null) {
        const flags = Number(attrs.flags) || 0;
        attrs.flags = u.closed ? (flags | 1) : (flags & ~1);
      }
      if (Array.isArray(u.controlPoints)) {
        g.controlPoints = u.controlPoints.map((p, idx) => mergePoint(g.controlPoints?.[idx], p));
      }
    } else if (type === 'LEADER') {
      if (Array.isArray(u.vertices)) {
        g.vertices = u.vertices.map((v, idx) => mergePoint(g.vertices?.[idx], v));
      } else if (Array.isArray(g.vertices) && g.vertices.length >= 2) {
        if (u.start != null) g.vertices[0] = mergePoint(g.vertices[0], u.start);
        if (u.end != null) {
          const last = g.vertices.length - 1;
          g.vertices[last] = mergePoint(g.vertices[last], u.end);
        }
      }
    } else if (type === 'HATCH') {
      if (u.patternName != null) attrs.patternName = u.patternName.trim().toUpperCase();
      if (u.isSolid != null) attrs.isSolid = Boolean(u.isSolid);
      if (u.angle != null) attrs.angle = normDeg(u.angle);
      if (u.hatchScale != null || typeof u.scale === 'number') {
        attrs.scale = Math.max(0.01, Number(u.hatchScale ?? u.scale));
      }
      if (u.elevation != null) g.elevation = Number(u.elevation);
    }

    entity.markModified();
    const after = snapshotEntityState(entity);
    changeSet.addModified(entity.id, entity, this.beforeSnapshot, after);
    if(this.updates.blockDefinitionId)changeSet.addResource('BLOCK',document.blockRecords.find(b=>b.id===this.updates.blockDefinitionId)?.name);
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
    if(this.updates.blockDefinitionId)changeSet.addResource('BLOCK',document.blockRecords.find(b=>b.id===this.updates.blockDefinitionId)?.name);
    this.executed = false;
    return changeSet;
  }
}
