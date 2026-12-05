import {collectOccurrences,occurrenceIdentity} from '../../formats/dxf/render/dxf-occurrence.js';
import {affinePoint,multiplyAffine,ocsAffine,conicBasis,conicPoint,transformConic} from '../../geometry/cad/affine3d.js';
import {bulgeArc} from '../../geometry/cad/native-curves.js';
import {contourSegments} from './cad-contours.js';
const TAU=2*Math.PI,wrap=t=>((t%TAU)+TAU)%TAU;
const annotations=new Set(['TEXT','MTEXT','ATTRIB','ATTDEF','DIMENSION','LEADER','MLEADER','POINT']);
/** Convert an affine image to the horizontal world plane used by section analysis.
 * Reflections can reverse orientation without changing the physical curve.
 */
function horizontalConic(e,m){
 const out=transformConic(e,m),b=conicBasis(out),g=out.geometry;
 const z=b.n.z;if(Math.abs(b.n.x)>1e-9||Math.abs(b.n.y)>1e-9||Math.abs(Math.abs(z)-1)>1e-9)throw Error('tilted-section-occurrence');
 if(z>0)return out;
 const full=b.sweep>=TAU-1e-10,normal={x:0,y:0,z:1};
 if(out.type==='ELLIPSE')return {type:'ELLIPSE',geometry:{...g,extrusion:normal,startParam:full?0:wrap(-b.start-b.sweep),endParam:full?TAU:wrap(-b.start)}};
 const a=conicPoint(b,b.start+b.sweep),c=b.center,t=wrap(Math.atan2(a.y-c.y,a.x-c.x));
 return {type:out.type,geometry:{...g,center:c,extrusion:normal,...(out.type==='ARC'?{startAngle:t*180/Math.PI,endAngle:wrap(t+b.sweep)*180/Math.PI}:{})}};
}
export function sectionOccurrenceGeometry(e,m){
 const g=e.geometry||{},world=q=>affinePoint(q,m);
 if(['CIRCLE','ARC','ELLIPSE'].includes(e.type))return [horizontalConic(e,m)];
 if(e.type==='LINE')return [{type:'LINE',geometry:{...g,start:world(g.start),end:world(g.end)}}];
 if(e.type==='SPLINE')return [{type:'SPLINE',geometry:{...g,controlPoints:(g.controlPoints||[]).map(world),fitPoints:(g.fitPoints||[]).map(world)},attributes:e.attributes}];
 if(['LWPOLYLINE','POLYLINE'].includes(e.type)){
  if(g.is3D||(e.attributes?.flags&(8|16|64)))throw Error('unsupported-section-polyline');
  const plane=multiplyAffine(m,ocsAffine(g.extrusion)),local={...e,geometry:{...g,extrusion:undefined}};
  const segments=contourSegments(local);
  if(!segments.length)throw Error('empty-section-polyline');
  return segments.map(s=>{
   if(!s.bulge)return {type:'LINE',geometry:{start:affinePoint(s.p1,plane),end:affinePoint(s.p2,plane)}};
   const a=bulgeArc(s.p1,s.p2,s.bulge),start=a.startAngle,end=start+a.sweep;
   return horizontalConic({type:'ARC',geometry:{center:a.center,radius:a.radius,startAngle:(a.sweep>0?start:end)*180/Math.PI,endAngle:(a.sweep>0?end:start)*180/Math.PI}},plane);
  });
 }
 throw Error('unsupported-section-boundary');
}
/** Read-only projection of selected block occurrences, with source/instance lineage. */
export function sectionOccurrenceBoundaries(entities,doc){
 const inventory=collectOccurrences(entities,doc),boundaries=[],lineage=[],excluded=[],issues=inventory.issues.map(i=>({code:'unresolved-section-occurrence',...i}));
 for(const row of inventory.rows){
  const {entity:e,root,context,matrix,role}=row;
  if(role==='source'){boundaries.push(e);continue;}
  const identity=occurrenceIdentity(e,context),info={rootEntityId:root.id,leafEntityId:e.id,instancePath:identity.occurrence.instancePath};
  if(annotations.has(e.type)){excluded.push({...info,type:e.type});continue;}
  try{
   const pieces=sectionOccurrenceGeometry(e,matrix);
   pieces.forEach((piece,index)=>{const id=identity.id+':section:'+index;boundaries.push({...piece,id,attributes:piece.attributes??e.attributes,state:{}});lineage.push({...info,id,type:piece.type});});
  }catch(err){issues.push({code:'unsupported-section-occurrence',...info,type:e.type,reason:err.message});}
 }
 return {boundaries,lineage,excluded,issues};
}
