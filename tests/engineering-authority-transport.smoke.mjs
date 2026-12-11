import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {createRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {EngineeringWorkScheduler as ConfigurableScheduler} from '../runtime/engineering/work-scheduler.js';
import {authorityHydrationBatches,AuthorityHydration} from '../runtime/engineering/authority-hydration.js';
import {NormalizedModelStore} from '../editor/normalized-model-store.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';

test('queued real authority warm joins identical requests and promotes without replacing its seed',async()=>{
 const settings=createRuntimeSettings();settings.update({maxWorkers:2,reservedWorkers:1,maxBackground:1,hydrationThreshold:1,hydrationChunkSize:16});
 const scheduler=new ConfigurableScheduler({settings,cores:4,memoryGB:8});
 let starts=0,release;const occupying=scheduler.acquire({background:true,service:'occupied-background'},done=>{release=done;});
 const e=createRouteEngine({liveAuthority:{settings,scheduler,workerFactory:()=>{starts++;return liveWorker();},streamThreshold:1,hydrationChunkSize:16}});
 try{
  const id=e.createPolyline(Array.from({length:101},(_,i)=>({x:i*100,y:0,z:0}))),node=e.getActiveRoute().nodes[50].id;
  const first=e.warmActiveRoute({foreground:false}),second=e.warmActiveRoute({foreground:false});
  assert.equal(scheduler.snapshot().queued,1);assert.equal(starts,0);
  e.setReference(undefined); // same source descriptor must not revoke hydration
  const reference={kind:'pcf',name:'reference-only.pcf',components:[]};e.setReference(reference);
  const edit=e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:node,dz:40}}]);
  assert.equal(await first,true);assert.equal(await second,true);await edit;
  assert.equal(starts,1);assert.equal(e.getActiveRoute().nodes[50].z,40);
  assert.equal(e.getLastProfile().authority,'worker');assert.equal(e.getLastProfile().hydrationMs,0);
  assert.equal(e.getState().model.reference,reference);
  assert.equal(await e.undoAsync(),true);assert.equal(e.getActiveRoute().nodes[50].z,0);
 }finally{e.dispose();release?.();occupying();scheduler.dispose();}
});
test('project replacement cancels obsolete warm and never publishes its timing over the new project',async()=>{
 let starts=0;const e=createRouteEngine({liveAuthority:{workerFactory:()=>{starts++;return liveWorker();},streamThreshold:1,hydrationChunkSize:1}});
 try{
  e.createPolyline(Array.from({length:101},(_,i)=>({x:i*100,y:0,z:0})));
  const stale=e.warmActiveRoute();
  const fresh={id:'fresh-project-route',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:100,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],engineering:[],spec:{size:'100'}};
  e.replaceProject({model:{routes:[fresh],components:[],guides:[]},selection:{activeRouteId:fresh.id,ids:[fresh.id]}});
  const current=e.warmActiveRoute();
  assert.equal(await stale,false);assert.equal(await current,true);
  assert.equal(e.getAuthorityWarmProfile()?.complete,true);assert.equal(starts,2);
  await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:fresh.id,nodeId:'b',dz:30}}]);
  assert.equal(e.getActiveRoute().nodes[1].z,30);assert.equal(starts,2);
 }finally{e.dispose();}
});

