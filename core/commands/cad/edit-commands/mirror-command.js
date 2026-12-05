import {transformConstructionLine} from '../../../../geometry/cad/native-construction-line.js';
import {transformPolylineCenterline} from '../../../../geometry/cad/polyline-affine.js';
import {isMeshEntity,transformMeshVertices} from '../../../../geometry/cad/native-mesh.js';
import {affinePoint} from '../../../../geometry/cad/affine3d.js';
import {transformHatch} from '../../../../geometry/cad/native-hatch.js';
import { mirrorAffine, transformConic } from '../../../../geometry/cad/affine3d.js';
/**
 * core/commands/cad/edit-commands/mirror-command.js
 *
 * Pure 2D MirrorEntitiesCommand reflecting selected CAD entities across an
 * arbitrary line (point1 -> point2). Keeps source entities by default (or erases
 * when eraseSource=true), allocates committed DXF handles, and supports Undo/Redo.
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 */

import { CadCommand } from '../cad-command.js';
import { ChangeSet, snapshotEntityState, restoreEntityState, cloneNativeValue } from '../change-set.js';
import { DxfEntity } from '../../../../formats/dxf/model/dxf-entity.js';
import { addGenerated } from './generated-entity.js';

const MIRRORABLE_TYPES = new Set([
  'LINE', 'RAY','XLINE','POINT', 'CIRCLE', 'ARC', 'ELLIPSE', 'LWPOLYLINE', 'POLYLINE', 'SPLINE', 'TEXT', 'MTEXT', 'ATTRIB', 'INSERT', 'DIMENSION', 'LEADER', 'HATCH', 'MESH','SOLID','TRACE','3DFACE',
]);

const normDeg = (deg) => ((Number(deg) % 360) + 360) % 360;

function mirrorPoint(p, p1, ux, uy) {
  if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') return;
  const vx = p.x - p1.x;
  const vy = p.y - p1.y;
  const dot = vx * ux + vy * uy;
  const projX = p1.x + dot * ux;
  const projY = p1.y + dot * uy;
  p.x = 2 * projX - p.x;
  p.y = 2 * projY - p.y;
}

function applyMirror(entity, p1, ux, uy, seen = new Set()) {
  if(['RAY','XLINE'].includes(entity.type)){entity.geometry=transformConstructionLine(entity,mirrorAffine(p1,ux,uy));return;}
  if(entity.type==='LWPOLYLINE'){Object.assign(entity,transformPolylineCenterline(entity,mirrorAffine(p1,ux,uy))[0]);return;}
  if(['CIRCLE','ARC','ELLIPSE'].includes(entity.type)){Object.assign(entity,transformConic(entity,mirrorAffine(p1,ux,uy)));return;}
  if(entity.type==='HATCH'){transformHatch(entity,mirrorAffine(p1,ux,uy));return;}
  if(isMeshEntity(entity)){const m=mirrorAffine(p1,ux,uy);transformMeshVertices(entity,p=>affinePoint(p,m));return;}
  const g = entity.geometry;
  if (!g) return;
  const axisRad = Math.atan2(uy, ux);
  const axisDeg = (axisRad * 180) / Math.PI;

  for (const key of ['start', 'end', 'center', 'point', 'insertionPoint', 'alignmentPoint', 'definitionPoint', 'midpoint']) {
    if (g[key] && !seen.has(g[key])) {
      seen.add(g[key]);
      mirrorPoint(g[key], p1, ux, uy);
    }
  }
  for (const arrKey of ['vertices', 'controlPoints', 'fitPoints', 'corners','points']) {
    if (Array.isArray(g[arrKey])) {
      for (const pt of g[arrKey]) {
        if (pt && !seen.has(pt)) {
          seen.add(pt);
          mirrorPoint(pt, p1, ux, uy);
          if (arrKey === 'vertices' && Number.isFinite(pt.bulge) && pt.bulge !== 0) {
            pt.bulge = -pt.bulge;
          }
        }
      }
    }
  }

  if ((entity.type === 'TEXT' || entity.type === 'ATTRIB') && entity.attributes) {
    entity.attributes.rotation = normDeg(2 * axisDeg - (entity.attributes.rotation || 0));
  }
  if (entity.type === 'MTEXT' && entity.attributes) {
    entity.attributes.rotation = 2 * axisRad - (entity.attributes.rotation || 0);
  }
  if (entity.type === 'INSERT') {
    g.rotation = normDeg(2 * axisDeg - (g.rotation || 0));
    g.scale = { ...(g.scale || { x: 1, y: 1, z: 1 }), y: -(g.scale?.y ?? 1) };
  }
  if (g.defPoints && typeof g.defPoints === 'object') {
    for (const key of ['p10', 'p11', 'p13', 'p14']) {
      const pt = g.defPoints[key];
      if (pt && !seen.has(pt)) {
        seen.add(pt);
        mirrorPoint(pt, p1, ux, uy);
      }
    }
    if (entity.type === 'DIMENSION' && entity.attributes?.blockName) {
      entity.attributes.blockName = '';
    }
  }
  if (Array.isArray(g.boundaries)) {
    for (const b of g.boundaries) {
      for (const pt of b?.points || []) {
        if (pt && !seen.has(pt)) { seen.add(pt); mirrorPoint(pt, p1, ux, uy); }
      }
    }
  }
  for (const key of ['subEntities', 'attribs']) {
    if (Array.isArray(entity.attributes?.[key])) {
      for (const sub of entity.attributes[key]) {
        applyMirror(sub, p1, ux, uy, seen);
      }
    }
  }
}

