import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {createRouteEngine} from '../editor/route-engine.js';
import {createRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {EngineeringWorkScheduler as ConfigurableScheduler} from '../runtime/engineering/work-scheduler.js';
import {applyResolverResult,buildInsertPayload} from '../hud/hud-component-insert.js';
function liveWorker(){
 const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL('../runtime/engineering/live-authority-worker.js',import.meta.url).href}});
 const a={postMessage:m=>w.postMessage(m),terminate:()=>w.terminate()};w.on('message',data=>a.onmessage?.({data}));w.on('error',e=>a.onerror?.(e));return a;
}
import {publishedModelDelta as orderDelta,applyPublishedModelDelta as applyOrderDelta} from '../editor/published-model-delta.js';
test('sparse deletion publication preserves original routes, guides and components without shifted payloads',()=>{
 const a={id:'a',nodes:[],segments:[]},b={id:'b',nodes:[],segments:[]},g={id:'g',points:[]},h={id:'h',points:[]},c={id:'c'},d={id:'d'};
 const before={model:{routes:[a,b],guides:[g,h],components:[c,d]},selection:{ids:[]}};
 const after={...before,model:{routes:[b],guides:[h],components:[d]}};
 const delta=orderDelta(before,after);
 for(const k of ['routes','guides','components'])assert.deepEqual(delta.collections[k],[{id:before.model[k][0].id,position:null}]);
 const result=applyOrderDelta(before,structuredClone(delta));assert.deepEqual(result.model,after.model);assert.equal(result.model.routes[0],b);assert.equal(result.model.guides[0],h);assert.equal(result.model.components[0],d);
});
test('genuine reorder publication explicitly reuses immutable records across all three collections',()=>{
 const before={model:{routes:[{id:'a',nodes:[],segments:[]},{id:'b',nodes:[],segments:[]}],guides:[{id:'g',points:[]},{id:'h',points:[]}],components:[{id:'c'},{id:'d'}]},selection:{ids:[]}};
 const after={...before,model:Object.fromEntries(Object.entries(before.model).map(([k,rows])=>[k,[...rows].reverse()]))};
 const delta=orderDelta(before,after);
 for(const k of Object.keys(before.model)){assert.equal(delta.collections[k].length,2);assert.ok(delta.collections[k].every(x=>x.reuse===true&&!('value' in x)&&!('delta' in x)));}
 const result=applyOrderDelta(before,structuredClone(delta));for(const k of Object.keys(before.model)){assert.deepEqual(result.model[k],after.model[k]);assert.equal(result.model[k][0],before.model[k][1]);assert.equal(result.model[k][1],before.model[k][0]);}
});

import {StatelessEngineeringPool} from '../runtime/engineering/stateless-engineering-pool.js';
test('real stateless I/O worker pool bounds physical workers, reuses them and releases scheduler leases',async()=>{
 const settings=createRuntimeSettings({storage:{getItem:()=>null,setItem(){}}});settings.update({maxIoWorkers:2});
 const scheduler=new ConfigurableScheduler({cores:8,memoryGB:8,settings});let starts=0;
 const factory=()=>{starts++;const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL('../runtime/engineering/project-io-worker.js',import.meta.url).href}});const a={postMessage:(m,transfer)=>w.postMessage(m,transfer),terminate:()=>w.terminate()};w.on('message',data=>a.onmessage?.({data}));w.on('error',e=>a.onerror?.(e));return a;};
 const pool=new StatelessEngineeringPool({factory,scheduler,settings});try{
 const project={format:'engineering-2.5d-project',version:1,name:'Pool test',model:{routes:[],components:[],guides:[]},selection:{ids:[]}};
 const text=JSON.stringify(project),requests=Array.from({length:5},()=>pool.run('parse',{text}));
 assert.equal(pool.snapshot().workers,2);assert.equal(pool.snapshot().busy,2);assert.equal(pool.snapshot().queued,3);
 const results=await Promise.all(requests);for(const r of results)assert.deepEqual(r.project,project);
 assert.equal(starts,2);assert.equal(scheduler.snapshot().active,0);
 settings.update({maxIoWorkers:1});assert.equal(pool.snapshot().workers,1);
 assert.equal(await pool.run('serialize',{project}),text);assert.equal(starts,2);
 await assert.rejects(pool.run('unknown'),/Unsupported engineering I\/O operation/);
 assert.equal(scheduler.snapshot().active,0);
 }finally{pool.dispose();scheduler.dispose();}
});

import {editInsertionField} from '../hud/hud-component-insert.js';
test('manual fitting dimensions are field-specific; changing nominal identity removes stale catalog and manual dimensions',()=>{
 const result={ok:true,source:'master-db',resolved:{odMm:168.3,wallThicknessMm:7.11,length:100},warnings:[]};
 const ctx=applyResolverResult({component:'REDUCER',size:'150',manualFields:{}},result);
 const shell={resolveComponent:()=>({...result,warnings:['SIZE_FALLBACK']})};
 const manual=editInsertionField(ctx,'length','125',shell);
 assert.equal(manual.manualFields.length,'125');assert.equal(manual.manualFields.odMm,undefined);
 const next=editInsertionField(manual,'size','80',shell);assert.equal(buildInsertPayload(next,{}).odMm,undefined);assert.equal(next.length,'');assert.deepEqual(next.manualFields,{});
 const zero=editInsertionField({component:'FLANGE',manualFields:{}},'flangeBoltClockDeg','0',shell);assert.equal(buildInsertPayload(zero,{}).flangeBoltClockDeg,0);
});

