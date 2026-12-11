import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCatalogueLibrary,createDesignerCatalogueResolver} from '../data/catalogue/library.js';
import {createMasterDbStore} from '../data/masterdb-store.js';
import {createDiscoveryIndex,contextCompatibility} from '../data/catalogue/discovery.js';
import {catalogueReplacement} from '../data/catalogue/replacement.js';
import {applyResolverResult,buildInsertPayload} from '../hud/hud-component-insert.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
const read=async name=>JSON.parse(await readFile(new URL('../data/catalogue/snapshot/'+name,import.meta.url)));
const library=createCatalogueLibrary({read}),resolver=createDesignerCatalogueResolver(createMasterDbStore(),library);
const rows=(await Promise.all(['VALVE','FLANGE','FITTING','REDUCER','SUPPORT'].map(f=>library.loadFamily(f)))).flat();
const source=type=>rows.find(r=>r.component===type&&r.source&&(type==='SUPPORT'||r.size&&r.length>0&&r.length<2000)&&
 (type!=='TEE'||r.branchCenterToEnd>0)&&(type!=='REDUCER'||r.subtype==='CONCENTRIC')&&(type!=='FLANGE'||r.subtype==='WN'));
const identity=r=>Object.fromEntries(['component','subtype','size','rating','schedule','endType','facing','angle','branchSize'].filter(k=>r[k]!==null&&r[k]!==undefined&&r[k]!=='').map(k=>[k,r[k]]));
const pt=(x,y=0,z=0)=>({x,y,z}),dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const makeEngine=()=>createRouteEngine({preparation:{workerFactory:()=>liveWorker('../runtime/engineering/route-preparation-worker.js')},liveAuthority:{workerFactory:liveWorker}});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,JSON.stringify({a,b}));
const command=(r,route,station,extra={})=>{
 const hit=resolver.resolveComponent({...identity(r),recordId:r.id});
 assert.equal(hit.ok,true,r.id);
 const ctx=applyResolverResult({component:r.component,manualFields:{},routeId:route.id,segmentId:route.segments[0].id,stationMm:station,point:pt(station),facing:r.component==='TEE'?'Y+':r.facing},hit);
 return createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{...buildInsertPayload(ctx,{}),id:'catalogue-fitting',...extra});
};
for(const type of ['VALVE','FLANGE','TEE','REDUCER','SUPPORT']){
 const row=source(type);assert.ok(row,'Missing actual source '+type);
 for(let i=0;i<5;i++)test(type+' actual source placement '+i,async()=>{
  const e=makeEngine();
  try{
   const size=i===4&&type!=='SUPPORT'?'9999':row.size||'100';
   const id=e.createPolyline([pt(0),pt(6000)],{size}),route=e.getRoutes().find(r=>r.id===id);
   const station=i===3?0:1000+i*500,cmd=command(row,route,station),before=e.getState().model;
   const preview=await e.previewFitting(cmd);
   assert.equal(e.getState().model,before,'Preview must not mutate model');
   assert.equal(preview.recordId,row.id);
   await e.executePrepared([cmd]);const actual=e.getRoutes().find(r=>r.id===id),record=actual.engineering.find(x=>x.id===cmd.payload.id);
   const component=e.getDerivedComponents().find(c=>c.id===record.id);
   assert.deepEqual(preview.geometry,component.geometry,'Preview geometry must match committed geometry');
   if(type==='SUPPORT'){assert.equal(actual.segments.length,1);assert.equal(preview.portCount,0);near(component.geometry.origin.x,station);}
   else if(i>=3){assert.equal(actual.segments.length,1);assert.equal(preview.portCount,0);assert.ok(preview.warnings.length);}
   else{assert.equal(actual.segments.length,2);assert.equal(preview.portCount,type==='TEE'?3:2);near(component.geometry.ep1.x,station-row.length/2);near(component.geometry.ep2.x,station+row.length/2);near(dist(component.geometry.ep1,component.geometry.ep2),row.length);if(type==='TEE')near(dist(component.geometry.cp,component.geometry.bp),row.branchCenterToEnd);}
   assert.equal(record.payload.catalogueRecordId,row.id);
   assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
  }finally{e.dispose();}
 });
}
for(const [i,type] of ['VALVE','FLANGE','TEE','REDUCER','VALVE'].entries())test('source replacement '+i+' '+type,async()=>{
 const e=makeEngine(),row=source(type),first=source('VALVE');
 try{
  const id=e.createPolyline([pt(0),pt(6000)],{size:first.size}),r=e.getRoutes().find(r=>r.id===id);
  await e.executePrepared([command(first,r,3000,{weight:999,valveBodyOdMm:999})]);
  const before=e.getState().model,old=e.getRoutes().find(r=>r.id===id),target=e.getDerivedComponents().find(c=>c.id==='catalogue-fitting');
  const repl=catalogueReplacement(row,target),cmd=createCommand(CommandTypes.REPLACE_PIPE_FITTING,repl.payload);
  const preview=await e.previewFitting(cmd);assert.equal(e.getState().model,before);
  await e.executePrepared([cmd]);const current=e.getRoutes().find(r=>r.id===id),next=current.engineering[0];
  assert.deepEqual(current.nodes,old.nodes);assert.deepEqual(current.segments,old.segments);assert.deepEqual(next.ports,old.engineering[0].ports);
  assert.equal(next.payload.catalogueRecordId,row.id);assert.notEqual(next.payload.weight,999);assert.equal(next.payload.valveBodyOdMm,undefined);
  assert.deepEqual(preview.geometry,e.getDerivedComponents().find(c=>c.id===target.id).geometry);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
 }finally{e.dispose();}
});
test('discovery aliases and contextual ranking do not authorize geometry',()=>{
 const index=createDiscoveryIndex(rows),found=index({text:'weld neck',context:{SIZE:'100',RATING:'150'}});
 assert.ok(found.length);assert.ok(found.every(x=>x.row.subtype==='WN'));assert.ok(found[0].compatibility.conflicts.length===0);
 assert.ok(index({text:'long radius elbow'}).length);
 assert.ok(index({text:'raised face gate class 150'}).length);
 assert.equal(resolver.resolveComponent({component:'VALVE',size:'9999',subtype:'GATE'}).resolved,null);
 const row=source('VALVE');assert.ok(contextCompatibility(row,{SIZE:'9999'}).conflicts.includes('Nominal size'));
});
