import {fittingRefs} from './legacy-fitting-ports.js';
const equal=(a,b)=>a&&b&&[a.x,a.y,a.z,b.x,b.y,b.z].every(Number.isFinite)&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=1e-6;
const key=r=>JSON.stringify([r.routeId,r.nodeId]);
// Only recognize historical AUTO_BEND/TEE records created by the native
// conversion handlers. Source route/center identity and conversion marker
// are mandatory. Coordinates corroborate the uniquely matching trimmed
// endpoint on that explicit route; no spatial nearest-neighbor lookup.
export function recoverFittingIdentities(model){
 const routes=new Map((model.routes||[]).map(r=>[r.id,r])),claims=new Set(),warnings=[];
 for(const c of model.components||[])for(const r of fittingRefs(c))claims.add(key(r));
 const indices=new Map();
 function index(route){
  if(!indices.has(route.id)){
   const degree=new Map();for(const s of route.segments||[])for(const n of [s.from,s.to])degree.set(n,(degree.get(n)||0)+1);
   indices.set(route.id,{degree,nodes:new Map(route.nodes.map(n=>[n.id,n]))});
  }
  return indices.get(route.id);
 }
 function endpoint(route,p,exclude){
  const {degree}=index(route),matches=route.nodes.filter(n=>n.id!==exclude&&degree.get(n.id)===1&&equal(n,p));
  return matches.length===1?{routeId:route.id,nodeId:matches[0].id}:null;
 }
 function center(route,p,ids){
  const {degree,nodes}=index(route),matches=ids.map(id=>nodes.get(id)).filter(n=>n&&!degree.get(n.id)&&equal(n,p));
  return matches.length===1?{routeId:route.id,nodeId:matches[0].id}:null;
 }
 const proposals=[];
 for(const c of model.components||[]){
  if(fittingRefs(c).length)continue;
  const source=c.metadata?.source,route=routes.get(source?.routeId),kind=c.type==='ELBOW'?'bend':c.type==='TEE'?'tee':null;
  if(!kind||!route||source?.id!==c.id||source.component!==c.type)continue;
  const prefix='route:'+route.id+':auto-'+kind+':';
  if(!c.id.startsWith(prefix))continue;
  const fail=()=>warnings.push('Historical fitting identity ambiguous; retained '+c.id);
  const centerId=c.id.slice(prefix.length),markers=kind==='bend'?route.convertedBendNodes:route.convertedTeeNodes,g=c.geometry||{};
  if(!markers?.includes(centerId)){fail();continue;}
  const c0=center(route,g.cp||g.origin,[centerId]),ep1=endpoint(route,g.ep1,centerId),ep2=endpoint(route,g.ep2,centerId);
  if(!c0||!ep1||!ep2){fail();continue;}
  const refs={center:c0,ep1,ep2};
  if(kind==='tee'){
   const branch=routes.get(source.branchRouteId);
   if(!branch||branch.id===route.id){fail();continue;}
   const bc=center(branch,g.origin,branch.nodes.map(n=>n.id)),bp=endpoint(branch,g.bp,bc?.nodeId);
   if(!bc||!bp){fail();continue;}refs.bp=bp;refs.branchCenter=bc;
  }
  const keys=Object.values(refs).map(key);
  if(new Set(keys).size!==keys.length||keys.some(k=>claims.has(k))){fail();continue;}
  proposals.push({c,refs,keys});
 }
 // Reject competing claims symmetrically instead of resolving by file order.
 const counts=new Map();for(const p of proposals)for(const k of p.keys)counts.set(k,(counts.get(k)||0)+1);
 const changed=new Map();
 for(const {c,refs,keys} of proposals){if(keys.some(k=>counts.get(k)>1)){warnings.push('Historical fitting has competing port claims: '+c.id);continue;}changed.set(c.id,{...c,metadata:{...c.metadata,portRefs:refs,portRecovery:'source-identity-v1'}});}
 return {components:changed.size?model.components.map(c=>changed.get(c.id)||c):model.components,recovered:changed.size,warnings};
}
