import {contourSegments,assembleContours} from '../../../geometry/cad-contours.js';
import {addGenerated} from './generated-entity.js';
/**
 * core/commands/cad/edit-commands/explode-join-commands.js
 *
 * Native CAD Explode and Join Commands.
 * - ExplodeCommand: Explodes INSERT block instances into constituent model space entities,
 *   and polylines into individual LINE / ARC entities.
 * - JoinCommand: Joins connected LINEs and ARCs into a single continuous LWPOLYLINE.
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 * Native source tokens are retained for reversible Save overlays.
 */

import { CadCommand } from '../cad-command.js';
import { ChangeSet, snapshotEntityState, restoreEntityState, cloneNativeValue } from '../change-set.js';
import { DxfEntity } from '../../../../formats/dxf/model/dxf-entity.js';
import { pointDistance, normalizeAngle, bulgeToArc } from '../../../geometry/cad-intersections.js';
import {planInsertExplosion} from './explode-occurrence.js';

const EPSILON = 1e-3;

/**
 * Explode compound entities (INSERT block references, LWPOLYLINEs) into constituent primitives.
 */
export class ExplodeCommand extends CadCommand {
  /**
   * @param {Array<string>} entityIds
   */
  constructor(entityIds) {
    super({ name: 'EXPLODE', description: `Explode ${entityIds.length} entities` });
    this.entityIds = Array.isArray(entityIds) ? entityIds : [entityIds];

    this.removedEntities = []; // Array<{ entity, index, snapshot }>
    this.createdEntities = []; // Array<DxfEntity>
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    this.removedEntities = [];
    this.createdEntities = [];
    const originalPositions=new Map(document.entities.map((e,i)=>[e.id,i]));

    for (const id of this.entityIds) {
      const entity = document.getEntity(id);
      if (!entity) continue;

      const type = String(entity.type).toUpperCase();

      if (type === 'INSERT') {
        const plan=planInsertExplosion(entity,document);
        const snap=snapshotEntityState(entity),res=document.removeEntity(entity);
        if(res){this.removedEntities.push({entity:res.entity,index:originalPositions.get(res.entity.id),snapshot:snap});changeSet.addDeleted(res.entity,res.index);}
        for(const row of plan){
          const child=row.child;
          const out=new DxfEntity({type:row.type,layerId:row.layerId,space:entity.space,style:row.style,geometry:row.geometry,
            attributes:cloneNativeValue(child.attributes||{}),state:{modified:true,generated:true}});
          out.ownerHandle=entity.ownerHandle;out.layoutId=entity.layoutId;out.source.copiedRawTags=child.source.rawTags.slice();
          addGenerated(document,out);this.createdEntities.push(out);changeSet.addAdded(out);
        }
      } else if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
        const vertices = entity.geometry?.vertices || [];
        if (vertices.length < 2) continue;

        const snap = snapshotEntityState(entity);
        const res = document.removeEntity(entity);
        if (res) {
          this.removedEntities.push({ entity: res.entity, index: originalPositions.get(res.entity.id), snapshot: snap });
          changeSet.addDeleted(res.entity, res.index);
        }

        const count = entity.geometry?.closed ? vertices.length : vertices.length - 1;

        for (let i = 0; i < count; i++) {
          const v1 = vertices[i];
          const v2 = vertices[(i + 1) % vertices.length];
          const bulge = v1.bulge || 0;

          if (Math.abs(bulge) < 1e-6) {
            // Explode into straight LINE
            const line = new DxfEntity({
              type: 'LINE',
              layerId: entity.layerId,
              space: entity.space,
              style: cloneNativeValue(entity.style || {}),
              geometry: {
                start: { x: v1.x, y: v1.y, z: entity.geometry.elevation ?? v1.z ?? 0 },
                end: { x: v2.x, y: v2.y, z: entity.geometry.elevation ?? v2.z ?? 0 },
              },
              state: { modified: true, generated: true },
            });
            
            addGenerated(document,line);
            this.createdEntities.push(line);
            changeSet.addAdded(line);
          } else {
            // Explode into ARC using the authoritative bulgeToArc helper
            const arcGeom = bulgeToArc(v1, v2, bulge);
            if (arcGeom) {
              const arc = new DxfEntity({
                type: 'ARC',
                layerId: entity.layerId,
                space: entity.space,
                style: cloneNativeValue(entity.style || {}),
                geometry: {
                  center: {...arcGeom.center,z:entity.geometry.elevation ?? v1.z ?? 0},
                  radius: arcGeom.radius,
                  startAngle: arcGeom.startAngle,
                  endAngle: arcGeom.endAngle,
                },
                state: { modified: true, generated: true },
              });
              
              addGenerated(document,arc);
              this.createdEntities.push(arc);
              changeSet.addAdded(arc);
            }
          }
        }
      }
    }

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);

    // Remove all exploded children
    for (const child of this.createdEntities) {
      const res = document.removeEntity(child.id);
      if (res && res.entity) {
        changeSet.addDeleted(res.entity, res.index);
      }
    }

    // Restore original compound entities in original order
    this.removedEntities.sort((a, b) => a.index - b.index);
    for (const rec of this.removedEntities) {
      restoreEntityState(rec.entity, rec.snapshot, document);
      document.addEntity(rec.entity, rec.index);
      changeSet.addAdded(rec.entity);
    }

    this.executed = false;
    return changeSet;
  }
}

