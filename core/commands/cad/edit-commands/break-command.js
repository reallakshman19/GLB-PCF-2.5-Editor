import {planSplineBreak} from './spline-edit-intervals.js';
import {planConicBreak,applyConicPieces} from './conic-edit-intervals.js';
import { addGenerated } from './generated-entity.js';
/**
 * core/commands/cad/edit-commands/break-command.js
 *
 * Native CAD Break / Split Command.
 * - BreakEntityCommand: Splits or breaks a gap in LINE, ARC, CIRCLE, or LWPOLYLINE.
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 * Native source tokens are retained for reversible Save overlays.
 */

import { CadCommand } from '../cad-command.js';
import { ChangeSet, snapshotEntityState, restoreEntityState, cloneNativeValue } from '../change-set.js';
import { DxfEntity } from '../../../../formats/dxf/model/dxf-entity.js';
import { pointDistance, normalizeAngle, bulgeToArc } from '../../../geometry/cad-intersections.js';

const EPSILON = 1e-4;

function projectPointOnLine(pt, s, e) {
  const dx = e.x - s.x;
  const dy = e.y - s.y;
  const dz = (e.z ?? 0) - (s.z ?? 0);
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return { t: 0, dist: pointDistance(pt, s), point: { x: s.x, y: s.y, z: s.z ?? 0 } };
  const t = Math.max(0, Math.min(1, ((pt.x - s.x) * dx + (pt.y - s.y) * dy) / lenSq));
  const point = { x: s.x + t * dx, y: s.y + t * dy, z: (s.z ?? 0) + t * dz };
  return { t, dist: pointDistance(pt, point), point };
}

function projectPointOnPolyline(pt, vertices, closed, elevation = 0) {
  const segCount = closed ? vertices.length : Math.max(0, vertices.length - 1);
  let best = null;
  for (let i = 0; i < segCount; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    const bulge = Number(a.bulge) || 0;
    if (Math.abs(bulge) > 1e-6) {
      const arc = bulgeToArc(a, b, bulge);
      if (arc) {
        const c = arc.center;
        const r = arc.radius;
        const ang = normalizeAngle((Math.atan2(pt.y - c.y, pt.x - c.x) * 180) / Math.PI);
        const startA = normalizeAngle((Math.atan2(a.y - c.y, a.x - c.x) * 180) / Math.PI);
        const endA = normalizeAngle((Math.atan2(b.y - c.y, b.x - c.x) * 180) / Math.PI);
        const ccw = bulge > 0;
        const sweep = ccw ? (normalizeAngle(endA - startA) || 360) : (normalizeAngle(startA - endA) || 360);
        const off = ccw ? normalizeAngle(ang - startA) : normalizeAngle(startA - ang);
        const t = Math.max(0, Math.min(1, off <= sweep ? off / sweep : (Math.abs(off - sweep) < Math.abs(360 - off) ? 1 : 0)));
        const projAng = ((ccw ? startA + t * sweep : startA - t * sweep) * Math.PI) / 180;
        const proj = { x: c.x + r * Math.cos(projAng), y: c.y + r * Math.sin(projAng), z: a.z ?? elevation };
        const dist = pointDistance(pt, proj);
        if (!best || dist < best.dist) best = { segIdx: i, t, u: i + t, dist, point: proj, bulge };
        continue;
      }
    }
    const p = projectPointOnLine({ ...pt, z: pt.z ?? elevation }, { ...a, z: a.z ?? elevation }, { ...b, z: b.z ?? elevation });
    if (!best || p.dist < best.dist) best = { segIdx: i, t: p.t, u: i + p.t, dist: p.dist, point: p.point, bulge: 0 };
  }
  return best;
}

function splitBulgePair(bulge, t) {
  if (!bulge || Math.abs(bulge) < 1e-9) return [0, 0];
  const theta = 4 * Math.atan(bulge);
  return [Math.tan((t * theta) / 4), Math.tan(((1 - t) * theta) / 4)];
}

function cloneSplitEntity(target, type, geometry) {
  const ent = new DxfEntity({
    type,
    layerId: target.layerId,
    space: target.space,
    layoutId: target.layoutId || null,
    style: cloneNativeValue(target.style || {}),
    geometry,
    state: { modified: true, generated: true },
  });
  ent.ownerHandle = target.ownerHandle;
  ent.layoutId = target.layoutId;
  if (target.source?.rawTags) ent.source.copiedRawTags = target.source.rawTags.slice();
  return ent;
}

