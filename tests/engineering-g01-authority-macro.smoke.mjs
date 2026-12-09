import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {executeMacro,executeMacroAsync,executeMacroScriptReportAsync} from '../macro/macro-engine.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {createRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {EngineeringWorkScheduler} from '../runtime/engineering/work-scheduler.js';
const point=(x,y=0,z=0)=>({x,y,z});
test('G01R2 actual macro support split and insertion commit atomically and follow the bound node',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
 try{
  const id=e.createPolyline([point(0),point(1000)]),initial=e.getState(),segment=e.getActiveRoute().segments[0].id,ctx={getRouteEngine:()=>e};
  const result=await executeMacroAsync('SUPPORT_ATTACH 500,0,0 ROUTE='+id+' SEGMENT='+segment+' KIND=REST NAME=PS-1',ctx);
  const state=e.getState(),support=e.getInlineComponents()[0];
  assert.equal(state.history.undoStack.length,initial.history.undoStack.length+1);
  assert.equal(e.getActiveRoute().segments.length,2);assert.equal(result.supportId,'PS-1');assert.equal(support.metadata.source.segmentId,segment);
  assert.deepEqual(support.metadata.portRefs.support,{routeId:id,nodeId:result.nodeId});
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,initial.model);
  assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model,state.model);
  await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:result.nodeId,dz:75}}]);
  assert.equal(e.getInlineComponents()[0].geometry.origin.z,75);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,state.model);
 }finally{e.dispose();}
});
test('G01R2 legacy support command reuses existing node and retains conflicting authored identity with warning',()=>{
 const e=createRouteEngine();try{
  const id=e.createPolyline([point(0),point(1000)]),before=e.getActiveRoute(),ctx={getRouteEngine:()=>e};
  const first=executeMacro('SUPPORT_ATTACH 1000,0,0 ROUTE='+id+' KIND=REST NAME=PS-1',ctx);
  const original=e.getInlineComponents()[0];
  const second=executeMacro('SUPPORT_ATTACH 0,0,0 ROUTE='+id+' KIND=REST NAME=PS-1',ctx);
  assert.equal(first.nodeId,before.nodes[1].id);assert.equal(second.nodeId,before.nodes[0].id);
  assert.notEqual(second.supportId,first.supportId);assert.match(second.warnings[0],/already exists/);
  assert.equal(e.getInlineComponents()[0],original);assert.equal(e.getActiveRoute(),before);
  assert.equal(e.undo(),true);assert.equal(e.getInlineComponents().length,1);
  const unchanged=e.getState();assert.throws(()=>executeMacro('SUPPORT_ATTACH 500,10,0 ROUTE='+id+' KIND=REST NAME=PS-2',ctx),/provide SEGMENT/);
  assert.equal(e.getState(),unchanged);
 }finally{e.dispose();}
});
test('G01R2 concurrent direct macro calls and script share ordered actual worker session',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});try{
  const ctx={getRouteEngine:()=>e,lastPoint:point(0)},script=executeMacroScriptReportAsync('LINE 0,0,0 100,0,0\nLINE @0,0,0 @100,0,0',ctx),third=executeMacroAsync('LINE @0,0,0 @100,0,0',ctx);
  const report=await script,result=await third;
  assert.equal(report.ok,true);assert.equal(report.results.length,2);
  const routes=e.getRoutes();assert.equal(routes.length,3);
  assert.deepEqual(routes.map(r=>[r.nodes[0].x,r.nodes[1].x]),[[0,100],[100,200],[200,300]]);
  assert.equal(e.getState().selection.activeRouteId,result.routeId);assert.equal((await executeMacroAsync('CURRENT_ROUTE',ctx)).routeId,result.routeId);assert.equal(ctx.lastPoint.x,300);
  assert.equal(e.getState().history.undoStack.length,3);
 }finally{e.dispose();}
});
test('G01R2 cancelled actual worker macro cannot report successful support or leave a split',async()=>{
 const settings=createRuntimeSettings();settings.update({maxWorkers:1});
 const scheduler=new EngineeringWorkScheduler({settings,cores:2,memoryGB:4});let release;
 const occupy=scheduler.acquire({service:'test-reserved'},done=>{release=done;});
 const e=createRouteEngine({liveAuthority:{settings,scheduler,workerFactory:liveWorker}});
 try{
  const id=e.createPolyline([point(0),point(1000)]),segment=e.getActiveRoute().segments[0].id,ctx={getRouteEngine:()=>e};
  const pending=executeMacroAsync('SUPPORT_ATTACH 500,0,0 ROUTE='+id+' SEGMENT='+segment+' KIND=REST NAME=PS-1',ctx);
  e.replaceProject({model:{routes:[],components:[],guides:[]},selection:{ids:[]}});release();
  await assert.rejects(pending,/cancelled|changed|relinquish/i);
  assert.equal(e.getRoutes().length,0);assert.equal(e.getInlineComponents().length,0);assert.equal(e.getState().history.undoStack.length,0);
 }finally{e.dispose();release?.();occupy();scheduler.dispose();}
});

test('IR-S2-C2 actual worker and macro use one hosted insertion and split contract',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});try{
  const id=e.createPolyline([point(0),point(1000)]),ctx={getRouteEngine:()=>e},segment=e.getActiveRoute().segments[0].id;
  const initial=e.getState().model;
  const result=await executeMacroAsync('BREAK_PIPE '+segment+' 500,100,0 ROUTE='+id,ctx);
  assert.equal(result.point.y,0);assert.ok(result.nodeId);assert.equal(e.getMetrics().totalLength,1000);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,initial);
  const after=await e.executeAsync({id:'hosted-insert-test',type:'INSERT_COMPONENT',payload:{id:'v',component:'VALVE',routeId:id,segmentId:segment,length:200,stationMm:500}});
  assert.ok(after);assert.equal(e.getMetrics().totalLength,800);assert.equal(e.getInlineComponents().length,0);
  assert.equal(e.getDerivedComponents().find(c=>c.id==='v').geometry.ep2.x,600);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,initial);
  await e.executePrepared([{id:'prepared-host-test',type:'INSERT_COMPONENT',payload:{id:'v2',component:'VALVE',routeId:id,segmentId:segment,length:200,stationMm:500}}]);
  assert.equal(e.getMetrics().totalLength,800);assert.equal(e.getActiveRoute().engineering.length,1);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,initial);
  const support=await executeMacroAsync('SUPPORT_ATTACH 750,80,0 ROUTE='+id+' SEGMENT='+segment+' KIND=REST NAME=projected-support',ctx);
  assert.ok(support.nodeId);assert.deepEqual(e.getInlineComponents()[0].geometry.origin,point(750));
  assert.equal(e.getMetrics().totalLength,1000);
 }finally{e.dispose();}
});
