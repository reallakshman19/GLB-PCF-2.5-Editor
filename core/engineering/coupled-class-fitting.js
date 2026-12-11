import {preparePrescribedSpanEdit} from './connected-span-edit.js';
import {replacePipeFitting} from './replace-pipe-fitting.js';
import {catalogueOccurrencePayload} from './catalogue-authoring.js';
import {routeNode} from './route-dependencies.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
const key=(r,n)=>JSON.stringify([r,n]),eps=1e-6;
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),scale=(a,f)=>({x:a.x*f,y:a.y*f,z:a.z*f}),mag=a=>Math.hypot(a.x,a.y,a.z),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
// One affine displacement system for all selected straight-run and tee
// definitions. Existing coordinate compression, sparse elimination, positive
// spool checks and rigid attachment translation remain authoritative.
export function prepareCoupledClassFittings(capture,edits){
 const {originals,components=[],connections=[],localConnections=connections}=capture,byRoute=new Map(originals.map(r=>[r.id,r])),relative=[],excluded=new Set(),targets=[];
 const fail=reason=>({ok:false,reason,routes:[],components:[]});
 for(const edit of edits){
  const r=byRoute.get(edit.routeId),e=r?.engineering?.find(x=>x.id===edit.id),row=edit.row;
  if(!e||!['VALVE','FLANGE','TEE'].includes(e.type)||e.type!==row.component||e.closure||e.payload?.assemblyId||/BLIND/i.test(row.subtype||'')||e.fixed||e.locked||e.payload?.fixed||e.payload?.locked)return fail('Unsupported or protected coupled fitting');
  const a=routeNode(r,e.ports?.runIn),b=routeNode(r,e.ports?.runOut);if(!a||!b||!(row.length>eps))return fail('Missing coupled fitting port or takeout');
  const run=sub(b,a),L=mag(run);if(!(L>eps))return fail('Degenerate run');
  const u=scale(run,1/L),desired=scale(u,row.length);
  relative.push({a:key(r.id,a.id),b:key(r.id,b.id),delta:sub(desired,run)});
  if(e.type==='TEE'){
   const c=routeNode(r,e.ports?.branch),radial=c&&sub(c,scale(add(a,b),.5)),m=radial&&mag(radial);
   if(!(m>eps)||Math.abs(dot(radial,u))>eps||!(row.branchCenterToEnd>eps))return fail('Unresolved tee branch axis or takeout');
   relative.push({a:key(r.id,a.id),b:key(r.id,c.id),delta:sub(add(scale(desired,.5),scale(radial,row.branchCenterToEnd/m)),sub(c,a))});
  }
  excluded.add(key(r.id,e.id));targets.push({edit,e});
 }
 if(targets.length<2)return fail('No coupled fitting batch');
 const fit=preparePrescribedSpanEdit({originals,components,connections,localConnections,rootId:targets[0].edit.routeId,prescribed:new Map(),relative,excludeFittings:excluded});
 if(fit.warnings.length)return fail(fit.warnings.join('; '));
 const routes=new Map(byRoute);for(const r of fit.routes)routes.set(r.id,r);
 for(const {edit,e} of targets){
  const r=routes.get(edit.routeId),i=r.engineering.findIndex(x=>x.id===e.id),fields=catalogueOccurrencePayload(edit.row);
  if(e.type==='TEE')fields.branchLength=edit.row.branchCenterToEnd;
  const next=replacePipeFitting(r,{id:e.id,component:e.type,fields,placementMode:'keep'}),record=next.route.engineering[i];
  if(next.warnings.length||record.geometryStatus!=='SPAN_MATCHED'||record.payload.catalogueRecordId!==edit.row.id)return fail('Coupled definition did not match solved physical ports: '+e.id);
  routes.set(r.id,{...next.route,engineering:replaceFixedRecords(next.route.engineering,[[i,{...record,placement:{...record.placement,mode:'coupled'}}]])});
 }
 return {ok:true,routes:[...routes.values()].filter(r=>r!==byRoute.get(r.id)),components:fit.components,warnings:[]};
}