/**
 * Join contiguous LINEs and ARCs into a single continuous LWPOLYLINE.
 */
export class JoinCommand extends CadCommand {
  /**
   * @param {Array<string>} entityIds
   */
  constructor(entityIds) {
    super({ name: 'JOIN', description: `Join ${entityIds.length} entities into polyline` });
    this.entityIds = Array.isArray(entityIds) ? entityIds : [entityIds];

    this.removedEntities = [];
    this.createdPolyline = null;
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    const entities = this.entityIds
      .map((id) => document.getEntity(id))
      .filter((e) => e && (e.type === 'LINE' || e.type === 'ARC' || (e.type === 'LWPOLYLINE' && !e.geometry?.closed && (e.geometry?.vertices?.length || 0) >= 2)));

    if (entities.length < 2) return changeSet;

    const segments=entities.flatMap(contourSegments);
    const result=assembleContours(segments,EPSILON);
    if(result.issues.length||result.chains.length!==1)throw Error('Disconnected or branching Join selection');
    const contour=result.chains[0];
    if(contour.entities.length!==entities.length)throw Error('Join contains unrepresented source geometry');
    const {vertices,closed:isClosed}=contour;
    const chain=contour.entities.map(entity=>({entity}));
    const originalPositions=new Map(document.entities.map((e,i)=>[e.id,i]));
    // Remove source entities
    this.removedEntities = [];
    for (const seg of chain) {
      const ent = seg.entity;
      const snap = snapshotEntityState(ent);
      const res = document.removeEntity(ent);
      if (res) {
        this.removedEntities.push({ entity: res.entity, index: originalPositions.get(res.entity.id), snapshot: snap });
        changeSet.addDeleted(res.entity, res.index);
      }
    }

    // Create new joined LWPOLYLINE
    const primary = chain[0].entity;
    this.createdPolyline = new DxfEntity({
      type: 'LWPOLYLINE',
      layerId: primary.layerId,
      space: primary.space,
      style: cloneNativeValue(primary.style || {}),
      geometry: {
        vertices,
        closed: isClosed,
        elevation:primary.geometry.start?.z ?? primary.geometry.center?.z ?? primary.geometry.elevation ?? primary.geometry.vertices?.[0]?.z ?? 0,
      },
      state: { modified: true, generated: true },
    });

    this.createdPolyline.ownerHandle=primary.ownerHandle;this.createdPolyline.layoutId=primary.layoutId;
    addGenerated(document,this.createdPolyline);
    changeSet.addAdded(this.createdPolyline);

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);

    // Remove created polyline
    if (this.createdPolyline) {
      const res = document.removeEntity(this.createdPolyline.id);
      if (res && res.entity) {
        changeSet.addDeleted(res.entity, res.index);
      }
      this.createdPolyline = null;
    }

    // Restore original source entities
    this.removedEntities.sort((a, b) => a.index - b.index);
    for (const rec of this.removedEntities) {
      restoreEntityState(rec.entity, rec.snapshot, document);
      document.addEntity(rec.entity, rec.index);
      changeSet.addAdded(rec.entity);
    }

    this.executed = false;
    return changeSet;
  }
}
