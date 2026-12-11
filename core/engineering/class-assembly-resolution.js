import {assemblyChain} from './catalogue-assembly-removal.js';
import {resolveCatalogueClassRule} from './catalogue-class-rules.js';
import {isPinnedCatalogueRow} from './catalogue-authoring.js';
import {planFlangedValveAssembly,planCatalogueJoint} from './catalogue-assembly-plan.js';
const clean=v=>String(v??'').trim().toUpperCase();
const identity=['subtype','size','rating','schedule','facing','endType','materialGrade','branchSize','angle'];
export function assemblySourceSignature(group){return JSON.stringify(group.rows.map(e=>[e.id,e.payload.catalogueRecordId,e.payload.length,e.payload.catalogueOverrides??null,e.payload.flangeBoltClockDeg??null,e.payload.lineBlankClockDeg??null]));}
export function classAssemblyMatches(route,edit){
 const group=assemblyChain(route,edit.assemblyId);if(!group)return false;
 return group.rows.every(e=>{const role=e.payload.assemblyRole,key=role.includes('GASKET')?'gasket':role.includes('FLANGE')?'flange':role.includes('BLANK')?'lineBlank':'valve';return e.payload.catalogueRecordId===edit.assembly[key]?.id;});
}
export function eligibleClassAssembly(route,edit,retain){
 const group=assemblyChain(route,edit.assemblyId);
 if(!group||group.terminal||assemblySourceSignature(group)!==edit.priorSignature||group.rows.some(e=>e.fixed||e.locked||e.payload?.fixed||e.payload?.locked))return false;
 if(retain&&group.rows.some(e=>e.type!=='GASKET'&&(Object.keys(e.payload?.catalogueOverrides||{}).length||Object.keys(e.properties||{}).some(k=>['size','rating','facing','endType','schedule','materialGrade'].includes(k)))))return false;
 return true;
}
// Resolve every role as a unit. Explicit installed gasket thickness and clock
// are occurrence authority, never derived from a class pressure rating.
export async function resolveClassAssemblies(routes,values,resolver,{retain=true}={}){
 const edits=[],warnings=[],memo=new Map();
 async function resolveMember(e){
  const p=e.payload,q={component:e.type,...Object.fromEntries(identity.filter(k=>p[k]!=null&&p[k]!=='').map(k=>[k,p[k]]))},rule=resolveCatalogueClassRule(values,q);
  if(rule.warnings.length)return {warning:rule.warnings.join('; ')};
  const changed=Object.entries(rule.fields).some(([k,v])=>clean(q[k])!==v),query=changed?{...q,...rule.fields}:{component:e.type,recordId:p.catalogueRecordId};
  const key=JSON.stringify(query);if(!memo.has(key))memo.set(key,(async()=>{await resolver.prepare(e.type);return resolver.resolveComponent(query,{publish:false});})());
  try{const hit=await memo.get(key);if(!hit?.ok||!isPinnedCatalogueRow(hit.resolved,e.type))return {warning:'Exact '+e.type+' source unresolved: '+(hit?.warnings||[]).join(', ')};return {row:hit.resolved};}catch(error){return {warning:error.message};}
 }
 for(const route of routes){
  const ids=new Set((route.engineering||[]).map(e=>e.payload?.assemblyId).filter(Boolean));
  for(const id of ids){
   const group=assemblyChain(route,id),label=route.id+'/'+id;if(!group)continue;
   const relevant=group.rows.some(e=>{const q={...e.payload,component:e.type},r=resolveCatalogueClassRule(values,q);return r.warnings.length||Object.entries(r.fields).some(([k,v])=>clean(q[k])!==v);});if(!relevant)continue;
   const edit={routeId:route.id,id:group.rows[0].id,component:'ASSEMBLY',assemblyId:id,priorSignature:assemblySourceSignature(group)};
   if(!eligibleClassAssembly(route,edit,retain)){warnings.push(label+': terminal, fixed or explicit assembly override retained');continue;}
   const hits=await Promise.all(group.rows.map(resolveMember)),bad=hits.find(h=>h.warning);if(bad){warnings.push(label+': '+bad.warning+'; whole assembly retained');continue;}
   const assembly={kind:group.rows[0].payload.assemblyKind};
   let conflict=false;for(const [i,e] of group.rows.entries()){
    const p=e.payload,role=p.assemblyRole,k=e.type==='GASKET'?'gasket':e.type==='FLANGE'?'flange':e.type==='LINE_BLANK'?'lineBlank':'valve',row=hits[i].row;
    if(assembly[k]&&assembly[k].id!==row.id)conflict=true;assembly[k]=row;
    if(k==='gasket'){if(assembly.installedGasketMm!=null&&assembly.installedGasketMm!==p.gasketThicknessMm)conflict=true;assembly.installedGasketMm=p.gasketThicknessMm;}
    if(role==='INLET_FLANGE'){if(Number.isFinite(p.flangeBoltClockDeg))assembly.boltClockDeg=p.flangeBoltClockDeg;if(p.catalogueRecordId===row.id&&p.catalogueOverrides)assembly.flangeDimensions=p.catalogueOverrides;}
    if(k==='lineBlank')assembly.lineBlankClockDeg=p.lineBlankClockDeg;
   }
   const plan=assembly.kind==='FLANGED_VALVE'?planFlangedValveAssembly(assembly.valve,assembly.flange,assembly.gasket,assembly.installedGasketMm):planCatalogueJoint(assembly);
   if(conflict||!plan.compatibleSelection){warnings.push(label+': '+[...(conflict?['Asymmetric source roles require explicit assembly editing']:[]),...plan.warnings].join('; ')+'; whole assembly retained');continue;}
   edits.push({...edit,assembly});
  }
 }
 return {edits,warnings};
}
