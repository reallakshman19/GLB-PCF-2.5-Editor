import {addGenerated} from './generated-entity.js';
/**
 * core/commands/cad/edit-commands/trim-extend-commands.js
 *
 * Native CAD Trim and Extend Commands.
 * - TrimEntitiesCommand: Trims geometry at cutting edges based on pick point.
 * - ExtendEntitiesCommand: Extends geometry to boundary edges based on pick point.
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 * Native source tokens are retained for reversible Save overlays.
 */

import { CadCommand } from '../cad-command.js';
import { ChangeSet, snapshotEntityState, restoreEntityState, cloneNativeValue } from '../change-set.js';
import { DxfEntity } from '../../../../formats/dxf/model/dxf-entity.js';
import {
  findEntityIntersections,
  pointDistance,
  normalizeAngle,
  isAngleBetween,
  intersectLineLine,
  intersectLineCircle,intersectLineArc,getEntitySegments,intersectLineEllipse,
} from '../../../geometry/cad-intersections.js';

const EPSILON = 1e-4;

/**
 * Trim an entity at intersection points with cutting edges.
 */
export class TrimEntitiesCommand extends CadCommand {
  /**
   * @param {Object} params
   * @param {string} params.entityId - ID of entity to trim
   * @param {Array<string>} params.cuttingEdgeIds - IDs of cutting entities
   * @param {{x: number, y: number}} params.clickPoint - Point picked on the section to remove
   */
  constructor(params) {
    super({ name: 'TRIM', description: `Trim entity ${params.entityId}` });
    this.entityId = params.entityId;
    this.cuttingEdgeIds = Array.isArray(params.cuttingEdgeIds) ? params.cuttingEdgeIds : [params.cuttingEdgeIds];
    this.clickPoint = { x: params.clickPoint?.x ?? 0, y: params.clickPoint?.y ?? 0 };

    this.beforeSnapshot = null;
    this.createdEntities = [];
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    const target = document.getEntity(this.entityId);
    if (!target) return changeSet;

    const cuttingEntities = this.cuttingEdgeIds
      .map((id) => document.getEntity(id))
      .filter((ent) => ent && ent.id !== target.id);

    if (cuttingEntities.length === 0) return changeSet;

    // Collect all intersection points between target and cutting entities
    const allHits = [];
    for (const cutter of cuttingEntities) {
      const hits = findEntityIntersections(target, cutter, { asSegments: true });
      allHits.push(...hits);
    }

    if (allHits.length === 0) return changeSet;

    this.beforeSnapshot = snapshotEntityState(target);
    this.createdEntities = [];

    const type = String(target.type).toUpperCase();

    if (type === 'LINE') {
      const s = target.geometry.start;
      const e = target.geometry.end;
      const dx = e.x - s.x;
      const dy = e.y - s.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-9) return changeSet;

      // Project hits onto line parameter t in (0, 1)
      const tHits = [];
      for (const hit of allHits) {
        const t = ((hit.x - s.x) * dx + (hit.y - s.y) * dy) / lenSq;
        if (t > EPSILON && t < 1 - EPSILON) {
          if (!tHits.some((existing) => Math.abs(existing - t) < EPSILON)) {
            tHits.push(t);
          }
        }
      }

      if (tHits.length === 0) return changeSet;
      tHits.sort((a, b) => a - b);

      // Partitions along line: [0, t0], [t0, t1], ..., [tk, 1]
      const partitions = [0, ...tHits, 1];
      const segments = [];

      for (let i = 0; i < partitions.length - 1; i++) {
        const tStart = partitions[i];
        const tEnd = partitions[i + 1];
        const midT = (tStart + tEnd) / 2;
        const midPt = { x: s.x + midT * dx, y: s.y + midT * dy };
        const distToClick = pointDistance(midPt, this.clickPoint);
        segments.push({ tStart, tEnd, distToClick, index: i });
      }

      // Select the interval containing the projected pick parameter, with boundary ties to the right.
      const pickT=Math.max(0,Math.min(1,((this.clickPoint.x-s.x)*dx+(this.clickPoint.y-s.y)*dy)/lenSq));
      const discard=segments.find(seg=>pickT>=seg.tStart && (pickT<seg.tEnd || seg.tEnd===1));

      if (discard.tStart === 0) {
        // Trimming start of line: move start to tEnd
        target.geometry.start = {
          x: s.x + discard.tEnd * dx,
          y: s.y + discard.tEnd * dy,
          z: s.z ?? 0,
        };
        target.markModified();

        changeSet.addModified(target.id, target, this.beforeSnapshot, snapshotEntityState(target));
      } else if (discard.tEnd === 1) {
        // Trimming end of line: move end to tStart
        target.geometry.end = {
          x: s.x + discard.tStart * dx,
          y: s.y + discard.tStart * dy,
          z: e.z ?? 0,
        };
        target.markModified();

        changeSet.addModified(target.id, target, this.beforeSnapshot, snapshotEntityState(target));
      } else {
        // Trimming middle of line: split into two lines
        const oldEnd = { ...target.geometry.end };

        // 1st segment: mutate original line (0 to discard.tStart)
        target.geometry.end = {
          x: s.x + discard.tStart * dx,
          y: s.y + discard.tStart * dy,
          z: e.z ?? 0,
        };
        target.markModified();

        changeSet.addModified(target.id, target, this.beforeSnapshot, snapshotEntityState(target));

        // 2nd segment: new line from discard.tEnd to oldEnd
        const splitLine = new DxfEntity({
          type: 'LINE',
          layerId: target.layerId,
          space: target.space,
          style: cloneNativeValue(target.style || {}),
          geometry: {
            start: { x: s.x + discard.tEnd * dx, y: s.y + discard.tEnd * dy, z: s.z ?? 0 },
            end: oldEnd,
          },
          state: { modified: true, generated: true },
        });
        
        splitLine.ownerHandle=target.ownerHandle;splitLine.layoutId=target.layoutId;splitLine.source.copiedRawTags=target.source.rawTags.slice();
        addGenerated(document,splitLine);
        this.createdEntities.push(splitLine);
        changeSet.addAdded(splitLine);
      }
    } else if(type==='ARC'||type==='CIRCLE'){
      const g=target.geometry,c=g.center,start=type==='CIRCLE'?0:normalizeAngle(g.startAngle??0);
      const sweep=type==='CIRCLE'?360:normalizeAngle((g.endAngle??360)-start)||360;
      const param=q=>normalizeAngle(Math.atan2(q.y-c.y,q.x-c.x)*180/Math.PI-start);
      const cuts=[...new Set(allHits.map(param).sort((a,b)=>a-b).filter((t,i,a)=>i===0||t-a[i-1]>1e-8))];
      const pick=param(this.clickPoint);let kept=[];
      if(type==='CIRCLE'){
        if(cuts.length<2)return changeSet;
        const i=cuts.findIndex((t,j)=>{const e=cuts[(j+1)%cuts.length];return j===cuts.length-1?pick>=t||pick<e:pick>=t&&pick<e;});
        if(i<0)return changeSet;
        kept=[[cuts[(i+1)%cuts.length],cuts[i]+(i===cuts.length-1?0:360)]];
      }else{
        const inner=cuts.filter(t=>t>1e-8&&t<sweep-1e-8);
        if(!inner.length)return changeSet;
        const ends=[0,...inner,sweep];
        const selected=pick<=sweep?pick:(360-pick<pick-sweep?0:sweep);
        const i=ends.findIndex((t,j)=>j<ends.length-1&&selected>=t&&(selected<ends[j+1]||j===ends.length-2));
        if(i<0)return changeSet;
        if(ends[i]>0)kept.push([0,ends[i]]);
        if(ends[i+1]<sweep)kept.push([ends[i+1],sweep]);
      }
      if(!kept.length)return changeSet;
      const geometry=([a,b])=>({...cloneNativeValue(g),startAngle:normalizeAngle(start+a),endAngle:normalizeAngle(start+b)});
      const first=geometry(kept[0]),extra=kept.slice(1).map(geometry);
      target.type='ARC';target.geometry=first;target.markModified();
      changeSet.addModified(target.id,target,this.beforeSnapshot,snapshotEntityState(target));
      for(const g of extra){
        const piece=new DxfEntity({type:'ARC',layerId:target.layerId,space:target.space,style:cloneNativeValue(target.style),geometry:g,attributes:cloneNativeValue(target.attributes),state:{modified:true,generated:true}});
        piece.ownerHandle=target.ownerHandle;piece.layoutId=target.layoutId;piece.source.copiedRawTags=target.source.rawTags.slice();
        addGenerated(document,piece);this.createdEntities.push(piece);changeSet.addAdded(piece);
      }
    }

