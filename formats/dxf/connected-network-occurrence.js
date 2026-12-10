// Explicit, rigid translation of a complete connected engineering network.
// Only known route-only spans and physically resolved authored tangent elbows.
import {rotationTransform} from '../../core/engineering/network-rigid-transform.js';
export const networkMapping=Object.freeze(['@connected-network','GLBPCF_CONNECTED_NETWORK','connected-network']);
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const only=(o,keys)=>Object.keys(o||{}).every(k=>keys.includes(k));
const near=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=1e-6;
const scalar=v=>v==null||['string','number','boolean'].includes(typeof v);
function resolvedElbow(e,route,index){
 if(!only(e,['id','type','anchor','lastPoint','payload','ports'])||e.type!=='ELBOW'||e.anchor!==null||!finite(e.lastPoint)||!only(e.lastPoint,['x','y','z']))return false;
 if(!only(e.ports,['runIn','runOut','center'])||!e.ports)return false;
 const {runIn,runOut,center}=e.ports,a=index.get(runIn),b=index.get(runOut),c=index.get(center),p=e.payload;
 if(!a||!b||!c||new Set([runIn,runOut,center]).size!==3||!near(c,e.lastPoint)||!p||p.routeId!==route.id||p.id!==e.id||p.component!=='ELBOW')return false;
 // Payload may contain source provenance objects, but no unknown spatial
 // fields: translation is only defined for the authored corner point.
 if(Object.entries(p).some(([k,v])=>!scalar(v)&&!['catalogueFieldSources'].includes(k)))return false;
 const u=[a.x-c.x,a.y-c.y,a.z-c.z],v=[b.x-c.x,b.y-c.y,b.z-c.z],l=Math.hypot(...u),r=Math.hypot(...v),angle=Math.acos(Math.max(-1,Math.min(1,-u.reduce((s,x,i)=>s+x*v[i],0)/(l*r))));
 const t=p.centerToEnd,R=p.radiusMm;
 if(![angle,t,R,p.angle,p.odMm].every(Number.isFinite)||!(t>0&&R>p.odMm/2&&p.odMm>0&&angle>1e-6&&angle<Math.PI-1e-6)||Math.abs(l-t)>1e-6||Math.abs(r-t)>1e-6||Math.abs(t-R*Math.tan(angle/2))>1e-6||Math.abs(p.angle-angle*180/Math.PI)>1e-4)return false;
 return true;
}
export function eligibleConnectedNetwork(model){
 const routes=model?.routes||[],links=model?.connections||[];
 if(routes.length<2||!links.length||model.reference||model.components?.length||model.guides?.length||!only(model,['routes','connections','components','guides','specifications','materials','reference']))return false;
 const nodes=new Map(),graph=new Map(),key=(r,n)=>JSON.stringify([r,n]),edge=(a,b)=>{graph.get(a).add(b);graph.get(b).add(a);};
 for(const r of routes){
  if(!only(r,['id','contractVersion','nodes','segments','spec','specTemplateId','engineering','convertedBendNodes','convertedTeeNodes'])||r.convertedTeeNodes?.length||!r.segments?.length||!r.nodes?.length||nodes.has(r.id))return false;
  const index=new Map(),segmentIds=new Set(),fittingIds=new Set(),centers=new Set(),incidence=new Map(),ports=new Set();
  for(const n of r.nodes){if(!only(n,['id','x','y','z'])||!finite(n)||index.has(n.id))return false;index.set(n.id,n);graph.set(key(r.id,n.id),new Set());}
  for(const s of r.segments){if(!only(s,['id','from','to','kind','orientation'])||s.kind!=='PIPE'||!index.has(s.from)||!index.has(s.to)||s.from===s.to||segmentIds.has(s.id))return false;segmentIds.add(s.id);for(const n of [s.from,s.to])incidence.set(n,(incidence.get(n)||0)+1);edge(key(r.id,s.from),key(r.id,s.to));}
  for(const e of r.engineering||[]){if(fittingIds.has(e.id)||!resolvedElbow(e,r,index)||centers.has(e.ports.center))return false;if(incidence.get(e.ports.runIn)!==1||incidence.get(e.ports.runOut)!==1||incidence.has(e.ports.center)||[e.ports.runIn,e.ports.runOut,e.ports.center].some(n=>ports.has(n)))return false;for(const n of Object.values(e.ports))ports.add(n);fittingIds.add(e.id);centers.add(e.ports.center);edge(key(r.id,e.ports.runIn),key(r.id,e.ports.center));edge(key(r.id,e.ports.center),key(r.id,e.ports.runOut));}
  if((r.convertedBendNodes||[]).length!==centers.size||(r.convertedBendNodes||[]).some(n=>!centers.has(n)))return false;
  nodes.set(r.id,index);
 }
 for(const l of links){
  if(!only(l,['id','a','b'])||!only(l.a,['routeId','nodeId'])||!only(l.b,['routeId','nodeId']))return false;
  const a=nodes.get(l.a?.routeId)?.get(l.a?.nodeId),b=nodes.get(l.b?.routeId)?.get(l.b?.nodeId);
  if(!a||!b||a.x!==b.x||a.y!==b.y||a.z!==b.z)return false;
  edge(key(l.a.routeId,l.a.nodeId),key(l.b.routeId,l.b.nodeId));
 }
 const first=graph.keys().next().value,seen=new Set([first]),q=[first];
 for(let i=0;i<q.length;i++)for(const n of graph.get(q[i]))if(!seen.has(n)){seen.add(n);q.push(n);}
 return seen.size===graph.size;
}
export function translateConnectedNetwork(project,delta,rotation=0){
 if(!finite(delta)||!Number.isFinite(rotation)||!eligibleConnectedNetwork(project.model))throw Error('Connected network translation is not authorized for this model');
 const transform=rotation%360?rotationTransform({x:0,y:0,z:0},'Z',rotation%360):null;
 const point=p=>{const q=transform?transform.point(p):p,n={...p,x:q.x+delta.x,y:q.y+delta.y,z:q.z+delta.z};if(!finite(n))throw Error('Translated network coordinate is not finite');return n;};
 const routes=project.model.routes.map(r=>({...r,nodes:r.nodes.map(point),...(r.engineering?{engineering:r.engineering.map(e=>({...e,lastPoint:point(e.lastPoint)}))}:{})}));
 return {...project,model:{...project.model,routes}};
}
