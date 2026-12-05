import {CadCommand} from '../cad-command.js';
import {ChangeSet,cloneNativeValue} from '../change-set.js';
import {DxfEntity} from '../../../../formats/dxf/model/dxf-entity.js';
import {addGenerated} from './generated-entity.js';
import {booleanRegions} from '../../../geometry/cad-region-boolean.js';
/** Non-destructive native Boolean: operands remain editable, output is one undo transaction. */
export class BooleanRegionCommand extends CadCommand{
 constructor(leftIds,rightIds,operation='union',options={}){
  super({name:'BOOLEAN_REGION',description:'Native Boolean '+operation});
  this.leftIds=[...leftIds];this.rightIds=[...rightIds];this.entityIds=[...leftIds,...rightIds];
  this.operation=operation;this.options={...options};this.createdEntities=[];this.result=null;
 }
 validateOperands(doc){
  if(!this.leftIds.length||!this.rightIds.length)throw Error('Select two region operands');
  if(!['union','intersection','difference','xor'].includes(this.operation))throw Error('Unknown Boolean operation');
  const source=this.entityIds.map(id=>doc.getEntity(id)),first=source[0];
  if(source.some(e=>e.space!==first.space||e.layoutId!==first.layoutId))throw Error('Boolean operands must belong to the same layout');
 }
 execute(doc){
  this.validate(doc);
  const a=this.leftIds.map(id=>doc.getEntity(id)),b=this.rightIds.map(id=>doc.getEntity(id)),first=a[0];
  const result=booleanRegions(a,b,this.operation,this.options),cs=new ChangeSet(this.name);
  this.result={area:result.area,perimeter:result.perimeter,loopCount:result.loops.length,method:result.method};
  this.createdEntities=[];
  for(const piece of result.entities){
   const e=new DxfEntity({type:piece.type,geometry:cloneNativeValue(piece.geometry),attributes:cloneNativeValue(piece.attributes||{}),style:cloneNativeValue(first.style||{}),layerId:first.layerId,space:first.space,layoutId:first.layoutId,ownerHandle:first.ownerHandle,state:{modified:true,generated:true}});
   addGenerated(doc,e);this.createdEntities.push(e);cs.addAdded(e);
  }
  this.executed=true;return cs;
 }
 undo(doc){const cs=new ChangeSet('UNDO_'+this.name);for(const e of this.createdEntities){const r=doc.removeEntity(e.id);if(r?.entity)cs.addDeleted(r.entity,r.index);}this.executed=false;return cs;}
}
