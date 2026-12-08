import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {RouteSpatialClient} from '../runtime/engineering/spatial-client.js';
import {createRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {EngineeringWorkScheduler as ConfigurableScheduler} from '../runtime/engineering/work-scheduler.js';

test('A03 spatial background sync coalesces route scans and promotes queued updates for interactive query',async()=>{
 const settings=createRuntimeSettings(),scheduler=new ConfigurableScheduler({cores:4,memoryGB:8,settings});
 settings.update({maxWorkers:2,reservedWorkers:1,maxBackground:1});
 const messages=[],worker={postMessage:m=>messages.push(m),terminate(){}};
 const client=new RouteSpatialClient({workerFactory:()=>worker,deferUpdates:true,settings,scheduler});
 let release; scheduler.acquire({background:true,service:'recovery'},r=>{release=r;});
 try{
 const route=z=>({id:'r',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:100,y:0,z}],segments:[{id:'s',from:'a',to:'b'}]});
 client.sync([route(1)]);client.sync([route(2)]);client.sync([route(3)]);
 assert.equal(client.work.routeScans,0);await new Promise(r=>setTimeout(r,5));
 assert.equal(client.work.routeScans,0);assert.equal(messages.length,0);
 client.sync([route(4)]);const query=client.query({x:50,y:0,z:4});assert.equal(messages.length,1);assert.equal(client.work.routeScans,1);assert.equal(messages[0].upserts[0].b.z,4);
 worker.onmessage({data:{id:messages[0].id,revision:messages[0].revision}});assert.equal(messages[1].type,'query');
 worker.onmessage({data:{id:messages[1].id,revision:messages[1].revision,result:{hits:[]}}});assert.ok(await query);
 }finally{release?.();client.dispose();scheduler.dispose();}
});

test('A02 ordered source descriptor publication cannot discard a preceding durable route edit',async()=>{
 const engine=createRouteEngine();try{
 const id=engine.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{size:'100'}),node=engine.getActiveRoute().nodes[1].id;
 const edit=engine.executeAsync({type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:node,dz:30}});
 const source={kind:'pcf',name:'source.pcf',components:[]};
 await Promise.all([edit,engine.setReferenceAsync(source)]);
 assert.equal(engine.getActiveRoute().nodes[1].z,30);assert.equal(engine.getState().model.reference,source);
 }finally{engine.dispose();}
});

test('A03 idle-preferred recovery yields to interaction but cannot be deferred indefinitely',()=>{
 let now=1000;const settings=createRuntimeSettings(),scheduler=new ConfigurableScheduler({cores:4,memoryGB:8,settings,now:()=>now});
 settings.update({maxWorkers:2,reservedWorkers:1,maxBackground:1,interactiveWindowMs:100,backgroundMaxDelayMs:200});
 const started=[],releases=[];const job=name=>release=>{started.push(name);releases.push(release);};
 try{
 scheduler.markInteractive();scheduler.acquire({background:true,idlePreferred:true,service:'recovery'},job('recovery'));
 assert.deepEqual(started,[]);
 scheduler.acquire({priority:0,service:'authority'},job('edit'));assert.deepEqual(started,['edit']);releases[0]();
 now+=90;scheduler.markInteractive();scheduler.pump();assert.deepEqual(started,['edit']);
 now+=90;scheduler.markInteractive();scheduler.pump();assert.deepEqual(started,['edit']);
 now+=21;scheduler.markInteractive();scheduler.pump();assert.deepEqual(started,['edit','recovery']);
 releases[1]();assert.equal(scheduler.snapshot().queued,0);
 }finally{scheduler.dispose();}
});
