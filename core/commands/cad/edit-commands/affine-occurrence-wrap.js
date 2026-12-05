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
 if(entity.type==='LWPOLYLINE')return polylineHasWidth(g)&&!affineMetrics(plane).similarity;
 if(['TEXT','MTEXT','INSERT','ATTDEF'].includes(entity.type))return !affineMetrics(m).similarity||!affineMetrics(plane).similarity;
 return false;
}
export function validateAffineOccurrence(entity,document){
 // Existing external-reference closure policy: converting entity type must not strand associations.
 validateRemoval(document,[entity]);
 if(entity.attributes?.attribs?.length||entity.attributes?.subEntities?.length)throw Error('Compound affine wrapping needs ownership relocation');
 if(entity.source?.rawTags?.some(t=>[102,340,350,360,1005].includes(t.code)))throw Error('Affine wrapping requires explicit application-reference ownership relocation');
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
 const block=new DxfBlock({name,basePoint:zero,entities:[child]});
 attachBlockDefinition(document,block);
 entity.type='INSERT';entity.geometry={insertionPoint:affinePoint(zero,scaleAffine(base,sx,sy,sz)),scale:{x:sx,y:sy,z:sz},rotation:0,extrusion:{x:0,y:0,z:1}};
 entity.attributes={blockName:name,rows:1,columns:1,rowSpacing:0,columnSpacing:0,attribs:[]};
 entity.source.affinePayloadRelocated=true;
 changeSet.addResource('block',name);
 return block;
}