import {packAuthorityHydrationBatch} from '../runtime/engineering/authority-hydration.js';
import {ProjectionRecords as IRProjectionRecords} from '../editor/persistent-projection-records.js';
test('IR projection counts survive sparse changes, repeated writes and append without retaining flattened arrays',()=>{
 const first=IRProjectionRecords.build(780,i=>i===0||i===511||i===779?{i}:null);
 const next=first.withChanges([[0,null],[256,{i:256}],[256,null],[512,{i:512}]]);
 const appended=next.append(1025,i=>i===1024?{i}:null);
 assert.equal(first.count,3);assert.equal(next.count,3);assert.equal(appended.count,4);
 assert.deepEqual([...first].map(x=>x.i),[0,511,779]);assert.deepEqual([...appended].map(x=>x.i),[511,512,779,1024]);
 assert.equal(first.pages[3],next.pages[3]);
});
test('IR transferable hydration preserves Float64 coordinates and source extensions without detaching authored records',async()=>{
 const settings=createRuntimeSettings();settings.update({hydrationThreshold:1,hydrationChunkSize:16,hydrationPublicationBudgetMs:1});
 const scheduler=new ConfigurableScheduler({settings,cores:4,memoryGB:8});
 let release;const occupied=scheduler.acquire({background:true,service:'occupied-background'},done=>{release=done;});
 const e=createRouteEngine({liveAuthority:{settings,scheduler,workerFactory:liveWorker}});
 try{
  const route={id:'typed',nodes:[{id:'a',x:123456789.12345678,y:-0,z:.1234567890123},{id:'b',x:123456889.12345678,y:0,z:.1234567890123}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],engineering:[],spec:{size:'100'}};
  const extended={...route,id:'extended',nodes:route.nodes.map(n=>({...n,authored:{source:'native',value:0}}))};
  e.replaceProject({model:{routes:[route,extended],components:[],guides:[]},selection:{activeRouteId:route.id,ids:[route.id]}});
  const before=e.getState(),receiver=new AuthorityHydration();let decoded,packedCount=0;
  for(const batch of authorityHydrationBatches(before,16)){
   const packed=packAuthorityHydrationBatch(batch);packedCount+=packed.packedNodes;
   const cloned=structuredClone(packed.packets,{transfer:packed.transfer});
   assert.ok(packed.transfer.every(buf=>buf.byteLength===0));
   for(const packet of cloned)decoded=receiver.accept(packet)||decoded;
  }
  assert.equal(packedCount,2);assert.deepEqual(decoded.model,before.model);assert.deepEqual(decoded.history,before.history);
  const background=e.warmActiveRoute({foreground:false});assert.equal(scheduler.snapshot().queued,1);
  assert.equal(await e.warmActiveRoute(),true);assert.equal(await background,true);
  const timing=e.getAuthorityWarmProfile();assert.equal(timing.hydrationPackedNodes,2);assert.equal(timing.hydrationTransferredBytes,48);
  assert.equal(scheduler.snapshot().active,1); // background lease is still held
  await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:route.id,nodeId:'b',dz:25}}]);
  assert.equal(e.getRoutes()[0].nodes[1].z,before.model.routes[0].nodes[1].z+25);
  assert.equal(e.getRoutes()[1],before.model.routes[1]);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getRoutes()[0].nodes,before.model.routes[0].nodes);
 }finally{e.dispose();release?.();occupied();scheduler.dispose();}
});

test('IR columnar segment transport preserves orientation, extension records and worker topology across history',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker,streamThreshold:1,hydrationChunkSize:3}});
 try{
  const routes=['plain','oriented','extended'].map(id=>({id,nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:100,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE',...(id==='plain'?{}:id==='oriented'?{orientation:'HORIZONTAL'}:{orientation:'HORIZONTAL',properties:{custom:{source:'retained'}}})}],engineering:[],spec:{size:'100'}}));
  e.replaceProject({model:{routes,components:[],guides:[]},selection:{activeRouteId:'plain',ids:['plain']}});
  const before=e.getState(),receiver=new AuthorityHydration();let decoded,count=0;
  for(const batch of authorityHydrationBatches(before,3)){
   const packed=packAuthorityHydrationBatch(batch);count+=packed.packedSegments;
   for(const packet of structuredClone(packed.packets,{transfer:packed.transfer}))decoded=receiver.accept(packet)||decoded;
  }
  assert.equal(count,2);assert.deepEqual(decoded.model,before.model);assert.equal(await e.warmActiveRoute(),true);assert.equal(e.getAuthorityWarmProfile().hydrationPackedSegments,2);
  await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:'oriented',nodeId:'b',dz:25}}]);
  assert.equal(e.getRoutes()[1].nodes[1].z,25);assert.equal(e.getRoutes()[2],before.model.routes[2]);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before.model);
  const table=new NormalizedModelStore(before.model);assert.equal(table.getRoute('extended'),before.model.routes[2]);assert.equal(table.getCollectionRecord('routes','extended'),before.model.routes[2]);
  const reordered={...before.model,routes:[before.model.routes[2],before.model.routes[0]]};table.publish(reordered);
  assert.equal(table.getRoute('oriented'),null);assert.equal(table.getRecord('extended','segments','s'),reordered.routes[0].segments[0]);
 }finally{e.dispose();}
});

