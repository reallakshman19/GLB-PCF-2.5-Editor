import {reconstructContours,contourSegmentEntity} from '../../geometry/cad-contours.js';
import {conicBasis} from '../../../geometry/cad/affine3d.js';
import {snapshotEntityState,restoreEntityState,cloneNativeValue} from './change-set.js';
const key=h=>String(h??'').trim().toUpperCase();
const supported=new Set(['LINE','ARC','CIRCLE','ELLIPSE','SPLINE','LWPOLYLINE','POLYLINE']);
const refs=e=>(e.geometry?.boundaries||[]).flatMap(b=>b.sourceHandles||[]);
export function captureAssociatedHatches(doc,ids){
 const wanted=new Set(ids),handles=new Map(doc.entities.filter(e=>wanted.has(e.id)&&e.handle).map(e=>[key(e.handle),e.id]));
 if(!handles.size)return [];
 return doc.entities.filter(e=>e.type==='HATCH'&&e.attributes.associative&&!e.attributes.hatchPayloadError&&!e.state.deleted)
 .map(entity=>({entity,sourceIds:refs(entity).map(h=>handles.get(key(h))).filter(Boolean)}))
 .filter(c=>c.sourceIds.length).map(c=>({...c,before:snapshotEntityState(c.entity)}));
}
function edge(s){
 const e=contourSegmentEntity(s),g=e.geometry;
 if(e.type==='LINE')return {type:1,start:{...s.p1},end:{...s.p2}};
 if(e.type==='SPLINE'){
  const reverse=Boolean(s.reversed),lo=g.knots[0],hi=g.knots.at(-1);
  const orient=a=>cloneNativeValue(reverse?[...a].reverse():a);
  return {type:4,degree:g.degree,rational:Boolean(g.weights?.length),periodic:false,controlPoints:orient(g.controlPoints),knots:reverse?[...g.knots].reverse().map(k=>lo+hi-k):[...g.knots],weights:orient(g.weights||[]),fitPoints:[]};
 }
 const b=conicBasis(e),ccw=e.type==='ARC'?s.bulge>=0:!s.reversed,r=e.type==='ELLIPSE'?g.ratio:1;
 const angle=t=>Math.atan2(r*Math.sin(t),Math.cos(t))*180/Math.PI,a=angle(b.start),z=Math.abs(b.sweep)>=2*Math.PI-1e-10?a+360:angle(b.start+b.sweep);
 return {type:e.type==='ELLIPSE'?3:2,center:{...b.center},...(e.type==='ELLIPSE'?{majorAxis:{...g.majorAxis},ratio:r}:{radius:g.radius}),startAngle:ccw?a:360-z,endAngle:ccw?z:360-a,ccw};
}
export function reconcileAssociatedHatches(doc,captures,changes,tolerance=1e-6){
 if(!captures.length)return [];
 const affected=new Set(changes.affectedIds),live=new Map(doc.entities.filter(e=>!e.state.deleted&&e.handle).map(e=>[key(e.handle),e])),done=[];
 for(const c of captures){
  const e=c.entity;if(!c.sourceIds.some(id=>affected.has(id))||!doc.entities.includes(e)||e.state.deleted)continue;
  if(!e.attributes.associative)continue; // explicit hatch transforms own their detach policy
  try{
   const n=e.geometry.extrusion||e.attributes.extrusion;
   if(n&&(Math.abs(n.x??0)>1e-10||Math.abs(n.y??0)>1e-10||Math.abs((n.z??1)-1)>1e-10))throw Error('Tilted boundary reconciliation unavailable');
   let elevation=null;
   const next=e.geometry.boundaries.map(b=>{
    if(!b.sourceHandles?.length)throw Error('Mixed linked and unlinked paths');
    const sources=b.sourceHandles.map(h=>live.get(key(h)));
    if(sources.some(x=>!x||!supported.has(x.type)))throw Error('Missing or unsupported linked boundary');
    const r=reconstructContours(sources,tolerance);
    if(!r.complete||r.loops.length!==1)throw Error('Linked boundary is not one closed planar contour');
    const loop=r.loops[0];if(elevation!==null&&Math.abs(elevation-loop.elevation)>tolerance)throw Error('Linked paths have different planes');
    elevation=loop.elevation;
    const common={closed:true,sourceHandles:[...b.sourceHandles]};
    return loop.segments.every(s=>!s.native)?{...common,kind:'polyline',flags:b.flags|2,hasBulge:loop.vertices.some(p=>p.bulge),points:loop.vertices.map(p=>({...p}))}:{...common,kind:'edges',flags:b.flags&~2,edges:loop.segments.map(edge)};
   });
   e.geometry.boundaries=next;e.geometry.elevation=elevation??e.geometry.elevation;
   delete e.source.associationNotice;
  }catch(err){
   e.geometry.boundaries=e.geometry.boundaries.map(b=>({...b,sourceHandles:[]}));
   e.attributes.associative=false;e.source.associationNotice=err.message;
   changes.addDiagnostic({code:'HATCH_ASSOCIATION_DETACHED',entityId:e.id,message:err.message});
  }
  e.state.modified=true;changes.addModified(e.id,e);done.push(c);
 }
 return done;
}
export function restoreAssociatedHatches(doc,captures,changes){
 for(const c of captures||[]){const e=doc.getEntity(c.entity.id);if(e){restoreEntityState(e,c.before,doc);changes.addModified(e.id,e);}}
}
