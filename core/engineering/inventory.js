import {inventoryIncludes,inventoryOccurrenceRows} from './inventory-occurrences.js';
import {projectEquipmentJoints} from './equipment-joint-projection.js';
import {supportSolidAssembly} from '../../geometry/support-solid-assembly.js';
import {reportedPhysicalInventoryGroup,nominalFromPhysical} from './inventory-grouping.js';
import {supportScheduleRecord} from './support-schedule.js';
import {componentQuantities,QUANTITY_FIELDS} from './engineering-quantities.js';
import {streamRouteComponents} from './inventory-projection.js';
import {routeAppendChange} from './route-append-change.js';
import {localRouteChange} from './route-dependencies.js';
import {applyRouteRecordDelta} from './route-record-delta.js';
const present=v=>v!==undefined&&v!==null&&v!=='';
function addComponent(buckets,c,solidAssembly){
 const a=c.attributes||{},g=c.geometry||{},type=String(c.type||'UNKNOWN');
 if(!inventoryIncludes(c))return;
 const q=componentQuantities(c,{solidAssembly}),row=reportedPhysicalInventoryGroup(c,q);
 const key=JSON.stringify(Object.values(row));
 let current=buckets.get(key);
 if(!current){current={...row,count:0,lengthMm:0,unresolved:0,...Object.fromEntries(QUANTITY_FIELDS.map(k=>[k,0])),known:Object.fromEntries(QUANTITY_FIELDS.map(k=>[k,0]))};buckets.set(key,current);}
 current.count++;
 for(const k of QUANTITY_FIELDS)if(q[k]!==null){current[k]+=q[k];current.known[k]++;}
 if(type==='PIPE'&&g.ep1&&g.ep2)current.lengthMm+=Math.hypot(g.ep2.x-g.ep1.x,g.ep2.y-g.ep1.y,g.ep2.z-g.ep1.z);
 if(solidAssembly?.materialWarnings?.length||c.metadata?.warnings?.length||c.warnings?.length||a['ENGINEERING-WARNING']||(type==='PIPE'&&(!g.ep1||!g.ep2)))current.unresolved++;
}
function contribution(components){const result=new Map();for(const c of components)addComponent(result,c);return result;}
export class EngineeringInventory{
 constructor(){this.groups=new Map();this.buckets=new Map();this.routes=new Map();this.supportGroups=new Map();this.inlineComponents=[];this.work={fullRoutes:0,deltaRoutes:0,projectedComponents:0};}
 accumulate(target,rows,sign){
  for(const [key,r] of rows){
   let old=target.get(key);if(!old){if(sign<0)throw Error('Missing inventory contribution');target.set(key,{...r,known:{...r.known}});continue;}
   old.count+=sign*r.count;old.lengthMm+=sign*r.lengthMm;old.unresolved+=sign*r.unresolved;
   for(const k of QUANTITY_FIELDS){old[k]+=sign*r[k];old.known[k]+=sign*r.known[k];if(!old.known[k])old[k]=0;}
   if(!old.count)target.delete(key);
  }
 }
 contribution(components,supports=null,remove=false){const rows=new Map();for(const c of components){const solidAssembly=c.type==='SUPPORT'&&c.geometry?.supportProfile==='SOLID_ASSEMBLY'?supportSolidAssembly(c):undefined;addComponent(rows,c,solidAssembly);if(supports&&c.type==='SUPPORT'){if(remove)supports.delete(c.id);else supports.set(c.id,supportScheduleRecord(c,{solidAssembly}));}this.work.projectedComponents++;}return rows;}
 apply(id,rows){
  const previous=this.groups.get(id);if(previous)this.accumulate(this.buckets,previous,-1);
  if(!rows){this.groups.delete(id);return;}
  this.groups.set(id,rows);this.accumulate(this.buckets,rows,1);
 }
 updateRoute(route){
  const before=this.routes.get(route.id),key='route:'+route.id,change=localRouteChange(before,route),append=routeAppendChange(before,route);
  if(append){const supports=this.supportGroups.get(key)||new Map(),next=this.contribution(streamRouteComponents(route,append),supports);this.supportGroups.set(key,supports);this.accumulate(this.groups.get(key),next,1);this.accumulate(this.buckets,next,1);this.work.deltaRoutes++;}
  else if(change){
   const supports=this.supportGroups.get(key)||new Map();this.supportGroups.set(key,supports);
   const old=this.contribution(streamRouteComponents(before,change),supports,true),next=this.contribution(streamRouteComponents(route,change),supports),group=this.groups.get(key);
   this.accumulate(group,old,-1);this.accumulate(this.buckets,old,-1);this.accumulate(group,next,1);this.accumulate(this.buckets,next,1);this.work.deltaRoutes++;
  }else{const supports=new Map();this.apply(key,this.contribution(streamRouteComponents(route),supports));this.supportGroups.set(key,supports);this.work.fullRoutes++;}
  this.routes.set(route.id,route);
 }
 updateRouteDelta(delta){const before=this.routes.get(delta.id);if(!before)throw Error('Missing inventory route for delta');this.updateRoute(applyRouteRecordDelta(before,delta));}
 removeRoute(id){this.apply('route:'+id,null);this.routes.delete(id);this.supportGroups.delete('route:'+id);}
 updateInline(components){const supports=new Map();this.inlineComponents=projectEquipmentJoints(components);this.apply('inline',this.contribution(this.inlineComponents,supports));this.supportGroups.set('inline',supports);}
 setRouteOrder(ids){if(ids.length!==this.routes.size||new Set(ids).size!==ids.length||ids.some(id=>!this.routes.has(id)))throw Error('Inventory route order mismatch');this.routes=new Map(ids.map(id=>[id,this.routes.get(id)]));}
 *occurrenceSources(){for(const route of this.routes.values()){const key='route:'+route.id;yield {key,identity:route,rows:()=>inventoryOccurrenceRows(streamRouteComponents(route),key)};}const components=this.inlineComponents;yield {key:'inline',identity:components,rows:()=>inventoryOccurrenceRows(components,'inline')};}
 *occurrences(){for(const source of this.occurrenceSources())yield* source.rows();}
 result({includeOccurrences=false}={}){
  // Preserve the existing nominal summary contract while exposing a second,
  // non-overlapping physical breakdown for engineering MTO and CSV.
  const nominal=new Map();for(const r of this.buckets.values()){
   const key=JSON.stringify(Object.values(nominalFromPhysical(r))),previous=nominal.get(key);
   if(!previous)nominal.set(key,{...nominalFromPhysical(r),count:r.count,lengthMm:r.lengthMm,unresolved:r.unresolved,known:{...r.known},...Object.fromEntries(QUANTITY_FIELDS.map(k=>[k,r[k]]))});
   else{previous.count+=r.count;previous.lengthMm+=r.lengthMm;previous.unresolved+=r.unresolved;for(const k of QUANTITY_FIELDS){previous[k]+=r[k];previous.known[k]+=r.known[k];}}
  }
  const finalize=source=>[...source.values()].map(r=>({...r,known:{...r.known},lengthMm:Math.max(0,r.lengthMm),...Object.fromEntries(QUANTITY_FIELDS.map(k=>[k,r.known[k]?Math.max(0,r[k]):null]))})).sort((a,b)=>a.type.localeCompare(b.type)||String(a.size).localeCompare(String(b.size)));
  const rows=finalize(nominal),physicalRows=finalize(this.buckets);
  const quantities=Object.fromEntries(QUANTITY_FIELDS.map(k=>{const known=rows.reduce((n,r)=>n+r.known[k],0);return [k,{known,value:known?rows.reduce((n,r)=>n+(r[k]??0),0):null}];}));
  const supports=[...this.supportGroups.values()].flatMap(group=>[...group.values()]);
  const occurrenceRows=includeOccurrences?[...this.occurrences()]:undefined;
  return {rows,physicalRows,quantities,supports,...(includeOccurrences?{occurrenceRows}:{}),work:{...this.work},componentCount:rows.reduce((n,r)=>n+r.count,0),pipeLengthMm:rows.reduce((n,r)=>n+r.lengthMm,0),unresolved:rows.reduce((n,r)=>n+r.unresolved,0)};
 }
}
