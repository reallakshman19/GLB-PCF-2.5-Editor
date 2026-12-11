import {applyCatalogueClassRule} from './catalogue-class-rules.js';
import {authoredNozzleFrame} from './authored-nozzle.js';
import {routeDependencies,routeNode,routeSegment} from './route-dependencies.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {fittingRefs} from './legacy-fitting-ports.js';
import {routeRecords,connectionRecords,componentRecords} from './network-record-index.js';

const EPS=1e-6,DIR=1e-8;
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const add=(a,b,k=1)=>({x:a.x+k*b.x,y:a.y+k*b.y,z:a.z+k*b.z});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const length=a=>Math.hypot(a.x,a.y,a.z);
const xyz=a=>({x:a.x,y:a.y,z:a.z});
const sameRef=(a,b)=>a?.routeId===b.routeId&&a?.nodeId===b.nodeId;
const fixed=n=>n.fixed===true||n.locked===true;
function terminal(model,ref,{allowProvisional=false}={}){
 const route=routeRecords(model.routes).get(ref.routeId);
 if(!route)throw Error('Selected route no longer exists');
 const d=routeDependencies(route),p=routeNode(route,ref.nodeId,d),incident=d.incident.get(ref.nodeId)||[];
 if(!p||incident.length!==1)throw Error('Choose an unambiguous pipe terminal');
 if((d.byNode.get(p.id)||[]).length||connectionRecords(model.connections).get(route.id)?.some(l=>sameRef(l.a,ref)||sameRef(l.b,ref))||componentRecords(model.components).bound.get(route.id)?.some(c=>fittingRefs(c).some(r=>sameRef(r,ref))))throw Error('Selected terminal already has a physical or explicit connection; use connected editing');
 const segment=routeSegment(route,incident[0],d),other=segment&&routeNode(route,segment.from===p.id?segment.to:segment.from,d);
 if(!segment||segment.kind&&segment.kind!=='PIPE'||!other||![p,other].every(n=>[n.x,n.y,n.z].every(Number.isFinite)))throw Error('Terminal requires a finite authored pipe span');
 if(!allowProvisional&&[p,other].some(n=>n.elevationBasis==='UNRESOLVED'))throw Error('Resolve both terminal elevations before connecting a physical route');
 const l=length(sub(p,other));if(l<=EPS)throw Error('Terminal pipe is too short to establish direction');
 return {route,segment,p,other,l,axis:add({x:0,y:0,z:0},sub(p,other),1/l),spec:effectivePipeSpecification(route,segment)};
}
export function terminalFrame(model,ref,options){return terminal(model,ref,options);}
function matchingSpec(a,b){
 if(!(a.odMm>0&&b.odMm>0)||Math.abs(a.odMm-b.odMm)>EPS)throw Error('Terminal outside diameters are missing or different; resolve size or insert a reducer');
 if(a.size!=null&&b.size!=null&&String(a.size)!==String(b.size))throw Error('Nominal terminal sizes differ; use the reducer workflow');
 if(a.wallThicknessMm!=null&&b.wallThicknessMm!=null&&Math.abs(a.wallThicknessMm-b.wallThicknessMm)>EPS)throw Error('Terminal walls differ; specify the transition explicitly');
 return a.wallThicknessMm==null||b.wallThicknessMm==null?['Terminal wall thickness is unresolved; connection is geometric, not a qualified weld']: [];
}
// The two selected authored terminals remain fixed in world XYZ. The source
// straight span may be shortened only at its free end by the existing elbow
// takeout engine. No nearest-point connection or nozzle direction is inferred.
export function planTerminalRoute(model,{a,b,nozzleId,offsetAngle,leadMm}){
 if(!nozzleId&&(!b||a.routeId===b.routeId))throw Error('Choose terminals on two different authored routes');
 const start=terminal(model,a),end=nozzleId?authoredNozzleFrame((model.components||[]).find(c=>c.id===nozzleId)):terminal(model,b),warnings=matchingSpec(start.spec,end.spec);
 const u=start.axis,v=add({x:0,y:0,z:0},end.axis,-1),w=sub(end.p,start.p),gap=length(w),c=dot(u,v),axial=dot(w,u);
 const angle=Number(offsetAngle);
 const lead=leadMm==null||String(leadMm).trim()===''?0:Number(leadMm);
 if(!Number.isFinite(lead)||lead<0)throw Error('Enter a nonnegative inlet lead length');
 const steps=[];
 const step=(point,bendAngle=null)=>steps.push({point:xyz(point),bendAngle});
 if(c>1-DIR){
  const perpendicular=sub(w,add({x:0,y:0,z:0},u,axial)),offset=length(perpendicular);
  if(offset<=EPS){
   if(axial<-EPS)throw Error('Destination lies behind the inlet terminal');
   if(gap>EPS)step(end.p);
   return {start,end,steps,warnings,kind:gap>EPS?'straight':'coincident'};
  }
  if(![45,90].includes(angle))throw Error('Choose a 45° or 90° parallel offset');
  const advance=angle===90?0:offset;
  if(axial-lead-advance<=EPS)throw Error('Insufficient axial run for the chosen offset; try 90° or reduce the inlet lead');
  if(lead<=EPS&&(fixed(start.p)||fixed(start.segment)||start.segment.to!==start.p.id))throw Error('Enter a positive inlet lead to retain the fixed or reverse-oriented inlet terminal');
  const corner=add(start.p,u,lead);
  if(lead>EPS)step(corner);
  step(add(add(corner,u,advance),perpendicular),angle);
  step(end.p,angle);
  return {start,end,steps,warnings,kind:'parallel-offset'};
 }
 if(c<-1+DIR)throw Error('Opposing travel directions need an explicit return loop');
 const t=(dot(w,u)-c*dot(w,v))/(1-c*c),s=(dot(w,v)-c*dot(w,u))/(1-c*c),corner=add(start.p,u,t);
 if(t<=EPS||s<=EPS||length(sub(add(corner,v,s),end.p))>EPS)throw Error('Terminal axes have no forward coplanar intersection; use manual waypoints');
 const measured=Math.acos(Math.max(-1,Math.min(1,c)))*180/Math.PI;
 const bendAngle=[45,90].find(k=>Math.abs(k-measured)<1e-4);
 if(!bendAngle)throw Error('Intersecting axes require a non-45°/90° fitting; use the manual catalogue workflow');
 step(corner);step(end.p,bendAngle);
 return {start,end,steps,warnings,kind:'single-elbow'};
}
export function terminalRouteClassPlan(plan,{subtype='',endType='',rating=''}={}){
 const values={...plan.start.route.spec,...plan.start.segment.properties},angles=[...new Set(plan.steps.map(s=>s.bendAngle).filter(Boolean))],warnings=[];
 const queries=angles.map(angle=>{const query={component:'ELBOW',subtype,endType,rating:rating||values.rating||'',size:values.size||'',schedule:values.schedule||'',angle},explicit=Object.fromEntries(Object.entries({subtype,endType,rating,schedule:values.schedule}).filter(([,v])=>v!==null&&v!==undefined&&v!=='')),result=applyCatalogueClassRule(plan.start.route.specBase??plan.start.route.spec??{},query,explicit);warnings.push(...result.warnings.map(w=>angle+'°: '+w));return result.fields;});
 return {queries,warnings};
}
export function terminalRouteQueries(plan,options){return terminalRouteClassPlan(plan,options).queries;}
export function describeTerminalPlan(plan){
 let prior=plan.start.p,total=0;
 for(const s of plan.steps){total+=length(sub(s.point,prior));prior=s.point;}
 return plan.kind+' · '+plan.steps.filter(s=>s.bendAngle).length+' elbow(s) · '+total.toFixed(3)+' mm theoretical centreline · destination retained at authored XYZ';
}
