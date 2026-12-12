// Read-only route candidate screening. A capsule envelope is conservative
// for a straight pipe; it is NOT a physical fitting collision calculation.
import {SegmentSpatialIndex} from './segment-spatial-index.js';
import {segmentDistanceSquared} from './mesh-clearance.js';
import {physicalGeometryFields} from './physical-dimensions.js';
import {catalogueRouteTakeouts} from './catalogue-route-plan.js';
import {expandOrthogonalWaypoints} from '../../editor/orthogonal-waypoints.js';
const axes=['XYZ','XZY','YXZ','YZX','ZXY','ZYX'],xyz=p=>[p.x,p.y,p.z],same=(a,b)=>a&&b&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=1e-6;
const cache=new WeakMap();
export function pipeRadius(route,s){const v=physicalGeometryFields({...route.spec,...s.properties,custom:{...route.spec?.custom,...s.properties?.custom}}).odMm;return v>0?v/2:null;}
export function rerouteObstacleIndex(model){
 if(cache.has(model))return cache.get(model);
 const index=new SegmentSpatialIndex(),meta=new Map();let maxRadius=0,unknown=0,fittings=0;
 for(const route of model.routes||[]){const nodes=new Map(route.nodes.map(n=>[n.id,n]));
  fittings+=(route.engineering||[]).filter(e=>e.type!=='SUPPORT').length;
  for(const s of route.segments){if(s.kind&&s.kind!=='PIPE'){fittings++;continue;}const a=nodes.get(s.from),b=nodes.get(s.to),radius=pipeRadius(route,s);
   if(!a||!b||radius===null){unknown++;continue;}maxRadius=Math.max(maxRadius,radius);index.upsertSegment({routeId:route.id,segmentId:s.id,a,b});meta.set(index.key(route.id,s.id),{radius,from:s.from,to:s.to});}
 }
 fittings+=(model.components||[]).length;
 const result={index,meta,maxRadius,unknown,fittings};cache.set(model,result);return result;
}
function mate(model,context,obstacle,nodeId,info){
 const routeId=context.route.id;
 if(obstacle.routeId===routeId&&[info.from,info.to].includes(nodeId))return true;
 return (model.connections||[]).some(l=>[[l.a,l.b],[l.b,l.a]].some(([a,b])=>a?.routeId===routeId&&a.nodeId===nodeId&&b?.routeId===obstacle.routeId&&[info.from,info.to].includes(b.nodeId)));
}
export function screenRerouteClearance(model,context,points,clearanceMm,elbows={}){
 if(!Number.isFinite(clearanceMm)||clearanceMm<0)throw Error('Enter explicit nonnegative clearance in mm');
 const {route,segment,nodes}=context,chain=[nodes[0],...points,nodes[1]],radius=pipeRadius(route,segment),{index,meta,maxRadius,unknown,fittings}=rerouteObstacleIndex(model);
 const spec=physicalGeometryFields({...route.spec,...segment.properties,custom:{...route.spec?.custom,...segment.properties?.custom}}),size=segment.properties?.size??route.spec?.size,plan=catalogueRouteTakeouts({...spec,size},chain,elbows),hits=[],mating=new Set();
 let length=0,minimum=null,checked=0;
 for(let i=0;i<chain.length-1;i++){const a=chain[i],b=chain[i+1];length+=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);if(radius===null)continue;
  for(const o of index.envelopeCandidates(a,b,radius+maxRadius+clearanceMm)){
   if(o.routeId===route.id&&o.segmentId===segment.id)continue;
   const key=index.key(o.routeId,o.segmentId),v=meta.get(key);
   const endpoint=i===0?nodes[0]:null,end=i===chain.length-2?nodes[1]:null;
   // Expected mating contacts are separately disclosed; other encounters
   // with the same connected pipe on later spans are still screened.
   const matching=[endpoint,end].filter(Boolean).some(n=>{if(!mate(model,context,o,n.id,v))return false;const other=same(n,o.a)?o.b:same(n,o.b)?o.a:null;if(!other)return false;const out=same(n,a)?b:a;return (out.x-n.x)*(other.x-n.x)+(out.y-n.y)*(other.y-n.y)+(out.z-n.z)*(other.z-n.z)<=0;});
   const gap=Math.sqrt(segmentDistanceSquared(xyz(a),xyz(b),xyz(o.a),xyz(o.b)))-radius-v.radius;
   checked++;if(matching){mating.add(key);continue;}minimum=minimum===null?gap:Math.min(minimum,gap);
   if(gap<clearanceMm-1e-6)hits.push({span:i,routeId:o.routeId,segmentId:o.segmentId,gapMm:gap});
  }
  // Nonadjacent spans can cross one another in a replacement chain.
  for(let j=0;j<i-1;j++){const gap=Math.sqrt(segmentDistanceSquared(xyz(a),xyz(b),xyz(chain[j]),xyz(chain[j+1])))-2*radius;checked++;minimum=minimum===null?gap:Math.min(minimum,gap);if(gap<clearanceMm-1e-6)hits.push({span:i,selfSpan:j,gapMm:gap});}
 }
 const unknownPipe=radius===null,unresolvedCorners=plan.corners.filter(c=>c.angle>1e-4&&(!plan.chosen.has(c.index)||plan.conflicts.has(c.index))).length;
 return {length,minimumGapMm:minimum,hits,checked,unknownPipe,unknownObstacles:unknown,unassessedFittings:fittings,unassessedSupports:(model.routes||[]).reduce((s,r)=>s+(r.engineering||[]).filter(e=>e.type==='SUPPORT').length,0),matingContacts:mating.size,unresolvedCorners,takeoutWarnings:plan.warnings,clearanceMm};
}
export function compareRerouteOrders(model,context,waypoints,clearanceMm,elbows={}){
 const [a,b]=context.nodes,results=[];
 for(const order of axes){const points=expandOrthogonalWaypoints(a,b,waypoints,order);if(!points.length)continue;const screen=screenRerouteClearance(model,context,points,clearanceMm,elbows);results.push({order,points,...screen});}
 return results.sort((a,b)=>a.hits.length-b.hits.length||a.unresolvedCorners-b.unresolvedCorners||a.length-b.length||a.order.localeCompare(b.order));
}
export function clearanceSummary(r){
 return [r.unknownPipe?'Host OD unresolved; no pipe clearance conclusion':r.hits.length+' pipe-envelope conflicts at '+r.clearanceMm+' mm requested clearance',r.unknownObstacles+' unknown pipe envelopes',r.unassessedFittings+' fitting/inline envelopes and '+r.unassessedSupports+' hosted supports not assessed',r.matingContacts+' expected mating contacts excluded',r.unresolvedCorners+' unresolved corners',...r.takeoutWarnings,'Straight centerline capsule screen only; elbow/valve/flange/support solid clearance and fabrication not certified'];
}
