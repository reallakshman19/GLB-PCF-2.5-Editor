import {resolveClassAssemblies} from './class-assembly-resolution.js';
import {resolveCatalogueNominalAliases} from './catalogue-class-rules.js';
import {isPinnedCatalogueRow,catalogueOccurrencePayload,applyCataloguePipeRow} from './catalogue-authoring.js';
import {replacePipeFitting} from './replace-pipe-fitting.js';
const supported=new Set(['VALVE','FLANGE','TEE','REDUCER']);
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const distance=(a,b)=>a&&b?Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z):null;
const present=v=>v!==null&&v!==undefined&&v!=='';
const same=(a,b)=>String(a??'').trim().toUpperCase()===String(b??'').trim().toUpperCase();
const localKeys=['size','schedule','odMm','wallThicknessMm','rating','facing','endType','materialGrade','subtype'];
export function explicitOverride(route,record){
 const p=record.properties||{};
 if(p.catalogueClassManaged===true)return false;
 return localKeys.some(k=>Object.hasOwn(p,k))||!!p.custom?.['CATALOGUE-RECORD-ID']||Object.keys(record.payload?.catalogueOverrides||{}).length>0;
}
export function classCatalogueRequests(routes,values,{retain=true}={}){
 const requests=[],warnings=[];
 for(const route of routes){
  const entities=[...route.segments.filter(s=>!s.kind||s.kind==='PIPE').map(s=>['PIPE',s]),...(route.engineering||[]).filter(e=>supported.has(e.type)).map(e=>[e.type,e])];
  for(const [component,e] of entities){
   const prior={...route.spec,...e.payload,...e.properties},size=prior.size??values.size;
   const q={component,size,subtype:prior.subtype,schedule:prior.schedule,smallSchedule:prior.smallSchedule,rating:prior.rating,facing:prior.facing,endType:prior.endType,materialGrade:prior.materialGrade,branchSize:prior.branchSize,angle:prior.angle};
   const alias=component==='PIPE'?(e.properties?.custom?.['CATALOGUE-RECORD-ID']?e.properties.catalogueNominalNps:(!e.properties?.size||e.properties.size===route.spec?.size)?route.spec?.catalogueNominalNps:null):e.payload?.catalogueNominalNps;
   const rule=resolveCatalogueNominalAliases(values,q,alias),label=route.id+'/'+e.id;
   if(rule.warnings.length){warnings.push(...rule.warnings.map(w=>label+': '+w));continue;}
   if(!Object.keys(rule.fields).length)continue;
   const distinctManagedBranch=component==='PIPE'&&e.properties?.catalogueClassManaged===true&&e.properties.size!=null&&!same(e.properties.size,route.spec?.size);
   if(retain&&(explicitOverride(route,e)||!distinctManagedBranch&&Object.entries(rule.fields).some(([k,v])=>Object.hasOwn(route.specOverrides||{},k)&&!same(route.specOverrides[k],v)))){warnings.push(label+': explicit local override retained');continue;}
   if(e.payload?.assemblyId)continue; // resolved as a whole group below
   Object.assign(q,rule.fields);
   // Non-dimensional line context must not become a fabricated identity.
   if(component==='PIPE'){for(const k of ['subtype','rating','facing','endType','branchSize','angle','smallSchedule'])delete q[k];if(!q.schedule){warnings.push(label+': schedule not specified');continue;}}
   requests.push({routeId:route.id,id:e.id,component,query:Object.fromEntries(Object.entries(q).filter(([,v])=>present(v))),priorRecordId:component==='PIPE'?e.properties?.custom?.['CATALOGUE-RECORD-ID']??null:e.payload?.catalogueRecordId??null});
  }
 }
 return {requests,warnings};
}
export async function resolveClassCataloguePlan(routes,values,resolver,options={}){
 const {requests,warnings}=classCatalogueRequests(routes,values,options),edits=[],memo=new Map();
 await Promise.all([...new Set(requests.map(r=>r.component))].map(async type=>{try{await resolver.prepare(type);}catch(e){warnings.push(type+': '+e.message);}}));
 for(const r of requests){
  const key=JSON.stringify(r.query);
  if(!memo.has(key))memo.set(key,resolver.resolveComponent(r.query,{publish:false}));
  const hit=memo.get(key),row=hit?.resolved;
  if(!hit?.ok||!isPinnedCatalogueRow(row,r.component)){warnings.push(r.routeId+'/'+r.id+': exact source unresolved ('+(hit?.warnings||[]).join(', ')+')');continue;}
  edits.push({...r,row});
 }
 const groups=await resolveClassAssemblies(routes,values,resolver,options);return {edits:[...edits,...groups.edits],warnings:[...warnings,...groups.warnings]};
}
export function applyClassCatalogueEdits(route,edits,{retain=true}={}){
 let current=route;const warnings=[];
 for(const edit of edits.filter(e=>e.routeId===route.id)){
  const label=route.id+'/'+edit.id;
  const entity=edit.component==='PIPE'?current.segments.find(s=>s.id===edit.id):current.engineering?.find(e=>e.id===edit.id);
  if(!entity||!isPinnedCatalogueRow(edit.row,edit.component)){warnings.push(label+': source or occurrence no longer available');continue;}
  const prior=edit.component==='PIPE'?entity.properties?.custom?.['CATALOGUE-RECORD-ID']??null:entity.payload?.catalogueRecordId??null;
  if(prior!==edit.priorRecordId||retain&&explicitOverride(current,entity)){warnings.push(label+': occurrence override retained');continue;}
  if(edit.component==='PIPE'){
   const next=applyCataloguePipeRow(current,edit.id,edit.row,{classManaged:true});current=next.route;warnings.push(...next.warnings.map(w=>label+': '+w));continue;
  }
  if(!supported.has(entity.type)||entity.type!==edit.component||entity.payload?.assemblyId){warnings.push(label+': use individual or assembly replacement');continue;}
  const nodes=new Map(current.nodes.map(n=>[n.id,n])),a=nodes.get(entity.ports?.runIn),b=nodes.get(entity.ports?.runOut),installed=distance(a,b),nominal=edit.row.length;
  // Class-wide application changes real definitions only at compatible
  // existing faces; a different takeout needs the connected fit operation.
  if(!positive(nominal)||installed===null||Math.abs(installed-nominal)>1e-4||entity.type==='REDUCER'&&/ECC/i.test(entity.payload?.subtype||'')){
   warnings.push(label+': different or unresolved takeout; retain occurrence and use connected placement');continue;
  }
  if(entity.type==='TEE'){
   const branch=nodes.get(entity.ports?.branch),centre={x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2};
   if(!positive(edit.row.branchCenterToEnd)||branch==null||Math.abs(distance(branch,centre)-edit.row.branchCenterToEnd)>1e-4){warnings.push(label+': branch takeout differs; retain fitting');continue;}
  }
  const fields=catalogueOccurrencePayload(edit.row);fields.branchLength=edit.row.branchCenterToEnd??null;
  const next=replacePipeFitting(current,{id:edit.id,component:edit.component,fields,placementMode:'keep'});
  current=next.route;warnings.push(...next.warnings.map(w=>label+': '+w));
 }
 return {route:current,warnings};
}