test('IR cold scoped worker edits a large unconnected model without full seed; subsequent authority and history reconcile',async()=>{
 const settings=createRuntimeSettings();settings.update({coldScopedModelRecords:100,coldScopedRouteRecords:20,maxWorkers:2,reservedWorkers:1,maxBackground:1});
 const scheduler=new ConfigurableScheduler({settings,cores:4,memoryGB:8});let liveStarts=0,prepStarts=0,release;
 const occupied=scheduler.acquire({background:true,service:'maintenance'},r=>{release=r;});
 const e=createRouteEngine({liveAuthority:{settings,scheduler,workerFactory:()=>{liveStarts++;return liveWorker();}},preparation:{settings,scheduler,workerFactory:()=>{prepStarts++;return liveWorker('../runtime/engineering/route-preparation-worker.js');}}});
 try{
  const routes=Array.from({length:60},(_,i)=>({id:'cold'+i,nodes:[{id:'a',x:0,y:i*100,z:0},{id:'b',x:100,y:i*100,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],engineering:[],spec:{size:'100'}}));
  e.replaceProject({model:{routes,components:[],guides:[],connections:[]},selection:{activeRouteId:'cold0',ids:['cold0']}});
  const before=e.getState(),warm=e.warmActiveRoute({foreground:false});assert.equal(scheduler.snapshot().queued,1);
  await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:'cold0',nodeId:'b',dz:25}}]);assert.equal(await warm,false);
  assert.equal(liveStarts,0);assert.equal(prepStarts,1);assert.equal(e.getLastProfile().authority,'cold-scoped-preparation');assert.equal(e.getLastProfile().routeRecords,3);assert.equal(e.getRoutes()[0].nodes[1].z,25);
  assert.equal(e.getRoutes()[1],before.model.routes[1]);assert.equal(e.getRoutes()[0].nodes[0],before.model.routes[0].nodes[0]);
  await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:'cold0',nodeId:'b',dz:25}}]);assert.equal(prepStarts,1);assert.equal(liveStarts,0);
  assert.equal(await e.warmActiveRoute(),true);assert.equal(liveStarts,1);await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:'cold0',nodeId:'b',dz:25}}]);assert.equal(e.getLastProfile().authority,'worker');
  assert.equal(e.getRoutes()[0].nodes[1].z,75);for(let i=0;i<3;i++)assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before.model);for(let i=0;i<3;i++)assert.equal(await e.redoAsync(),true);assert.equal(e.getRoutes()[0].nodes[1].z,75);
 }finally{e.dispose();release?.();occupied();scheduler.dispose();}
});

