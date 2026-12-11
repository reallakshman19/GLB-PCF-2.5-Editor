import {canonicalNps} from '../../data/catalogue/nominal.js';
import {eligibleClassAssembly,classAssemblyMatches} from './class-assembly-resolution.js';
import {applyClassCatalogueEdits,explicitOverride} from './catalogue-class-application.js';
import {catalogueOccurrencePayload,isPinnedCatalogueRow} from './catalogue-authoring.js';
import {prepareConnectedFittingReplacement} from './connected-fitting-replacement.js';
import {prepareReducerReplacement} from './reducer-replacement-network.js';
import {createEndpointLinkIndex,endpointLinkClosure} from './endpoint-link-index.js';
import {routeDependencies} from './route-dependencies.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {reconcileClassPipeEdits} from './class-pipe-reconciliation.js';
import {prepareCoupledClassFittings} from './coupled-class-fitting.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
const safeTypes=new Set(['VALVE','FLANGE','TEE','REDUCER']);
const nominal=v=>String(v??'').trim().toUpperCase().replace(/^DN\s*/,'');
const nominalMatches=(pipe,row,branch,small)=>{const v=nominal(pipe.size),dn=nominal(branch||small?row.branchSize:row.size),nps=String((branch||small?row.branchNps:row.nominalNps)??'').trim();if(!v)return null;if(v.startsWith('NPS'))return nps?Boolean(canonicalNps(v)&&canonicalNps(v)===canonicalNps(nps)):null;return dn?v===dn:null;};
const dist=(a,b)=>a&&b?Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z):null;
export function needsConnectedClassFit(route,entity,row){
 const ns=new Map(route.nodes.map(n=>[n.id,n])),a=ns.get(entity.ports?.runIn),b=ns.get(entity.ports?.runOut),span=dist(a,b);
 if(span===null||!Number.isFinite(row.length)||row.length<=0)return false;
 if(entity.type==='REDUCER'||Math.abs(span-row.length)>1e-4)return true;
 if(entity.type==='TEE'){
  const c={x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2},d=dist(c,ns.get(entity.ports?.branch));
  return d!==null&&Number.isFinite(row.branchCenterToEnd)&&Math.abs(d-row.branchCenterToEnd)>1e-4;
 }
 return false;
}
export function classPortCompatibility(routes,connections,route,entity,row){
 const map=new Map(routes.map(r=>[r.id,r])),index=createEndpointLinkIndex(connections),warnings=[];
 for(const [role,node] of Object.entries(entity.ports||{})){
  if(!['runIn','runOut','branch'].includes(role))continue;
  const branch=role==='branch',small=entity.type==='REDUCER'&&role==='runOut',od=branch?row.branchOdMm:small?row.reducerSmallOdMm:row.odMm,wall=branch?row.branchWallThicknessMm:small?row.reducerSmallWallThicknessMm:row.wallThicknessMm;
  for(const k of endpointLinkClosure(index,JSON.stringify([route.id,node]))){
   const [rid,nid]=JSON.parse(k),r=map.get(rid);if(!r)continue;const deps=routeDependencies(r);
   for(const sid of deps.incident.get(nid)||[]){const s=r.segments[deps.segments.get(sid)];if(s.kind&&s.kind!=='PIPE')continue;const p=effectivePipeSpecification(r,s),nominalOk=nominalMatches(p,row,branch,small);
    if(entity.type==='REDUCER'){const schedule=small?row.smallSchedule:row.schedule;if(schedule&&p.schedule&&String(schedule)!==String(p.schedule))return {compatible:false,warnings:['Known reducer end schedule mismatch at '+rid+'/'+sid]};}
    if(nominalOk===false)return {compatible:false,warnings:['Known nominal size mismatch at '+rid+'/'+sid]};
    if(od>0&&p.odMm>0&&Math.abs(od-p.odMm)>1e-6||wall>0&&p.wallThicknessMm>0&&Math.abs(wall-p.wallThicknessMm)>1e-6)return {compatible:false,warnings:['Known OD/wall mismatch at '+rid+'/'+sid]};
    if(!(od>0&&wall>0&&p.odMm>0&&p.wallThicknessMm>0))warnings.push('Unknown OD/wall at '+rid+'/'+sid+'; dimensional compatibility unresolved');
   }
  }
 }
 return {compatible:true,warnings:[...new Set(warnings)]};
}
// Existing source assignment and physical network constraints remain the sole
// authority; only assigned routes acquire a new class, not connected neighbours.
function classAttempt(capture,assigned,edits,retained){
 const {command,originals,connections}=capture,retain=command.retain!==false,allowed=new Set(assigned.map(r=>r.id)),baseline=new Map(originals.map(r=>[r.id,r])),routes=new Map(baseline),components=new Map((capture.components||[]).map(c=>[c.id,c])),warnings=[],changedComponents=new Map();
 for(const r of assigned){const replacements=[];for(const e of retained.values())if(e.routeId===r.id){const i=r.segments.findIndex(s=>s.id===e.id);if(i>=0)replacements.push([i,e.restore]);}routes.set(r.id,replacements.length?{...r,segments:replaceFixedRecords(r.segments,replacements)}:r);}
 const scoped=edits.filter(e=>allowed.has(e.routeId)&&!retained.has(JSON.stringify([e.routeId,e.id])));
 const coupledDone=new Set();let coupledAttempted=false;
 for(const edit of [...scoped.filter(e=>e.component==='PIPE'),...scoped.filter(e=>e.component!=='PIPE')]){
  let r=routes.get(edit.routeId);const label=edit.routeId+'/'+edit.id;
  if(edit.component==='PIPE'){
   const v=applyClassCatalogueEdits(r,[edit],{retain});routes.set(r.id,v.route);warnings.push(...v.warnings);continue;
  }
  if(!coupledAttempted){coupledAttempted=true;const batch=scoped.filter(v=>v.component!=='PIPE').filter(v=>{const t=routes.get(v.routeId),x=t?.engineering?.find(z=>z.id===v.id);if(v.assembly)return eligibleClassAssembly(t,v,retain);return x&&['VALVE','FLANGE','TEE','REDUCER'].includes(x.type)&&x.type===v.component&&isPinnedCatalogueRow(v.row,x.type)&&!x.payload?.assemblyId&&!x.fixed&&!x.locked&&!x.payload?.fixed&&!x.payload?.locked&&(x.payload?.catalogueRecordId??null)===v.priorRecordId&&(!retain||!explicitOverride(t,x))&&classPortCompatibility([...routes.values()],capture.localConnections??connections,t,x,v.row).compatible;});
   if(batch.length>1||batch.some(v=>v.assembly)){const fit=prepareCoupledClassFittings({...capture,originals:[...routes.values()],components:[...components.values()]},batch);if(fit.ok){for(const n of fit.routes)routes.set(n.id,n);for(const n of fit.components){components.set(n.id,n);changedComponents.set(n.id,n);}for(const v of batch){coupledDone.add(JSON.stringify([v.routeId,v.id]));const t=routes.get(v.routeId),x=t.engineering.find(z=>z.id===v.id);if(!v.assembly)warnings.push(...classPortCompatibility([...routes.values()],capture.localConnections??connections,t,x,v.row).warnings.map(w=>v.routeId+'/'+v.id+': '+w));else warnings.push(...(fit.advisories||[]).map(w=>v.routeId+'/'+v.assemblyId+': '+w));}}}
  }
  if(coupledDone.has(JSON.stringify([edit.routeId,edit.id])))continue;
  r=routes.get(edit.routeId);if(edit.assembly){warnings.push(label+': no feasible exact class assembly replacement; original group retained');continue;}const e=r.engineering?.find(x=>x.id===edit.id);
  if(!e||!safeTypes.has(e.type)||e.type!==edit.component||!isPinnedCatalogueRow(edit.row,e.type)||e.payload?.assemblyId||e.fixed||e.locked||e.payload?.fixed||e.payload?.locked||(e.payload?.catalogueRecordId??null)!==edit.priorRecordId||retain&&explicitOverride(r,e)){
   warnings.push(label+': occurrence, override, assembly or fixed constraint retained');continue;
  }
  const compatibility=classPortCompatibility([...routes.values()],capture.localConnections??connections,r,e,edit.row);
  warnings.push(...compatibility.warnings.map(w=>label+': '+w));
  if(!compatibility.compatible)continue;
  if(!needsConnectedClassFit(r,e,edit.row)){
   const v=applyClassCatalogueEdits(r,[edit],{retain});routes.set(r.id,v.route);warnings.push(...v.warnings);continue;
  }
  const fields=catalogueOccurrencePayload(edit.row);
  if(e.type==='TEE')fields.branchLength=edit.row.branchCenterToEnd??null;
  if(e.type==='REDUCER')for(const k of ['eccentricFacing','eccentricDirection'])if(e.payload[k]!=null)fields[k]=e.payload[k];
  const result=(e.type==='REDUCER'?prepareReducerReplacement:prepareConnectedFittingReplacement)({kind:'network',command:{type:e.type==='REDUCER'?'replaceReducer':'replaceConnectedFitting',routeId:r.id,payload:{id:e.id,component:e.type,fields,placementMode:'auto'}},originals:[...routes.values()],components:[...components.values()],connections,localConnections:capture.localConnections??connections});
  const actual=result.routes.find(x=>x.id===r.id)?.engineering?.find(x=>x.id===e.id);
  if(!actual||actual.geometryStatus!=='SPAN_MATCHED'||actual.payload.catalogueRecordId!==edit.row.id){warnings.push(label+': no feasible exact physical class replacement; original occurrence retained',...result.warnings.map(w=>label+': '+w));continue;}
  for(const next of result.routes)routes.set(next.id,next);
  for(const next of result.components||[]){components.set(next.id,next);changedComponents.set(next.id,next);}
  warnings.push(...result.warnings.map(w=>label+': '+w));
 }
 const reconciliation=reconcileClassPipeEdits(routes,baseline,capture.localConnections??connections,scoped.filter(e=>e.component==='PIPE'));
 return {routes:[...routes.values()].filter(r=>r!==baseline.get(r.id)),components:[...changedComponents.values()],warnings:[...warnings,...reconciliation.warnings],rejected:reconciliation.rejected};
}

