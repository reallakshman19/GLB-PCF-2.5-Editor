import {conicBasis,nativeConicInterval} from '../../../../geometry/cad/affine3d.js';
import {conicPickOffset,conicTrimIntervals,conicBreakIntervals} from '../../../../geometry/cad/native-curves.js';
import {DxfEntity} from '../../../../formats/dxf/model/dxf-entity.js';
import {cloneNativeValue,snapshotEntityState} from '../change-set.js';
import {addGenerated} from './generated-entity.js';
export function planConicTrim(entity,hits,pick){
 const b=conicBasis(entity);
 const intervals=conicTrimIntervals(b,hits.map(q=>conicPickOffset(b,q)),conicPickOffset(b,pick));
 return intervals.map(([a,z])=>nativeConicInterval(entity,b,a,z));
}
export function planConicBreak(entity,first,second){
 const b=conicBasis(entity);
 return conicBreakIntervals(b,conicPickOffset(b,first),second?conicPickOffset(b,second):null).map(([a,z])=>nativeConicInterval(entity,b,a,z));
}
/** Existing command transaction, one retained source plus committed generated pieces. */
export function applyConicPieces(document,target,pieces,changeSet,before,created){
 if(!pieces.length)return;
 const next=pieces.slice(1).map(piece=>{
  const ent=new DxfEntity({type:piece.type,geometry:cloneNativeValue(piece.geometry),layerId:target.layerId,space:target.space,layoutId:target.layoutId,style:cloneNativeValue(target.style||{}),attributes:cloneNativeValue(piece.attributes??target.attributes??{}),state:{modified:true,generated:true}});
  ent.ownerHandle=target.ownerHandle;ent.layoutId=target.layoutId;
  if(target.source?.rawTags)ent.source.copiedRawTags=piece.type==='SPLINE'?target.source.rawTags.filter(t=>![12,22,32,13,23,33].includes(t.code)):target.source.rawTags.slice();
  return ent;
 });
 target.type=pieces[0].type;target.geometry=cloneNativeValue(pieces[0].geometry);if(pieces[0].attributes)target.attributes=cloneNativeValue(pieces[0].attributes);target.markModified();
 changeSet.addModified(target.id,target,before,snapshotEntityState(target));
 for(const ent of next){addGenerated(document,ent);created.push(ent);changeSet.addAdded(ent);}
}