    this.executed = true;
    return changeSet;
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

/**
 * Extend an entity to boundary edges.
 */
export class ExtendEntitiesCommand extends CadCommand {
  /**
   * @param {Object} params
   * @param {string} params.entityId
   * @param {Array<string>} params.boundaryEdgeIds
   * @param {{x: number, y: number}} params.pickPoint - Point picked to choose which end to extend
   */
  constructor(params) {
    super({ name: 'EXTEND', description: `Extend entity ${params.entityId}` });
    this.entityId = params.entityId;
    this.boundaryEdgeIds = Array.isArray(params.boundaryEdgeIds) ? params.boundaryEdgeIds : [params.boundaryEdgeIds];
    this.pickPoint = { x: params.pickPoint?.x ?? 0, y: params.pickPoint?.y ?? 0 };

    this.beforeSnapshot = null;
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    const target = document.getEntity(this.entityId);
    if (!target) return changeSet;

    const boundaries = this.boundaryEdgeIds
      .map((id) => document.getEntity(id))
      .filter((ent) => ent && ent.id !== target.id);

    if (boundaries.length === 0) return changeSet;

    const type = String(target.type).toUpperCase();
    if (type !== 'LINE') {
      return changeSet; // Currently LINE extension is primary
    }

    const s = target.geometry.start;
    const e = target.geometry.end;

    const distToS = pointDistance(this.pickPoint, s);
    const distToE = pointDistance(this.pickPoint, e);
    const extendEnd = distToE <= distToS;

    const origin = extendEnd ? e : s;
    const from = extendEnd ? s : e;
    const dx = origin.x - from.x;
    const dy = origin.y - from.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < EPSILON) return changeSet;

