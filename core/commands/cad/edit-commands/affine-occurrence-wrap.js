import {affinePoint,affineMetrics,multiplyAffine,ocsAffine,scaleAffine} from '../../../../geometry/cad/affine3d.js';
import {polylineHasWidth} from '../../../../geometry/cad/polyline-affine.js';
import {DxfEntity} from '../../../../formats/dxf/model/dxf-entity.js';
import {DxfBlock} from '../../../../formats/dxf/model/dxf-block.js';
import {cloneNativeValue} from '../change-set.js';
import {validateRemoval} from '../native-reference-validation.js';
import {attachBlockDefinition} from './generated-entity.js';
const zero={x:0,y:0,z:0};
/** A nested native INSERT is an exact affine composition, unlike changing
 * polyline width or text height in a sheared plane. Preserve original geometry.
 */
export function requiresAffineOccurrence(entity,m){
 const g=entity.geometry||{},plane=multiplyAffine(m,ocsAffine(g.extrusion));
 if(['LWPOLYLINE','POLYLINE'].includes(entity.type)&&!(entity.attributes?.flags& (8|16|64)))return (polylineHasWidth(g)||entity.type==='POLYLINE'&&g.vertices?.some(v=>v.bulge))&&!affineMetrics(plane).similarity;
 if(['TEXT','MTEXT','INSERT','ATTDEF'].includes(entity.type)&&g.extrusion&&(g.extrusion.x||g.extrusion.y||g.extrusion.z!==1))return true;
 if(entity.type==='DIMENSION')return Boolean(entity.attributes?.blockName)&&(!affineMetrics(m).similarity||m[0]!==m[10]);
 if(['TEXT','MTEXT','INSERT','ATTDEF'].includes(entity.type))return !affineMetrics(m).similarity||!affineMetrics(plane).similarity;
 return false;
}
export function validateAffineOccurrence(entity,document){
 // Existing external-reference closure policy: converting entity type must not strand associations.
 validateRemoval(document,[entity]);
 for(const e of [entity,...(entity.attributes?.attribs||[]),...(entity.attributes?.subEntities||[])]){
  if(e.source?.rawTags?.some(t=>[102,340,350,360,1005].includes(t.code)))throw Error('Affine wrapping requires explicit application-reference ownership relocation');
 }
 if(entity.attributes?.subEntities?.length&&entity.type!=='POLYLINE')throw Error('Unsupported compound affine payload');

}
export function wrapScaledOccurrence(entity,document,base,sx,sy,sz,changeSet){
 validateAffineOccurrence(entity,document);
 let name='CAD_AFFINE_'+entity.handle,number=1;
 while(document.getBlock(name))name='CAD_AFFINE_'+entity.handle+'_'+number++;
 const child=new DxfEntity({type:entity.type,layerId:'0',geometry:cloneNativeValue(entity.geometry),attributes:cloneNativeValue(entity.attributes),style:{colorIndex:0,colorMode:'BYBLOCK',lineType:'BYBLOCK',lineTypeMode:'BYBLOCK',lineWeight:-2,lineWeightMode:'BYBLOCK'},state:{generated:true,modified:true}});
 // The original source payload belongs to the child, not the replacement root.
 // Untouched native group values (including unknown geometry fields) are preserved.
 if(entity.source?.rawTags?.length&&!entity.source.affinePayloadRelocated){
  if(!entity.state.modified)child.source.affineNativePayload=entity.source.rawTags.slice();
  else child.source.copiedRawTags=entity.source.rawTags.slice();
 }
 child.source.affineInheritStyle=true;
 // New inner ownership closure: original root identity is retained, children receive fresh handles.
 // Source sequence spans are not copied to the generated definition.
 for(const key of ['attribs','subEntities']){
  if(!entity.attributes?.[key]?.length)continue;
  child.attributes[key]=entity.attributes[key].map(old=>{
   const e=new DxfEntity({type:old.type,layerId:old.layerId,geometry:cloneNativeValue(old.geometry),attributes:cloneNativeValue(old.attributes),style:cloneNativeValue(old.style),state:{generated:true,modified:true}});
   if(old.source?.rawTags?.length){
    if(!old.state.modified)e.source.affineNativePayload=old.source.rawTags.slice();
    else e.source.copiedRawTags=old.source.rawTags.slice();
   }
   if(old.source?.affineNativePayload?.length)e.source.affineNativePayload=old.source.affineNativePayload.slice();
   return e;
  });
 }
 if(child.attributes.attribs?.length||child.attributes.subEntities?.length){
  child.source.seqendHandle=document.handles.allocate();
  child.source.affineSequencePayload=(entity.source.affineSequencePayload||entity.source.seqendRawTags||[]).slice();
 }
 const block=new DxfBlock({name,basePoint:zero,entities:[child]});
 attachBlockDefinition(document,block);
 for(const old of [...(entity.attributes.attribs||[]),...(entity.attributes.subEntities||[])])document.entityIndex.delete(old.id);
 entity.type='INSERT';entity.geometry={insertionPoint:affinePoint(zero,scaleAffine(base,sx,sy,sz)),scale:{x:sx,y:sy,z:sz},rotation:0,extrusion:{x:0,y:0,z:1}};
 entity.attributes={blockName:name,rows:1,columns:1,rowSpacing:0,columnSpacing:0,attribs:[]};
 entity.source.affinePayloadRelocated=true;
 // Retain sequenceSpan as the original replacement range, not as a live SEQEND.
 delete entity.source.seqendHandle;delete entity.source.seqendRawTags;
 changeSet.addResource('block',name);
 return block;
}