export class BreakEntityCommand extends CadCommand {
  /**
   * @param {Object} params
   * @param {string} params.entityId - Entity ID to break/split
   * @param {{x: number, y: number, z?: number}} params.point1 - First break point
   * @param {{x: number, y: number, z?: number}|null} [params.point2=null] - Optional second break point (omit or equal to point1 for Split at Point)
   */
  constructor(params = {}) {
    super({ name: 'BREAK', description: `Break entity ${params.entityId}` });
    this.entityId = params.entityId;
    this.point1 = params.point1 ? { x: params.point1.x, y: params.point1.y, z: params.point1.z ?? 0 } : null;
    this.point2 = params.point2 ? { x: params.point2.x, y: params.point2.y, z: params.point2.z ?? 0 } : null;
    this.beforeSnapshot = null;
    this.createdEntities = [];
  }

  validateOperands(document) {
    if (!this.entityId || !this.point1) throw new Error('BreakEntityCommand requires entityId and point1');
    const target = document.getEntity(this.entityId);
    if (!target || target.state?.deleted) throw new Error(`Target entity '${this.entityId}' not found`);
    const layer = document.getLayer?.(target.layerId || '0');
    if (layer && (layer.locked || layer.frozen)) throw new Error(`Target layer '${target.layerId}' is locked or frozen`);
    const type = String(target.type).toUpperCase();
    if (!['LINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'SPLINE', 'LWPOLYLINE', 'POLYLINE'].includes(type)) {
      throw new Error(`Break is unsupported for entity type '${type}'`);
    }
    this._planBreak(target);
  }

  _planBreak(target) {
    const type = String(target.type).toUpperCase();
    const isGap = Boolean(this.point2 && pointDistance(this.point1, this.point2) > EPSILON);

    if (type === 'LINE') {
      const s = target.geometry.start;
      const e = target.geometry.end;
      const p1 = projectPointOnLine(this.point1, s, e);
      const p2 = isGap ? projectPointOnLine(this.point2, s, e) : p1;
      const tLow = Math.min(p1.t, p2.t);
      const tHigh = Math.max(p1.t, p2.t);
      const ptLow = p1.t <= p2.t ? p1.point : p2.point;
      const ptHigh = p1.t <= p2.t ? p2.point : p1.point;
      if (!isGap && (tLow <= EPSILON || tLow >= 1 - EPSILON)) {
        throw new Error('Split point must lie strictly inside line segment');
      }
      if (isGap && tLow <= EPSILON && tHigh >= 1 - EPSILON) {
        throw new Error('Break gap would erase entire line');
      }
      return { kind: 'LINE', isGap, tLow, tHigh, ptLow, ptHigh };
    }

    if (type === 'SPLINE') return {kind:'SPLINE',pieces:planSplineBreak(target,this.point1,isGap?this.point2:null)};
    if (type === 'ELLIPSE') {
      return {kind:'ELLIPSE',pieces:planConicBreak(target,this.point1,isGap?this.point2:null)};
    }
    if (type === 'ARC') {
      const c = target.geometry.center;
      const r = target.geometry.radius;
      const startA = normalizeAngle(target.geometry.startAngle ?? 0);
      const endA = normalizeAngle(target.geometry.endAngle ?? 360);
      const sweep = normalizeAngle(endA - startA) || 360;
      const a1 = normalizeAngle((Math.atan2(this.point1.y - c.y, this.point1.x - c.x) * 180) / Math.PI);
      const a2 = isGap ? normalizeAngle((Math.atan2(this.point2.y - c.y, this.point2.x - c.x) * 180) / Math.PI) : a1;
      const off1 = normalizeAngle(a1 - startA);
      const off2 = normalizeAngle(a2 - startA);
      if (off1 > sweep + 1e-2 || (isGap && off2 > sweep + 1e-2)) {
        throw new Error('Break point lies outside arc sweep');
      }
      const low = off1 <= off2 ? { off: off1, ang: a1 } : { off: off2, ang: a2 };
      const high = off1 <= off2 ? { off: off2, ang: a2 } : { off: off1, ang: a1 };
      if (!isGap && (low.off <= 1e-2 || low.off >= sweep - 1e-2)) {
        throw new Error('Split point must lie strictly inside arc');
      }
      if (isGap && low.off <= 1e-2 && high.off >= sweep - 1e-2) {
        throw new Error('Break gap would erase entire arc');
      }
      return { kind: 'ARC', isGap, startA, endA, sweep, low, high, c, r };
    }

    if (type === 'CIRCLE') {
      if (!isGap) throw new Error('Breaking a CIRCLE requires two distinct break points');
      const c = target.geometry.center;
      const a1 = normalizeAngle((Math.atan2(this.point1.y - c.y, this.point1.x - c.x) * 180) / Math.PI);
      const a2 = normalizeAngle((Math.atan2(this.point2.y - c.y, this.point2.x - c.x) * 180) / Math.PI);
      if (Math.abs(normalizeAngle(a2 - a1)) < 1e-2) throw new Error('CIRCLE break points must have distinct angles');
      return { kind: 'CIRCLE', a1, a2 };
    }

    const verts = target.geometry?.vertices || [];
    const closed = Boolean(target.geometry?.closed);
    const elev = target.geometry?.elevation ?? verts[0]?.z ?? 0;
    const totalSegs = closed ? verts.length : Math.max(0, verts.length - 1);
    if (totalSegs < 1) throw new Error('Polyline has no segments to break');
    const p1 = projectPointOnPolyline(this.point1, verts, closed, elev);
    const p2 = isGap ? projectPointOnPolyline(this.point2, verts, closed, elev) : p1;
    const low = p1.u <= p2.u ? p1 : p2;
    const high = p1.u <= p2.u ? p2 : p1;
    if (!isGap && !closed && (low.u <= EPSILON || low.u >= totalSegs - EPSILON)) {
      throw new Error('Split point must lie strictly inside open polyline');
    }
    if (isGap && !closed && low.u <= EPSILON && high.u >= totalSegs - EPSILON) {
      throw new Error('Break gap would erase entire polyline');
    }
    return { kind: 'POLYLINE', isGap, verts, closed, elev, totalSegs, low, high };
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    const target = document.getEntity(this.entityId);
    const plan = this._planBreak(target);
    this.beforeSnapshot = snapshotEntityState(target);
    this.createdEntities = [];

    if (plan.kind === 'LINE') {
      const oldEnd = { ...target.geometry.end };
      if (plan.isGap && plan.tLow <= EPSILON) {
        target.geometry.start = { ...plan.ptHigh };
      } else if (plan.isGap && plan.tHigh >= 1 - EPSILON) {
        target.geometry.end = { ...plan.ptLow };
      } else {
        target.geometry.end = { ...plan.ptLow };
        const splitLine = cloneSplitEntity(target, 'LINE', {
          start: { ...plan.ptHigh },
          end: oldEnd,
          extrusion: target.geometry.extrusion ? { ...target.geometry.extrusion } : { x: 0, y: 0, z: 1 },
        });
        addGenerated(document, splitLine);
        this.createdEntities.push(splitLine);
        changeSet.addAdded(splitLine);
      }
      target.markModified();
      changeSet.addModified(target.id, target, this.beforeSnapshot, snapshotEntityState(target));
    } else if (plan.kind === 'ARC') {
      const oldEndA = target.geometry.endAngle;
      if (plan.isGap && plan.low.off <= 1e-2) {
        target.geometry.startAngle = plan.high.ang;
      } else if (plan.isGap && plan.high.off >= plan.sweep - 1e-2) {
        target.geometry.endAngle = plan.low.ang;
      } else {
        target.geometry.endAngle = plan.low.ang;
        const splitArc = cloneSplitEntity(target, 'ARC', {
          center: { ...plan.c },
          radius: plan.r,
          startAngle: plan.high.ang,
          endAngle: oldEndA,
          extrusion: target.geometry.extrusion ? { ...target.geometry.extrusion } : { x: 0, y: 0, z: 1 },
        });
        addGenerated(document, splitArc);
        this.createdEntities.push(splitArc);
        changeSet.addAdded(splitArc);
      }
      target.markModified();
      changeSet.addModified(target.id, target, this.beforeSnapshot, snapshotEntityState(target));
    } else if (plan.kind === 'CIRCLE') {
      target.type = 'ARC';
      target.geometry.startAngle = plan.a2;
      target.geometry.endAngle = plan.a1;
      target.markModified();
      changeSet.addModified(target.id, target, this.beforeSnapshot, snapshotEntityState(target));
    } else if (plan.kind === 'ELLIPSE'||plan.kind==='SPLINE') {
      applyConicPieces(document,target,plan.pieces,changeSet,this.beforeSnapshot,this.createdEntities);
    } else if (plan.kind === 'POLYLINE') {
      this._executePolylineBreak(document, target, plan, changeSet);
    }

    this.executed = true;
    return changeSet;
  }

  _executePolylineBreak(document, target, plan, changeSet) {
    const { verts, closed, elev, low, high, isGap } = plan;
    const copyVert = (v, bulgeOverride = null) => ({
      x: v.x,
      y: v.y,
      ...(v.z !== undefined ? { z: v.z } : {}),
      bulge: bulgeOverride !== null ? bulgeOverride : (v.bulge || 0),
    });

    if (closed) {
      const n = verts.length;
      const openVerts = [];
      if (!isGap) {
        const [b1, b2] = splitBulgePair(verts[low.segIdx].bulge || 0, low.t);
        openVerts.push({ x: low.point.x, y: low.point.y, bulge: low.t > 1 - EPSILON ? (verts[(low.segIdx + 1) % n].bulge || 0) : b2 });
        for (let k = 1; k <= n; k++) {
          const idx = (low.segIdx + k) % n;
          if (k === n && low.t <= EPSILON) break;
          if (k === n) openVerts[openVerts.length - 1] = copyVert(verts[idx], b1);
          else openVerts.push(copyVert(verts[idx]));
        }
        if (low.t > EPSILON && low.t < 1 - EPSILON) openVerts.push({ x: low.point.x, y: low.point.y, bulge: 0 });
      } else {
        // Closed polyline gap: open loop from high -> low
        const [, bHigh2] = splitBulgePair(verts[high.segIdx].bulge || 0, high.t);
        const [bLow1] = splitBulgePair(verts[low.segIdx].bulge || 0, low.t);
        if (high.t < 1 - EPSILON) openVerts.push({ x: high.point.x, y: high.point.y, bulge: bHigh2 });
        let idx = (high.segIdx + 1) % n;
        const stopIdx = low.segIdx;
        while (idx !== (stopIdx + 1) % n) {
          const isLast = idx === stopIdx;
          openVerts.push(copyVert(verts[idx], isLast && low.t > EPSILON ? bLow1 : null));
          idx = (idx + 1) % n;
          if (openVerts.length > n + 2) break;
        }
        if (low.t > EPSILON) openVerts.push({ x: low.point.x, y: low.point.y, bulge: 0 });
      }
      target.geometry.vertices = openVerts;
      target.geometry.closed = false;
      target.markModified();
      changeSet.addModified(target.id, target, this.beforeSnapshot, snapshotEntityState(target));
      return;
    }

    // Open polyline
    const leftVerts = [];
    if (low.u > EPSILON) {
      for (let i = 0; i <= low.segIdx; i++) {
        if (i === low.segIdx && low.t > EPSILON) {
          const [b1] = splitBulgePair(verts[i].bulge || 0, low.t);
          leftVerts.push(copyVert(verts[i], b1));
        } else {
          leftVerts.push(copyVert(verts[i]));
        }
      }
      if (low.t > EPSILON) leftVerts.push({ x: low.point.x, y: low.point.y, bulge: 0 });
    }

    const rightVerts = [];
    if (high.u < plan.totalSegs - EPSILON) {
      if (high.t < 1 - EPSILON) {
        const [, b2] = splitBulgePair(verts[high.segIdx].bulge || 0, high.t);
        rightVerts.push({ x: high.point.x, y: high.point.y, bulge: b2 });
      }
      for (let i = high.segIdx + 1; i < verts.length; i++) rightVerts.push(copyVert(verts[i]));
    }

    if (leftVerts.length >= 2 && rightVerts.length >= 2) {
      target.geometry.vertices = leftVerts;
      target.markModified();
      changeSet.addModified(target.id, target, this.beforeSnapshot, snapshotEntityState(target));
      const splitPoly = cloneSplitEntity(target, 'LWPOLYLINE', {
        vertices: rightVerts,
        closed: false,
        elevation: elev,
        constantWidth: target.geometry.constantWidth ?? 0,
        extrusion: target.geometry.extrusion ? { ...target.geometry.extrusion } : { x: 0, y: 0, z: 1 },
      });
      addGenerated(document, splitPoly);
      this.createdEntities.push(splitPoly);
      changeSet.addAdded(splitPoly);
    } else {
      target.geometry.vertices = leftVerts.length >= 2 ? leftVerts : rightVerts;
      target.markModified();
      changeSet.addModified(target.id, target, this.beforeSnapshot, snapshotEntityState(target));
    }
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);
    const target = document.getEntity(this.entityId);

    if (target && this.beforeSnapshot) {
      const current = snapshotEntityState(target);
      restoreEntityState(target, this.beforeSnapshot, document);
      changeSet.addModified(target.id, target, current, this.beforeSnapshot);
    }

    for (const ent of this.createdEntities) {
      const res = document.removeEntity(ent.id);
      if (res && res.entity) {
        changeSet.addDeleted(res.entity, res.index);
      }
    }

    this.executed = false;
    return changeSet;
  }
}
