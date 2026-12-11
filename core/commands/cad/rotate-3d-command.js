import {CadCommand} from './cad-command.js';
import {ChangeSet,snapshotEntityState,restoreEntityState} from './change-set.js';
import {affinePoint,affineVector,transformConic} from '../../../geometry/cad/affine3d.js';
import {axisRotationAffine} from '../../../geometry/cad/axis-rotation.js';
import {transformPolylineCenterline} from '../../../geometry/cad/polyline-affine.js';
import {transformLegacyPlanarPolyline} from '../../../geometry/cad/rigid-polyline.js';
import {rotateInsertOccurrence} from '../../../geometry/cad/rigid-insert.js';
import {transformConstructionLine} from '../../../geometry/cad/native-construction-line.js';
import {isMeshEntity,transformMeshVertices} from '../../../geometry/cad/native-mesh.js';

const conics=new Set(['CIRCLE','ARC','ELLIPSE']);
const pointTypes=new Set(['LINE','POINT','3DFACE','SPLINE']);
export const canRotate3D=e=>Boolean(e && !e.geometry?.thickness && !e.attributes?.thickness &&
  (conics.has(e.type)||e.type==='LWPOLYLINE'||pointTypes.has(e.type)||isMeshEntity(e)||['RAY','XLINE'].includes(e.type)||(e.type==='POLYLINE'&&!(e.attributes?.flags&6))||e.type==='INSERT'));
function transform(e,m){
  if(e.type==='INSERT'){rotateInsertOccurrence(e,m);return;}
  if(['RAY','XLINE'].includes(e.type)){e.geometry=transformConstructionLine(e,m);return;}
  if(e.type==='POLYLINE'&&(e.attributes?.flags&8)&&!isMeshEntity(e)){transformMeshVertices(e,p=>affinePoint(p,m));return;}
  if(conics.has(e.type)){Object.assign(e,transformConic(e,m));return;}
  if(e.type==='POLYLINE'&&!isMeshEntity(e)){transformLegacyPlanarPolyline(e,m);return;}
  if(e.type==='LWPOLYLINE'){Object.assign(e,transformPolylineCenterline(e,m)[0]);return;}
  if(isMeshEntity(e)){transformMeshVertices(e,p=>affinePoint(p,m));return;}
  const g=e.geometry,seen=new Set();
  const point=p=>{if(p&&!seen.has(p)){seen.add(p);Object.assign(p,affinePoint(p,m));}};
  for(const k of ['start','end','point','center'])point(g[k]);
  for(const k of ['vertices','corners','controlPoints','fitPoints','points'])for(const p of g[k]||[])point(p);
  for(const k of ['startTangent','endTangent','extrusion','normal'])if(g[k])g[k]=affineVector(g[k],m);
}
/** Native source transaction; no render-mesh mutation, no conversion to sampled lines. */
export class Rotate3DEntitiesCommand extends CadCommand {
  constructor(entityIds,basePoint,axis,angleDeg){
    super({name:'ROTATE_3D',description:'Rotate native entities in WCS'});
    this.entityIds=[...entityIds];this.basePoint={...basePoint};this.axis={...axis};
    this.angleDeg=angleDeg;this.snapshots=new Map();
  }
  validateOperands(_document,entities){
    axisRotationAffine(this.basePoint,this.axis,this.angleDeg);
    if(!entities.length)throw Error('Select native geometry');
    for(const e of entities){
      if(!canRotate3D(e))throw Error('3D rotation is not yet representable for '+e.type+'; source retained');
      if(e.type==='LWPOLYLINE'&&(e.geometry.is3D||e.attributes?.flags&88))throw Error('Unsupported polyline representation');
    }
  }
  execute(document){
    this.validate(document);
    const m=axisRotationAffine(this.basePoint,this.axis,this.angleDeg),cs=new ChangeSet(this.name);
    this.snapshots.clear();
    for(const id of this.entityIds){
      const e=document.getEntity(id),before=snapshotEntityState(e);
      this.snapshots.set(id,before);transform(e,m);e.markModified();
      cs.addModified(id,e,before,snapshotEntityState(e));
    }
    this.executed=true;return cs;
  }
  undo(document){
    const cs=new ChangeSet('UNDO_'+this.name);
    for(const [id,before] of this.snapshots){
      const e=document.getEntity(id),current=snapshotEntityState(e);
      restoreEntityState(e,before,document);cs.addModified(id,e,current,before);
    }
    this.executed=false;return cs;
  }
}