export class MirrorEntitiesCommand extends CadCommand {
  constructor(entityIds, point1, point2, options = {}) {
    const ids = Array.isArray(entityIds) ? entityIds : [entityIds];
    super({ name: 'MIRROR', description: `Mirror ${ids.length} entities` });
    this.entityIds = ids;
    this.point1 = { x: Number(point1?.x ?? 0), y: Number(point1?.y ?? 0), z: Number(point1?.z ?? 0) };
    this.point2 = { x: Number(point2?.x ?? 0), y: Number(point2?.y ?? 0), z: Number(point2?.z ?? 0) };
    this.eraseSource = Boolean(options?.eraseSource);
    this.snapshots = new Map();
    this.createdEntities = [];
  }

  validateOperands(document) {
    if (!this.entityIds.length) throw new Error('MirrorEntitiesCommand requires at least 1 entity');
    const len = Math.hypot(this.point2.x - this.point1.x, this.point2.y - this.point1.y);
    if (len < 1e-6) throw new Error('Mirror axis points must be distinct');
    for (const id of this.entityIds) {
      const e = document.getEntity(id);
      if (!e || !MIRRORABLE_TYPES.has(e.type)) {
        throw new Error(`Unsupported mirror entity: ${e?.type || id}`);
      }
      if (!this.eraseSource && (e.attributes?.subEntities?.length || e.attributes?.attribs?.length)) {
        throw new Error('Mirror clone of owned compound entity requires eraseSource=true');
      }
    }
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    const dx = this.point2.x - this.point1.x;
    const dy = this.point2.y - this.point1.y;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;

    if (this.eraseSource) {
      this.snapshots.clear();
      for (const id of this.entityIds) {
        const entity = document.getEntity(id);
        if (!entity) continue;
        const before = snapshotEntityState(entity);
        this.snapshots.set(entity.id, before);
        applyMirror(entity, this.point1, ux, uy);
        entity.markModified();
        changeSet.addModified(entity.id, entity, before, snapshotEntityState(entity));
      }
      this.executed = true;
      return changeSet;
    }

    if (this.createdEntities.length) {
      for (const clone of this.createdEntities) {
        document.addEntity(clone);
        changeSet.addAdded(clone);
      }
      this.executed = true;
      return changeSet;
    }

    for (const id of this.entityIds) {
      const src = document.getEntity(id);
      if (!src) continue;
      const clone = new DxfEntity({
        type: src.type,
        layerId: src.layerId,
        space: src.space,
        layoutId: src.layoutId,
        ownerHandle: src.ownerHandle,
        style: cloneNativeValue(src.style || {}),
        geometry: cloneNativeValue(src.geometry || {}),
        attributes: cloneNativeValue(src.attributes || {}),
        state: { modified: true, generated: true, deleted: false },
      });
      if (src.source?.rawTags?.length) clone.source.copiedRawTags = src.source.rawTags.slice();
      applyMirror(clone, this.point1, ux, uy);
      addGenerated(document, clone);
      this.createdEntities.push(clone);
      changeSet.addAdded(clone);
    }

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);
    if (this.eraseSource) {
      for (const id of this.entityIds) {
        const entity = document.getEntity(id);
        const before = this.snapshots.get(entity?.id);
        if (!entity || !before) continue;
        const current = snapshotEntityState(entity);
        restoreEntityState(entity, before, document);
        changeSet.addModified(entity.id, entity, current, before);
      }
    } else {
      for (const clone of this.createdEntities) {
        const res = document.removeEntity(clone.id);
        if (res?.entity) changeSet.addDeleted(res.entity, res.index);
      }
    }
    this.executed = false;
    return changeSet;
  }
}
