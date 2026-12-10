// A rigid translation of an explicitly connected, unconstrained, route-only
// network preserves all node-to-node geometry. No inference from coincidence.
export const networkMapping=Object.freeze(['@connected-network','GLBPCF_CONNECTED_NETWORK','connected-network']);
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const only=(o,keys)=>Object.keys(o||{}).every(k=>keys.includes(k));
export function eligibleConnectedNetwork(model){
 const routes=model?.routes||[],links=model?.connections||[];
 if(routes.length<2||!links.length||model.reference||model.components?.length||model.guides?.length||!only(model,['routes','connections','components','guides','specifications','materials','reference']))return false;
 const nodes=new Map(),neighbors=new Map();
 for(const r of routes){
  if(!only(r,['id','contractVersion','nodes','segments','spec','specTemplateId','engineering','convertedBendNodes','convertedTeeNodes'])||r.engineering?.length||r.convertedBendNodes?.length||r.convertedTeeNodes?.length||!r.segments?.length||!r.nodes?.length||nodes.has(r.id))return false;
  const index=new Map();
  for(const n of r.nodes){if(!only(n,['id','x','y','z'])||!finite(n)||index.has(n.id))return false;index.set(n.id,n);}
  for(const s of r.segments){if(!only(s,['id','from','to','kind','orientation'])||s.kind!=='PIPE'||!index.has(s.from)||!index.has(s.to)||s.from===s.to)return false;}
  nodes.set(r.id,index);neighbors.set(r.id,new Set());
 }
 for(const l of links){
  if(!only(l,['id','a','b'])||!only(l.a,['routeId','nodeId'])||!only(l.b,['routeId','nodeId']))return false;
  const a=nodes.get(l.a?.routeId)?.get(l.a?.nodeId),b=nodes.get(l.b?.routeId)?.get(l.b?.nodeId);
  if(!a||!b||a.x!==b.x||a.y!==b.y||a.z!==b.z)return false;
  neighbors.get(l.a.routeId).add(l.b.routeId);neighbors.get(l.b.routeId).add(l.a.routeId);
 }
 const seen=new Set([routes[0].id]),q=[routes[0].id];for(let i=0;i<q.length;i++)for(const n of neighbors.get(q[i]))if(!seen.has(n)){seen.add(n);q.push(n);}
 return seen.size===routes.length;
}
export function translateConnectedNetwork(project,delta){
 if(!finite(delta)||!eligibleConnectedNetwork(project.model))throw Error('Connected network translation is not authorized for this model');
 const routes=project.model.routes.map(r=>({...r,nodes:r.nodes.map(n=>{
  const p={...n,x:n.x+delta.x,y:n.y+delta.y,z:n.z+delta.z};if(!finite(p))throw Error('Translated network coordinate is not finite');return p;
 })}));
 return {...project,model:{...project.model,routes}};
}