    const dirX = dx / len;
    const dirY = dy / len;

    // Ray: origin + t * dir, t > 0
    let bestT = Infinity;
    let bestPoint = null;

    const rayPoint={x:origin.x+dirX,y:origin.y+dirY};
    for(const b of boundaries)for(const seg of getEntitySegments(b)){
      let hits=[];
      if(seg.type==='LINE'){const hit=intersectLineLine(origin,rayPoint,seg.start,seg.end);if(hit&&hit.u>=-1e-9&&hit.u<=1+1e-9)hits=[hit];}
      else if(seg.type==='CIRCLE')hits=intersectLineCircle(origin,rayPoint,seg.center,seg.radius);
      else if(seg.type==='ARC')hits=intersectLineArc(origin,rayPoint,seg.center,seg.radius,seg.startAngle,seg.endAngle);
      if(seg.type==='ELLIPSE')hits=intersectLineEllipse(origin,rayPoint,seg);
      for(const hit of hits)if(hit.t>EPSILON&&hit.t<bestT){bestT=hit.t;bestPoint=hit.point;}
    }

    if (!bestPoint) return changeSet;

    this.beforeSnapshot = snapshotEntityState(target);

    if (extendEnd) {
      target.geometry.end = { x: bestPoint.x, y: bestPoint.y, z: e.z ?? 0 };
    } else {
      target.geometry.start = { x: bestPoint.x, y: bestPoint.y, z: s.z ?? 0 };
    }

    target.markModified();


    const after = snapshotEntityState(target);
    changeSet.addModified(target.id, target, this.beforeSnapshot, after);

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);
    const target = document.getEntity(this.entityId);

    if (target && this.beforeSnapshot) {
      const current = snapshotEntityState(target);
      restoreEntityState(target, this.beforeSnapshot, document);
      changeSet.addModified(target.id, target, current, this.beforeSnapshot);
    }

    this.executed = false;
    return changeSet;
  }
}
