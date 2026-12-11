import {resolvePipeAttachment} from './pipe-attachments.js';
import {physicalGeometryFields} from './physical-dimensions.js';
import {routeNode} from './route-dependencies.js';
import {radialFittingDirection} from './fitting-direction.js';
const eps=1e-6,sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),scale=(a,k)=>({x:a.x*k,y:a.y*k,z:a.z*k}),mag=a=>Math.hypot(a.x,a.y,a.z),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite)&&p.elevationBasis!=='UNRESOLVED';
const unit=v=>finite(v)&&mag(v)>eps?scale(v,1/mag(v)):null;
const protectedItem=e=>e?.fixed||e?.locked||e?.payload?.fixed||e?.payload?.locked;
export function rigidTangentNeighbour(fitting,role,port,corner,routes,compatible){
 const refs=fitting.metadata?.portRefs||{},g=fitting.geometry||{},kind=fitting.type,fail=m=>{throw Error('Linked fitting '+fitting.id+': '+m+'; original elbow retained');};
 if(protectedItem(fitting))return fail('protected');
 const required=kind==='TEE'?['ep1','ep2','bp']:['ep1','ep2'],allowed=kind==='TEE'?[...required,'center','branchCenter']:required;
 if(!['VALVE','FLANGE','TEE','REDUCER','CONCENTRIC-REDUCER','ECCENTRIC-REDUCER'].includes(kind)||!required.includes(role)||!required.every(k=>refs[k])||Object.keys(refs).some(k=>!allowed.includes(k)))return fail('explicit compatible physical port geometry required');
 for(const [k,r] of Object.entries(refs)){const route=routes.get(r.routeId),p=route&&routeNode(route,r.nodeId),q=['center','branchCenter'].includes(k)?g.cp:g[k];if(!finite(p)||!finite(q)||mag(sub(p,q))>eps)return fail('port geometry differs');}
 const outward=unit(sub(port,corner));if(!outward)return fail('unresolved tangent');
 let dims=g,axis,reach;
 if(kind==='TEE'){
  if(role==='bp')dims={odMm:g.branchOdMm,wallThicknessMm:g.branchWallThicknessMm};
  const run=unit(sub(g.ep2,g.ep1)),branch=unit(sub(g.bp,g.cp)),a=unit(sub(g.cp,g.ep1)),b=unit(sub(g.ep2,g.cp));
  if(!run||!branch||!a||!b||dot(a,b)<1-1e-8||Math.abs(dot(run,branch))>1-1e-8)return fail('invalid tee port topology');
  axis=unit(sub(g.cp,port));reach=mag(sub(g.cp,port));
 }else if(kind.includes('REDUCER')){
  const D=g.odMm,d=g.reducerSmallOdMm,t=g.wallThicknessMm,w=g.reducerSmallWallThicknessMm;
  if(!(D>d&&d>0&&t>0&&t<D/2&&w>0&&w<d/2))return fail('explicit reducer end OD/wall required');
  if(role==='ep2')dims={odMm:d,wallThicknessMm:w};
  const run=unit(g.reducerAxis),delta=sub(g.ep2,g.ep1);if(!run)return fail('explicit reducer axis required');
  const axial=dot(delta,run),offset=sub(delta,scale(run,axial)),ecc=kind==='ECCENTRIC-REDUCER'||/ECC/i.test(fitting.metadata?.source?.subtype||fitting.attributes?.SUBTYPE||'');
  if(!(axial>eps))return fail('invalid reducer axial length');
  if(ecc){const radial=radialFittingDirection(run,fitting.metadata?.source?.eccentricDirection??fitting.metadata?.source?.eccentricFacing??g.fittingRadialReference);if(!radial||mag(sub(offset,scale(radial,(D-d)/2)))>eps)return fail('eccentric port offset differs from explicit direction');}
  else if(mag(offset)>eps)return fail('concentric reducer has transverse offset');
  axis=scale(run,role==='ep1'?1:-1);reach=axial;
 }else{
  const opposite=g[role==='ep1'?'ep2':'ep1'];axis=unit(sub(opposite,port));reach=mag(sub(opposite,port));
 }
 if(!compatible(dims)||!axis||dot(axis,outward)<1-1e-8||!(reach>eps))return fail('incompatible OD/wall or tangent direction');
 return {far:add(port,scale(outward,reach)),rigid:true};
}

// Route-owned fittings remain authoritative. This temporary port view is used
// only for compatibility; the shared solver edits the actual route record.
export function routeTangentFitting(route,record){
 const ports=record.ports||{},roles={runIn:'ep1',runOut:'ep2',branch:'bp',center:'center'},portRefs={};
 for(const [role,nodeId] of Object.entries(ports)){if(!roles[role]||!nodeId)throw Error('Unsupported explicit attachment port '+role);portRefs[roles[role]]={routeId:route.id,nodeId};}
 const geometry=resolvePipeAttachment(route,record),payload=record.payload||{},properties=record.properties||{};
 if(record.closure||record.geometryStatus==='UNRESOLVED'||geometry.warning)throw Error('Unresolved physical attachment '+record.id+': '+(geometry.warning||'unsupported closure or geometry'));
 return {id:record.id,type:record.type,fixed:record.fixed||payload.fixed,locked:record.locked||payload.locked,geometry:{...physicalGeometryFields({...route.spec,...payload,...properties,custom:{...route.spec?.custom,...payload.custom,...properties.custom}}),...geometry},metadata:{portRefs,source:{...payload,...properties}}};
}