// A retained pipe can invalidate a fitting that was fitted against its
// tentative replacement. Replay from the original model, never publish
// intermediate node shifts. Every retry removes at least one pipe edit.
function replayClassCatalogue(capture,assigned,edits){
 const retained=new Map(),warnings=[];
 for(;;){const result=classAttempt(capture,assigned,edits,retained);if(!result.rejected.length){delete result.rejected;return {...result,warnings:[...new Set([...warnings,...result.warnings])]};}
  for(const e of result.rejected)retained.set(JSON.stringify([e.routeId,e.id]),e);
  warnings.push(...result.warnings.filter(w=>w.includes('class pipe definition retained')));
 }
}

// Compare two deterministic fitting orders only when the first leaves a valid
// requested fitting unchanged. The existing placement solver remains authoritative.
export function applyConnectedClassCatalogue(capture,assigned,edits){
 const first=replayClassCatalogue(capture,assigned,edits),fittings=edits.filter(e=>e.component!=='PIPE');
 if(fittings.length<2)return first;
 const score=result=>{const routes=new Map(capture.originals.map(r=>[r.id,r]));for(const r of result.routes)routes.set(r.id,r);let matched=0,displacement=0;
  for(const e of edits){const r=routes.get(e.routeId),actual=e.component==='PIPE'?r?.segments.find(s=>s.id===e.id)?.properties?.custom?.['CATALOGUE-RECORD-ID']:r?.engineering?.find(s=>s.id===e.id)?.payload?.catalogueRecordId;if(e.assembly?classAssemblyMatches(r,e):actual===e.row.id)matched++;}
  for(const r of capture.originals){const n=new Map((routes.get(r.id)?.nodes||[]).map(p=>[p.id,p]));for(const p of r.nodes){const q=n.get(p.id);if(q)displacement+=dist(p,q);}}
  return {matched,displacement};};
 const a=score(first);if(a.matched===edits.length)return first;
 const second=replayClassCatalogue(capture,assigned,[...edits.filter(e=>e.component==='PIPE'),...fittings.slice().reverse()]),b=score(second);
 return b.matched>a.matched||b.matched===a.matched&&b.displacement<a.displacement-1e-6?second:first;
}
