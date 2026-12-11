import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {createEndpointLinkIndex,endpointLinkClosure} from './endpoint-link-index.js';
import {routeDependencies} from './route-dependencies.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
// Reconcile new pipe definitions against actual final attached fitting faces
// and explicitly connected pipe ends. Known mismatch introduced by this
// class operation rolls back only the changed pipe occurrence; unknowns
// remain advisory. Existing mismatches are not silently repaired.
const norm=v=>String(v??'').trim().toUpperCase().replace(/^DN\s*/,'');
const known=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const differs=(a,b)=>known(a)&&known(b)&&Math.abs(a-b)>1e-6;
function fittingEnd(e,role){
 const p={...e.payload,...e.properties},branch=role==='branch',small=e.type==='REDUCER'&&role==='runOut';
 if(e.type==='OLET')return {size:p.branchSize,odMm:null,wallThicknessMm:null};
 if(!['VALVE','FLANGE','TEE','REDUCER','ELBOW'].includes(e.type))return null;
 return {size:branch||small?p.branchSize:p.size,odMm:branch?p.branchOdMm:small?p.reducerSmallOdMm:p.odMm,wallThicknessMm:branch?p.branchWallThicknessMm:small?p.reducerSmallWallThicknessMm:p.wallThicknessMm};
}
const conflict=(a,b)=>{const x=norm(a.size),y=norm(b.size);return !!(x&&y&&!x.startsWith('NPS')&&!y.startsWith('NPS')&&x!==y||differs(a.odMm,b.odMm)||differs(a.wallThicknessMm,b.wallThicknessMm));};
export function reconcileClassPipeEdits(routes,baseline,connections,pipeEdits){
 const changed=new Map(),warnings=[],rejected=[],links=createEndpointLinkIndex(connections??[]);
 for(const e of pipeEdits){const r=routes.get(e.routeId),base=baseline.get(e.routeId),i=r?.segments.findIndex(s=>s.id===e.id),prior=base?.segments.find(s=>s.id===e.id);if(i>=0&&prior&&r.segments[i].properties!==prior.properties&&r.segments[i].properties?.custom?.['CATALOGUE-RECORD-ID']===e.row.id)changed.set(JSON.stringify([e.routeId,e.id]),{routeId:e.routeId,id:e.id,prior});}
 // Each rollback can reveal a mismatch at another changed span. At most N
 // changes can roll back; scan only changed occurrences, never all networks.
 let pending=true;
 while(pending){pending=false;for(const [key,e] of changed){
  const r=routes.get(e.routeId),idx=routeDependencies(r),i=idx.segments.get(e.id),s=r.segments[i],after=effectivePipeSpecification(r,s),before=effectivePipeSpecification(baseline.get(e.routeId),e.prior);let issue=null;
  for(const node of [s.from,s.to])for(const k of endpointLinkClosure(links,JSON.stringify([r.id,node]))){
   const [rid,nid]=JSON.parse(k),n=routes.get(rid);if(!n)continue;const d=routeDependencies(n);
   for(const sid of d.incident.get(nid)||[]){if(rid===r.id&&sid===s.id)continue;const v=n.segments[d.segments.get(sid)];if(v.kind&&v.kind!=='PIPE')continue;const target=effectivePipeSpecification(n,v);if(conflict(after,target)&&!conflict(before,target))issue=rid+'/'+sid;}
   for(const id of d.byNode.get(nid)||[]){const v=n.engineering[d.attachments.get(id)];for(const [role,p] of Object.entries(v.ports||{})){if(p!==nid)continue;const target=fittingEnd(v,role);if(target&&conflict(after,target)&&!conflict(before,target))issue=rid+'/'+id;}}
  }
  if(issue){const restore={...s};if(Object.hasOwn(e.prior,'properties'))restore.properties=e.prior.properties;else delete restore.properties;const restored=effectivePipeSpecification(r,restore);if(conflict(restored,before))restore.properties={...restore.properties,...before};routes.set(r.id,{...r,segments:replaceFixedRecords(r.segments,[[i,restore]])});changed.delete(key);rejected.push({routeId:e.routeId,id:e.id,restore});warnings.push(r.id+'/'+s.id+': class pipe definition retained; changed end would conflict with '+issue);pending=true;}
 }}
 return {warnings,rejected};
}