test('UXML cold selected property edit uses scoped worker, preserves source ownership and unaffected route index',async()=>{
 const settings=createRuntimeSettings();settings.update({coldScopedModelRecords:100,coldScopedRouteRecords:20,maxWorkers:2,reservedWorkers:1,maxBackground:1});
 const scheduler=new ConfigurableScheduler({settings,cores:4,memoryGB:8});let liveStarts=0,prepStarts=0;
 const e=createRouteEngine({liveAuthority:{settings,scheduler,workerFactory:()=>{liveStarts++;return liveWorker();}},preparation:{settings,scheduler,workerFactory:()=>{prepStarts++;return liveWorker('../runtime/engineering/route-preparation-worker.js');}}});
 try{
  const routes=Array.from({length:60},(_,i)=>({id:'uxml:P'+i,nodes:[{id:'in',x:0,y:i*100,z:0},{id:'out',x:100,y:i*100,z:0}],segments:[{id:'source',from:'in',to:'out',kind:'PIPE',uxmlSourceId:'P'+i}],engineering:[],spec:{size:'100'}}));
  const source={version:1,graph:{components:{P0:{id:'P0',custom:{known:0,unknown:null}}},anchors:{}},projectionIds:[['route:uxml:P0:seg:source','P0']],managedLinks:[]};
  e.replaceProject({model:{routes,components:[],guides:[],connections:[],uxmlSource:source},selection:{ids:[],activeRouteId:routes[0].id}},{takeUxmlSourceOwnership:true});
  const before=e.getState().model;
  await e.executeAsync({type:'SET_ENGINEERING_PROPERTY',payload:{routeId:routes[0].id,segmentId:'source',key:'isonote',value:'SOURCE EDIT'}});
  assert.equal(liveStarts,0);assert.equal(prepStarts,1);assert.equal(e.getLastProfile().authority,'cold-scoped-preparation');
  assert.equal(e.getRoutes()[0].segments[0].properties.isonote,'SOURCE EDIT');assert.equal(e.getRoutes()[1],before.routes[1]);assert.equal(e.getState().model.uxmlSource,source);
  assert.equal(await e.warmActiveRoute(),true);assert.equal(liveStarts,1);
  assert.equal(await e.undoAsync(),true);assert.equal(e.getState().model.uxmlSource,source);assert.equal(e.getRoutes()[0].segments[0].properties?.isonote,undefined);
  assert.equal(await e.redoAsync(),true);assert.equal(e.getRoutes()[0].segments[0].properties.isonote,'SOURCE EDIT');assert.equal(e.getState().model.uxmlSource,source);
 }finally{e.dispose();scheduler.dispose();}
});


test('isolated UXML cold split uses scoped worker and replays exact history',async()=>{
 const settings=createRuntimeSettings();settings.update({coldScopedModelRecords:100,coldScopedRouteRecords:20,maxWorkers:2,reservedWorkers:1,maxBackground:1});
 const scheduler=new ConfigurableScheduler({settings,cores:4,memoryGB:8});let liveStarts=0,prepStarts=0;
 const e=createRouteEngine({liveAuthority:{settings,scheduler,workerFactory:()=>{liveStarts++;return liveWorker();}},preparation:{settings,scheduler,workerFactory:()=>{prepStarts++;return liveWorker('../runtime/engineering/route-preparation-worker.js');}}});
 try{
  const routes=Array.from({length:60},(_,i)=>({id:'uxml:P'+i,nodes:[{id:'in',x:0,y:i*100,z:0},{id:'out',x:100,y:i*100,z:0}],segments:[{id:'source',from:'in',to:'out',kind:'PIPE',uxmlSourceId:'P'+i}],engineering:[],spec:{size:'100'}}));
  e.replaceProject({model:{routes,components:[],guides:[],connections:[],uxmlSource:{version:1}},selection:{ids:[]}});
  const before=e.getState().model;
  await e.executeAsync({type:'ROUTE_SPLIT_SEGMENT',payload:{routeId:routes[0].id,segmentId:'source',point:{x:40,y:0,z:0}}});
  assert.equal(liveStarts,0);assert.equal(prepStarts,1);assert.equal(e.getLastProfile().authority,'cold-scoped-preparation');assert.equal(e.getRoutes()[0].segments.length,2);assert.equal(e.getRoutes()[1],before.routes[1]);assert.equal(e.getState().model.uxmlSource,before.uxmlSource);
  const split=e.getRoutes()[0];assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getRoutes()[0],before.routes[0]);assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getRoutes()[0],split);
 }finally{e.dispose();scheduler.dispose();}
});
