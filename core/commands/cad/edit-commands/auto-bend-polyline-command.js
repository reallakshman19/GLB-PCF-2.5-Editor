/**
 * core/commands/cad/edit-commands/auto-bend-polyline-command.js
 *
 * Native 2D CAD Polyline Corner Auto-Bend Command.
 * Converts an interior sharp vertex of a planar LWPOLYLINE into a smooth
 * tangential circular bend arc using DXF vertex bulge: bulge = +-tan((pi - theta) / 4).
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 */

import { CadCommand } from '../cad-command.js';
import { ChangeSet, snapshotEntityState, restoreEntityState } from '../change-set.js';
import { pointDistance } from '../../../geometry/cad-intersections.js';

const EPSILON = 1e-6;

export class AutoBendPolylineCommand extends CadCommand {
  /**
   * @param {Object} params
   * @param {string} params.entityId - ID of LWPOLYLINE entity
   * @param {number} params.vertexIndex - Interior vertex index to round into a bend
   * @param {number} params.radius - Bend radius (> 0)
   */
  constructor(params = {}) {
    super({ name: 'AUTO_BEND_POLYLINE', description: `Auto-Bend vertex ${params.vertexIndex} on ${params.entityId} (R=${params.radius})` });
    this.entityId = params.entityId;
    this.vertexIndex = Number(params.vertexIndex);
    this.radius = Number(params.radius ?? 0);
    this.beforeSnapshot = null;
  }

  validateOperands(document) {
    const ent = document.getEntity(this.entityId);
    if (!ent || ent.state?.deleted) throw new Error(`Polyline entity '${this.entityId}' not found`);
    if (ent.type !== 'LWPOLYLINE') throw new Error('AutoBendPolylineCommand requires LWPOLYLINE entity');
    if (!(this.radius > 0)) throw new Error('Bend radius must be positive');
    this._planBend(ent);
  }

  _planBend(ent) {
    const verts = ent.geometry?.vertices || [];
    const n = verts.length;
    const closed = Boolean(ent.geometry?.closed);
    if (!Number.isInteger(this.vertexIndex) || this.vertexIndex < 0 || this.vertexIndex >= n) {
      throw new Error('Invalid polyline vertex index');
    }
    if (!closed && (this.vertexIndex === 0 || this.vertexIndex === n - 1)) {
      throw new Error('Cannot bend start or end endpoint of open polyline');
    }
    if (n < 3) throw new Error('Polyline requires at least 3 vertices for corner bend');

    const prevIdx = (this.vertexIndex - 1 + n) % n;
    const nextIdx = (this.vertexIndex + 1) % n;
    const pPrev = verts[prevIdx];
    const pCurr = verts[this.vertexIndex];
    const pNext = verts[nextIdx];

    if (Math.abs(pPrev.bulge || 0) > EPSILON || Math.abs(pCurr.bulge || 0) > EPSILON) {
      throw new Error('Adjacent segments must be straight to insert corner bend');
    }

    const len1 = pointDistance(pPrev, pCurr);
    const len2 = pointDistance(pCurr, pNext);
    if (len1 < EPSILON || len2 < EPSILON) throw new Error('Adjacent polyline segment has zero length');

    const u1 = { x: (pPrev.x - pCurr.x) / len1, y: (pPrev.y - pCurr.y) / len1 };
    const u2 = { x: (pNext.x - pCurr.x) / len2, y: (pNext.y - pCurr.y) / len2 };

    const dot = Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y));
    const angle = Math.acos(dot);
    if (angle < 1e-4 || Math.abs(angle - Math.PI) < 1e-4) {
      throw new Error('Corner segments are collinear; no bend needed');
    }

    const d = this.radius / Math.tan(angle / 2);
    if (d > len1 - 1e-4 || d > len2 - 1e-4) {
      throw new Error(`Bend radius ${this.radius} exceeds available segment length`);
    }

    const clean = (v) => Math.round(v * 1e10) / 1e10;
    const t1 = { x: clean(pCurr.x + u1.x * d), y: clean(pCurr.y + u1.y * d), bulge: 0 };
    const t2 = { x: clean(pCurr.x + u2.x * d), y: clean(pCurr.y + u2.y * d), bulge: 0 };

    // Turn from incoming (-u1) to outgoing (+u2): (-u1) x u2 = u2.x * u1.y - u2.y * u1.x
    const cross = u2.x * u1.y - u2.y * u1.x;
    const sweep = Math.PI - angle;
    t1.bulge = clean((cross >= 0 ? 1 : -1) * Math.tan(sweep / 4));

    return { t1, t2 };
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    const ent = document.getEntity(this.entityId);
    const { t1, t2 } = this._planBend(ent);
    this.beforeSnapshot = snapshotEntityState(ent);

    const updated = [];
    const verts = ent.geometry.vertices;
    for (let i = 0; i < verts.length; i++) {
      if (i === this.vertexIndex) {
        updated.push(t1, t2);
      } else {
        updated.push({ ...verts[i] });
      }
    }
    ent.geometry.vertices = updated;
    ent.markModified();

    changeSet.addModified(ent.id, ent, this.beforeSnapshot, snapshotEntityState(ent));
    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);
    const ent = document.getEntity(this.entityId);
    if (ent && this.beforeSnapshot) {
      const cur = snapshotEntityState(ent);
      restoreEntityState(ent, this.beforeSnapshot, document);
      changeSet.addModified(ent.id, ent, cur, this.beforeSnapshot);
    }
    this.executed = false;
    return changeSet;
  }
}
