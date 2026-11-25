import { addGenerated } from './generated-entity.js';
/**
 * core/commands/cad/edit-commands/auto-tee-command.js
 *
 * Native 2D CAD Auto-Tee Branch Junction Command.
 * - Connects a Branch LINE cleanly onto a Header LINE at their intersection point P.
 * - Trims/extends Branch's nearer endpoint to P (zero-gap tee connection).
 * - Optionally splits an interior Header LINE at P into two segments.
 * - Inserts an auto-oriented SYM_TEE block instance aligned along the Header with its
 *   branch leg pointing directly along the Branch vector.
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 */

import { CadCommand } from '../cad-command.js';
import { ChangeSet, snapshotEntityState, restoreEntityState, cloneNativeValue } from '../change-set.js';
import { DxfEntity } from '../../../../formats/dxf/model/dxf-entity.js';
import { DxfBlock } from '../../../../formats/dxf/model/dxf-block.js';
import { intersectLineLine, pointDistance, normalizeAngle } from '../../../geometry/cad-intersections.js';

const EPSILON = 1e-4;

function buildDefaultTeeBlock(blockName = 'SYM_TEE') {
  const mkLine = (x1, y1, x2, y2) => new DxfEntity({
    type: 'LINE',
    layerId: '0',
    geometry: { start: { x: x1, y: y1, z: 0 }, end: { x: x2, y: y2, z: 0 } },
  });
  return new DxfBlock({
    name: blockName,
    basePoint: { x: 0, y: 0, z: 0 },
    entities: [
      mkLine(-150, 0, 150, 0),
      mkLine(0, 0, 0, 200),
      mkLine(-60, 200, 60, 200),
      new DxfEntity({ type: 'CIRCLE', layerId: '0', geometry: { center: { x: 0, y: 0, z: 0 }, radius: 25 } }),
    ],
  });
}

export class AutoTeeCommand extends CadCommand {
  /**
   * @param {Object} params
   * @param {string} params.headerId - ID of the Header LINE
   * @param {string} params.branchId - ID of the Branch LINE
   * @param {boolean} [params.splitHeader=true] - Whether to split interior Header at junction P
   * @param {boolean} [params.insertSymbol=true] - Whether to insert SYM_TEE block at junction P
   * @param {string} [params.blockName='SYM_TEE']
   */
  constructor(params = {}) {
    super({ name: 'AUTO_TEE', description: `Auto-Tee branch ${params.branchId} onto header ${params.headerId}` });
    this.headerId = params.headerId;
    this.branchId = params.branchId;
    this.entityIds = [params.headerId, params.branchId].filter(Boolean);
    this.splitHeader = params.splitHeader !== false;
    this.insertSymbol = params.insertSymbol !== false;
    this.blockName = params.blockName || 'SYM_TEE';

    this.snapshots = new Map();
    this.createdEntities = [];
    this.createdBlock = null;
    this.junctionPoint = null;
    this.teeRotationDeg = 0;
  }

  validateOperands(document) {
    if (!this.headerId || !this.branchId || this.headerId === this.branchId) {
      throw new Error('AutoTeeCommand requires two distinct LINE entities');
    }
    const header = document.getEntity(this.headerId);
    const branch = document.getEntity(this.branchId);
    if (!header || !branch || header.state?.deleted || branch.state?.deleted) {
      throw new Error('AutoTeeCommand header or branch entity not found');
    }
    if (header.type !== 'LINE' || branch.type !== 'LINE') {
      throw new Error('AutoTeeCommand requires LINE operands');
    }
    this._planJunction(header, branch);
  }