test('eccentric reducer translates only the downstream closure, preserves parallel pipe and undo, and retains linked cases unresolved',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0},{x:2000,y:0,z:0}],{size:'150',odMm:200,wallThicknessMm:10}),r=e.getActiveRoute(),s=r.segments[0];
 await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{routeId:id,segmentId:s.id,id:'support',component:'SUPPORT',stationMm:800,supportType:'REST'}}]);
 const before=e.getActiveRoute(),payload={routeId:id,segmentId:s.id,id:'ER',component:'REDUCER',subtype:'ECCENTRIC',stationMm:500,length:200,branchSize:'80',reducerSmallOdMm:100,reducerSmallWallThicknessMm:5,eccentricFacing:'Z+'};
 await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload}]);let next=e.getActiveRoute(),fit=e.getDerivedComponents().find(c=>c.id==='ER');
 assert.equal(next.nodes.find(n=>n.id===r.nodes[0].id).z,0);assert.equal(next.nodes.find(n=>n.id===r.nodes[1].id).z,50);assert.equal(next.nodes.find(n=>n.id===r.nodes[2].id).z,50);assert.deepEqual(fit.geometry.reducerAxis,{x:1,y:0,z:0});
 assert.equal(fit.geometry.ep2.x-fit.geometry.ep1.x,200);assert.equal(fit.geometry.ep2.z-fit.geometry.ep1.z,50);assert.equal(e.getDerivedComponents().find(c=>c.id==='support').geometry.origin.z,50);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getActiveRoute(),before);
 const other=e.createPolyline([{x:2000,y:0,z:0},{x:3000,y:0,z:0}],{size:'80'}),rr=e.getRoutes().find(x=>x.id===other);
 await e.executeNetwork({type:'link',a:{routeId:id,nodeId:r.nodes[2].id},b:{routeId:other,nodeId:rr.nodes[0].id}});
 await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload}]);next=e.getRoutes().find(x=>x.id===id);assert.equal(next.segments.length,2);assert.equal(next.engineering.find(x=>x.id==='ER').ports,undefined);assert.match(next.engineering.find(x=>x.id==='ER').warning,/external attachment/);
 }finally{e.dispose();}
});

test('reducer outlet propagates only along matching inherited pipe records and retains explicit size boundary',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0},{x:2000,y:0,z:0},{x:3000,y:0,z:0},{x:4000,y:0,z:0}],{size:'150',odMm:200,wallThicknessMm:10}),r=e.getActiveRoute();
 const segments=r.segments.map((s,i)=>i===2?{...s,properties:{size:'100',odMm:125,wallThicknessMm:6}}:s);
 const model=e.getState().model;e.replaceProject({model:{...model,routes:[{...r,segments}]},selection:{activeRouteId:id,ids:[id]}});
 const before=e.getActiveRoute();
 await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{routeId:id,segmentId:segments[0].id,id:'R-out',component:'REDUCER',subtype:'CONCENTRIC',stationMm:500,length:200,branchSize:'80',reducerSmallOdMm:100,reducerSmallWallThicknessMm:5}}]);
 const next=e.getActiveRoute(),pipe=next.segments.find(s=>s.id===segments[1].id);assert.deepEqual(pipe.properties,{size:'80',odMm:100,wallThicknessMm:5});
 assert.equal(next.segments.find(s=>s.id===segments[2].id),before.segments[2]);assert.equal(next.segments.find(s=>s.id===segments[3].id),before.segments[3]);
 assert.match(next.engineering.find(x=>x.id==='R-out').warning,/Explicit downstream pipe specification retained/);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getActiveRoute(),before);
 }finally{e.dispose();}
});


test('join supports reverse-oriented plain chains and preserves support station, external link and undo',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});try{
 const a=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{size:'100'}),b=e.createPolyline([{x:2000,y:0,z:0},{x:1000,y:0,z:0}],{size:'100'});
 const ra=e.getRoutes().find(r=>r.id===a),rb=e.getRoutes().find(r=>r.id===b);
 await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{routeId:b,segmentId:rb.segments[0].id,id:'reverse-support',component:'SUPPORT',stationMm:250,supportType:'REST'}}]);
 const before=e.getRoutes();const result=await e.executeNetwork({type:'joinRoutes',a:{routeId:a,nodeId:ra.nodes[1].id},b:{routeId:b,nodeId:rb.nodes[1].id},toleranceMm:0});
 assert.equal(result.warnings.length,0);assert.equal(e.getRoutes().length,1);const r=e.getRoutes()[0];assert.equal(r.segments[0].to,r.segments[1].from);assert.equal(e.getDerivedComponents().find(c=>c.id==='reverse-support').geometry.origin.x,1750);assert.equal(r.engineering[0].anchor.fraction,.75);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getRoutes(),before);
 // Directional fitting remains intact; exact endpoints can still be linked.
 await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{routeId:b,segmentId:rb.segments[0].id,id:'valve',component:'VALVE',stationMm:500,length:100}}]);
 const current=e.getRoutes().find(r=>r.id===b),directional=await e.executeNetwork({type:'joinRoutes',a:{routeId:a,nodeId:ra.nodes[1].id},b:{routeId:b,nodeId:rb.nodes[1].id},toleranceMm:0});
 assert.equal(e.getRoutes().length,2);assert.equal(e.getRoutes().find(r=>r.id===b),current);assert.match(directional.warnings.join(';'),/directional/);assert.equal(e.getState().model.connections.length,1);
 }finally{e.dispose();}
});
