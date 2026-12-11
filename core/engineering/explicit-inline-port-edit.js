import {routeDependencies,routeNode} from './route-dependencies.js';
import {occupiedFittingPortKeys} from './native-copy-port-binding.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
const types=new Set(['ELBOW','BEND','TEE','EQUAL-TEE','REDUCING-TEE','OLET','REDUCER','REDUCER-CONCENTRIC','REDUCER-ECCENTRIC','VALVE','FLANGE','GASKET','COUPLING','UNION','STRAINER','FILTER']);
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite)&&p.elevationBasis!=='UNRESOLVED';
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z),key=r=>JSON.stringify([r.routeId,r.nodeId]);
export function editableInlinePortRoles(c){
 return c?.metadata?.uxmlImported&&types.has(c.type)&&!c.fixed&&!c.locked?['ep1','ep2','bp'].filter(k=>finite(c.geometry?.[k])):[];
}
// Exact endpoint geometry and available incidence, shared with native copy
// binding. Never snap or infer a physical connection from proximity.
export function inlinePortCandidates(model,c,role){
 if(!editableInlinePortRoles(c).includes(role))return [];
 const occupied=occupiedFittingPortKeys(model.connections||[],model.components||[],c.id),refs=c.metadata?.portRefs||{},p=c.geometry[role],result=[];
 for(const [k,r] of Object.entries(refs))if(k!==role&&r)occupied.add(key(r));
 for(const route of model.routes||[]){
  const d=routeDependencies(route),used=new Set((route.engineering||[]).flatMap(e=>Object.values(e.ports||{})));
  for(const n of route.nodes||[]){
   if(!finite(n)||distance(n,p)>1e-6||used.has(n.id)||(d.incident.get(n.id)||[]).length!==1)continue;
   const ref={routeId:route.id,nodeId:n.id};if(occupied.has(key(ref)))continue;
   const s=route.segments[d.segments.get(d.incident.get(n.id)[0])];if(!s||!['PIPE','LINE'].includes(s.kind||'PIPE'))continue;
   const far=routeNode(route,s.from===n.id?s.to:s.from,d);if(!finite(far))continue;
   const g=c.geometry,opposite=role==='ep1'?g.ep2:role==='ep2'?g.ep1:g.cp??g.origin;
   const spec=effectivePipeSpecification(route,s),od=role==='bp'?g.branchOdMm:role==='ep2'&&c.type.includes('REDUCER')?g.reducerSmallOdMm:g.odMm;
   const wall=role==='bp'?g.branchWallThicknessMm:role==='ep2'&&c.type.includes('REDUCER')?g.reducerSmallWallThicknessMm:g.wallThicknessMm;
   const warnings=[];
   if(!Number.isFinite(od)||!Number.isFinite(wall)||spec.odMm===null||spec.wallThicknessMm===null)warnings.push('Actual mating OD/wall unresolved');
   else if(Math.abs(od-spec.odMm)>1e-6||Math.abs(wall-spec.wallThicknessMm)>1e-6)warnings.push('Mating OD/wall differ; verify joint detail');
   if(finite(opposite)){const a=[p.x-opposite.x,p.y-opposite.y,p.z-opposite.z],b=[far.x-n.x,far.y-n.y,far.z-n.z],length=Math.hypot(...a)*Math.hypot(...b);if(length>0&&a.reduce((sum,v,i)=>sum+v*b[i],0)/length<1-1e-8)warnings.push('Mating axes are not aligned');}
   else warnings.push('Fitting face direction unresolved');
   result.push({...ref,segmentId:s.id,warnings});
  }
 }
 return result;
}
export function editInlinePort(model,c,{operation,role,routeId,nodeId}){
 if(!editableInlinePortRoles(c).includes(role))throw Error('Choose an editable physical fitting port');
 const refs={...c.metadata.portRefs},metadata={...c.metadata},prefix='Explicit fitting port '+role+': ',warnings=(metadata.warnings||[]).filter(w=>!String(w).startsWith(prefix));
 if(operation==='releasePort'){if(!refs[role])throw Error('Port has no active binding');delete refs[role];warnings.push(prefix+'released; geometry retained');}
 else if(operation==='bindPort'){const candidate=inlinePortCandidates(model,c,role).find(r=>r.routeId===routeId&&r.nodeId===nodeId);if(!candidate)throw Error('Select an available coincident pipe terminal; original geometry retained');refs[role]={routeId,nodeId};warnings.push(...candidate.warnings.map(w=>prefix+w));}
 else throw Error('Unknown fitting port operation');
 if(Object.keys(refs).length)metadata.portRefs=refs;else delete metadata.portRefs;
 metadata.warnings=warnings;
 return {...c,metadata};
}