  _planJunction(header, branch) {
    const hS = header.geometry.start;
    const hE = header.geometry.end;
    const bS = branch.geometry.start;
    const bE = branch.geometry.end;

    const hit = intersectLineLine(hS, hE, bS, bE, { asSegments: false });
    if (!hit) throw new Error('Header and Branch lines are parallel or collinear');
    if (hit.t < -1e-3 || hit.t > 1 + 1e-3) {
      throw new Error('Branch intersection falls outside Header span');
    }

    const P = { x: hit.point.x, y: hit.point.y, z: hS.z ?? 0 };
    const dBS = pointDistance(bS, P);
    const dBE = pointDistance(bE, P);
    const branchNearEnd = dBE < dBS;
    const branchFar = branchNearEnd ? bS : bE;
    if (pointDistance(branchFar, P) < EPSILON) {
      throw new Error('Branch line collapses to zero length at junction');
    }

    const hdx = hE.x - hS.x;
    const hdy = hE.y - hS.y;
    const hLen = Math.hypot(hdx, hdy);
    if (hLen < EPSILON) throw new Error('Header line has zero length');
    const uh = { x: hdx / hLen, y: hdy / hLen };

    const bdx = branchFar.x - P.x;
    const bdy = branchFar.y - P.y;
    const bLen = Math.hypot(bdx, bdy);
    const ub = { x: bdx / bLen, y: bdy / bLen };

    // Local +X follows Header direction, local +Y must align toward Branch ub
    const cross = uh.x * ub.y - uh.y * ub.x;
    let rotDeg = (Math.atan2(uh.y, uh.x) * 180) / Math.PI;
    if (cross < 0) rotDeg += 180;
    rotDeg = normalizeAngle(Math.round(rotDeg * 1e6) / 1e6);

    const interiorHeader = this.splitHeader && hit.t > 1e-3 && hit.t < 1 - 1e-3;
    return { P, tHeader: hit.t, branchNearEnd, branchFar, uh, ub, rotDeg, interiorHeader };
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    const header = document.getEntity(this.headerId);
    const branch = document.getEntity(this.branchId);
    const plan = this._planJunction(header, branch);

    this.snapshots.clear();
    this.snapshots.set(header.id, snapshotEntityState(header));
    this.snapshots.set(branch.id, snapshotEntityState(branch));
    this.createdEntities = [];
    this.createdBlock = null;
    this.junctionPoint = { ...plan.P };
    this.teeRotationDeg = plan.rotDeg;

    // 1. Trim / Extend Branch endpoint cleanly to junction P
    if (plan.branchNearEnd) {
      branch.geometry.end = { x: plan.P.x, y: plan.P.y, z: branch.geometry.end.z ?? plan.P.z };
    } else {
      branch.geometry.start = { x: plan.P.x, y: plan.P.y, z: branch.geometry.start.z ?? plan.P.z };
    }
    branch.markModified();
    changeSet.addModified(branch.id, branch, this.snapshots.get(branch.id), snapshotEntityState(branch));

    // 2. Optionally split Header at P if strictly interior
    if (plan.interiorHeader) {
      const oldEnd = { ...header.geometry.end };
      header.geometry.end = { x: plan.P.x, y: plan.P.y, z: header.geometry.end.z ?? plan.P.z };
      header.markModified();
      changeSet.addModified(header.id, header, this.snapshots.get(header.id), snapshotEntityState(header));

      const tail = new DxfEntity({
        type: 'LINE',
        layerId: header.layerId,
        space: header.space,
        layoutId: header.layoutId || null,
        style: cloneNativeValue(header.style || {}),
        geometry: {
          start: { ...plan.P },
          end: oldEnd,
          extrusion: header.geometry.extrusion ? { ...header.geometry.extrusion } : { x: 0, y: 0, z: 1 },
        },
        state: { modified: true, generated: true },
      });
      tail.ownerHandle = header.ownerHandle;
      if (header.source?.rawTags) tail.source.copiedRawTags = header.source.rawTags.slice();
      addGenerated(document, tail);
      this.createdEntities.push(tail);
      changeSet.addAdded(tail);
    }

    // 3. Ensure SYM_TEE block exists and insert auto-oriented INSERT entity
    if (this.insertSymbol) {
      if (!document.getBlock(this.blockName)) {
        const block = buildDefaultTeeBlock(this.blockName);
        document.addBlock(block);
        this.createdBlock = block;
      }
      const teeInsert = new DxfEntity({
        type: 'INSERT',
        layerId: header.layerId,
        space: header.space,
        layoutId: header.layoutId || null,
        style: cloneNativeValue(header.style || {}),
        geometry: {
          insertionPoint: { ...plan.P },
          scale: { x: 1, y: 1, z: 1 },
          rotation: plan.rotDeg,
        },
        attributes: {
          blockName: this.blockName,
          componentType: 'TEE',
        },
        state: { modified: true, generated: true },
      });
      teeInsert.ownerHandle = header.ownerHandle;
      addGenerated(document, teeInsert);
      this.createdEntities.push(teeInsert);
      changeSet.addAdded(teeInsert);
    }

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);
    for (const [id, snap] of this.snapshots.entries()) {
      const ent = document.getEntity(id);
      if (ent) {
        const cur = snapshotEntityState(ent);
        restoreEntityState(ent, snap, document);
        changeSet.addModified(id, ent, cur, snap);
      }
    }
    for (const ent of this.createdEntities) {
      const res = document.removeEntity(ent.id);
      if (res && res.entity) changeSet.addDeleted(res.entity, res.index);
    }
    if (this.createdBlock) {
      document.blocks?.delete?.(this.createdBlock.name.toUpperCase());
      const idx = document.blockRecords?.indexOf?.(this.createdBlock) ?? -1;
      if (idx >= 0) document.blockRecords.splice(idx, 1);
      this.createdBlock = null;
    }
    this.executed = false;
    return changeSet;
  }
}
