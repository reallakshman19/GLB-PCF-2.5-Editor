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

import {insertPipeAttachment} from '../core/engineering/pipe-attachments.js';
test('B01 projected split preserves the physical path and explicit reroute retains off-span support',()=>{
 const e=createRouteEngine();try{
 const route={id:'r',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:1000,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE',sourceRef:'native-s',properties:{tag:'P'}}],engineering:[]};
 insertPipeAttachment(route,{id:'S',component:'SUPPORT',segmentId:'s',stationMm:250,supportType:'REST'});
 e.replaceProject({model:{routes:[route],components:[],guides:[]},selection:{activeRouteId:'r'}});
 const before=e.getActiveRoute();e.splitSegment('r','s',{x:500,y:100,z:0});
 const after=e.getActiveRoute();assert.deepEqual(after.engineering[0].anchor,{segmentId:after.segments[0].id,fraction:.5});assert.deepEqual(after.engineering[0].lastPoint,{x:250,y:0,z:0});
 assert.equal(e.getMetrics().totalLength,1000);assert.equal(after.nodes.at(-1).y,0);
 assert.ok(after.segments.every(s=>s.sourceRef==='native-s'&&s.properties.tag==='P'));
 e.undo();assert.deepEqual(e.getActiveRoute(),before);
 e.execute({type:'ROUTE_REPLACE_SPAN',payload:{routeId:'r',segmentId:'s',points:[{x:500,y:100,z:0}]}});
 const rerouted=e.getActiveRoute();assert.equal(rerouted.engineering[0].anchor,null);assert.deepEqual(rerouted.engineering[0].lastPoint,{x:250,y:0,z:0});assert.match(rerouted.engineering[0].warning,/span replacement/);
 assert.ok(rerouted.segments.every(s=>s.sourceRef==='native-s'&&s.properties.tag==='P'));
 assert.ok(Math.abs(e.getMetrics().totalLength-2*Math.hypot(500,100))<1e-9);
 e.undo();assert.deepEqual(e.getActiveRoute(),before);
 }finally{e.dispose();}
});
test('B01 link and join outside tolerance preserve coordinates and warn without welding',async()=>{
 const e=createRouteEngine();try{
 const a=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{size:'100'}),b=e.createPolyline([{x:1100,y:0,z:0},{x:2000,y:0,z:0}],{size:'100'});
 const before=e.getRoutes(),p={routeId:a,nodeId:before[0].nodes[1].id},q={routeId:b,nodeId:before[1].nodes[0].id};
 await e.executeNetwork({type:'joinRoutes',a:p,b:q,toleranceMm:1});assert.equal(e.getRoutes(),before);assert.equal(e.getState().model.connections[0].gapAtLink,100);assert.match(e.getState().diagnostics.networkWarnings[0],/exceeds/);
 await e.undoAsync();await e.executeNetwork({type:'link',a:p,b:q,toleranceMm:1});assert.equal(e.getRoutes(),before);assert.match(e.getState().diagnostics.networkWarnings[0],/99.000 mm/);
 }finally{e.dispose();}
});
test('B02 isolated rotation transforms unresolved source geometry and retains support stations',()=>{
 const e=createRouteEngine();try{
 const route={id:'r',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:1000,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],engineering:[{id:'orphan',type:'SUPPORT',lastPoint:{x:100,y:50,z:0},payload:{point:{x:100,y:50,z:0}},anchor:null}]};
 e.replaceProject({model:{routes:[route],components:[],guides:[]},selection:{activeRouteId:'r'}});
 e.rotateNodes('r',{x:0,y:0,z:0},90,'Z');const r=e.getActiveRoute(),p=r.engineering[0].lastPoint;
 assert.ok(Math.abs(p.x+50)<1e-8);assert.ok(Math.abs(p.y-100)<1e-8);assert.equal(r.engineering[0].anchor,null);assert.deepEqual(r.engineering[0].payload.point,p);
 }finally{e.dispose();}
});

import {signedShellIntersectionVolume} from '../core/engineering/signed-shell-intersection.js';
test('B06 signed closed-shell intersection resolves a concave L prism and rotated/translated overlap',async()=>{
 const prism=(p,faces)=>{const n=p.length,points=[...p.map(([x,y])=>[x,y,0]),...p.map(([x,y])=>[x,y,1])],tris=[];
 for(const f of faces)tris.push(f.slice().reverse(),f.map(i=>i+n));
 for(let i=0;i<n;i++){const j=(i+1)%n;tris.push([i,j,j+n],[i,j+n,i+n]);}
 return tris.map(f=>({points:f.map(i=>points[i])}));};
 const l=prism([[0,0],[2,0],[2,1],[1,1],[1,2],[0,2]],[[0,1,2],[0,2,3],[0,3,5],[3,4,5]]);
 const square=(x,y)=>prism([[x,y],[x+1,y],[x+1,y+1],[x,y+1]],[[0,1,2],[0,2,3]]);
 const b=square(.5,.5),close=(x,v)=>assert.ok(x!==null&&Math.abs(x-v)<1e-7,x+' expected '+v);
 close(await signedShellIntersectionVolume(l,b),.75);close(await signedShellIntersectionVolume(b,l),.75);close(await signedShellIntersectionVolume(l,l),3);
 close(await signedShellIntersectionVolume(l,square(1,1)),0);close(await signedShellIntersectionVolume(l,square(4,4)),0);
 const transform=t=>t.map(f=>({points:f.points.map(([x,y,z])=>[1e5+(x-y)/Math.SQRT2,-1e5+(x+y)/Math.SQRT2,2e5+z])}));
 close(await signedShellIntersectionVolume(transform(l),transform(b)),.75);
 close(await signedShellIntersectionVolume(l,b.map(f=>({points:f.points.slice().reverse()}))),.75);
 assert.equal(await signedShellIntersectionVolume(l.slice(1),b),null);assert.equal(await signedShellIntersectionVolume(l,b,{budget:{remaining:1}}),null);
});

import {executeMacroAsync,executeMacroScriptReportAsync} from '../macro/macro-engine.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
import {Worker} from 'node:worker_threads';
function batchBLiveWorker(){
 const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL('../runtime/engineering/live-authority-worker.js',import.meta.url).href}});
 const a={postMessage:m=>w.postMessage(m),terminate:()=>w.terminate()};w.on('message',data=>a.onmessage?.({data}));w.on('error',e=>a.onerror?.(e));return a;
}
test('B07 live macro authored components commit atomically, persist, undo and report real errors',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:batchBLiveWorker}}),ctx={getRouteEngine:()=>e,getComponents:()=>e.getDerivedComponents(),defaultOD:100,defaultMat:'CS'};
 try{
 const first=await executeMacroAsync('PIPE 0,0,0 1000,0,0 OD=100 MAT=CS',ctx);
 assert.equal(first.committedToEngineering,true);assert.equal(e.getInlineComponents()[0].id,first.comp.id);
 const report=await executeMacroScriptReportAsync('ARRAY LAST 2 0,100,0\nUNKNOWN_COMMAND\nLABEL 0,0,0 "tag"',ctx,{stopOnError:false});
 assert.equal(report.results.length,3);assert.equal(report.results[0].ok,true);assert.equal(report.results[1].ok,false);assert.equal(report.results[2].ok,true);
 assert.equal(e.getInlineComponents().length,4);assert.equal(new Set(e.getInlineComponents().map(c=>c.id)).size,4);
 const saved=parseProject(serializeProject(createProject(e.getState()))).project;assert.deepEqual(saved.model.components,e.getInlineComponents());
 assert.equal(await e.undoAsync(),true);assert.equal(e.getInlineComponents().length,3);assert.equal(await e.undoAsync(),true);assert.equal(e.getInlineComponents().length,1);
 assert.equal(await e.redoAsync(),true);assert.equal(e.getInlineComponents().length,3);
 }finally{e.dispose();}
});

test('C01 live macro RUN creates one connected route with physical tangent trim, actual dimensions and undo',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:batchBLiveWorker}}),ctx={getRouteEngine:()=>e};
 try{
 const report=await executeMacroScriptReportAsync('ROUTE SIZE=100 OD=114.3 WALL=6 MAT=CS\nSTART 0,0,0\nRUN 1000,0,0\nELBOW 90 UP\nRUN 0,0,1000 RADIUS=150\nRUN 0,0,500\nEND',ctx,{stopOnError:false});
 assert.equal(report.ok,true,JSON.stringify(report.results.filter(x=>!x.ok)));assert.equal(e.getRoutes().length,1);assert.equal(e.getInlineComponents().length,0);
 const r=e.getRoutes()[0],components=e.getDerivedComponents(),bend=components.find(c=>c.type==='ELBOW');
 assert.equal(r.segments.length,3);assert.equal(r.engineering.length,1);assert.deepEqual(bend.geometry.ep1,{x:850,y:0,z:0});assert.ok(Math.hypot(bend.geometry.ep2.x-1000,bend.geometry.ep2.y,bend.geometry.ep2.z-150)<1e-9);assert.deepEqual(bend.geometry.cp,{x:1000,y:0,z:0});assert.equal(bend.geometry.odMm,114.3);
 assert.ok(Math.abs(components.filter(c=>c.type==='PIPE').reduce((sum,c)=>sum+Math.hypot(c.geometry.ep2.x-c.geometry.ep1.x,c.geometry.ep2.y-c.geometry.ep1.y,c.geometry.ep2.z-c.geometry.ep1.z),0)-2200)<1e-9);
 assert.equal(await e.undoAsync(),true);assert.equal(e.getRoutes()[0].segments.length,2);assert.equal(await e.undoAsync(),true);assert.equal(e.getRoutes()[0].segments.length,1);assert.equal(e.getRoutes()[0].engineering?.length||0,0);
 }finally{e.dispose();}
});
test('C02 explicit node continuation is independent of array tail; unknown elbow radius preserves full centerline',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:batchBLiveWorker}});try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0},{x:2000,y:0,z:0}],{size:'100',odMm:114.3,wallThicknessMm:6}),r=e.getActiveRoute();
 const next=await e.executeAsync({type:'ROUTE_SEGMENT_ADD',payload:{routeId:id,fromNodeId:r.nodes[1].id,to:{x:1000,y:400,z:0},bend:{id:'unknown'}}});
 assert.equal(next.segments.at(-1).from,r.nodes[1].id);assert.equal(next.segments[0],r.segments[0]);assert.equal(next.segments[1],r.segments[1]);assert.equal(next.engineering[0].ports,undefined);assert.match(next.engineering[0].warning,/retained/);
 }finally{e.dispose();}
});

import {solidMeshBoolean,booleanMeshObj} from '../core/engineering/solid-mesh-boolean.js';
import {orientedClosedIndices} from '../core/engineering/mesh-boolean-output.js';
function c04Prism(p,faces,z=0,Z=1){const n=p.length,points=[...p.map(([x,y])=>[x,y,z]),...p.map(([x,y])=>[x,y,Z])],tris=[];
 for(const f of faces)tris.push(f.slice().reverse(),f.map(i=>i+n));
 for(let i=0;i<n;i++){const j=(i+1)%n;tris.push([i,j,j+n],[i,j+n,i+n]);}
 return tris.map(f=>({points:f.map(i=>points[i])}));}
const c04Box=(x,y,z,X,Y,Z)=>c04Prism([[x,y],[X,y],[X,Y],[x,Y]],[[0,1,2],[0,2,3]],z,Z);
test('C04 solid mesh Boolean outputs closed indexed union, intersection and difference for concave shell',()=>{
 const a=c04Prism([[0,0],[2,0],[2,1],[1,1],[1,2],[0,2]],[[0,1,2],[0,2,3],[0,3,5],[3,4,5]]),b=c04Box(.5,.5,0,1.5,1.5,1);
 for(const [op,volume] of [['intersection',.75],['union',3.25],['difference',2.25]]){
  const r=solidMeshBoolean(a,b,op);assert.equal(r.complete,true,r.warning);assert.ok(orientedClosedIndices(r.indices));assert.ok(Math.abs(r.volumeM3-volume)<1e-7,op+' '+r.volumeM3);assert.ok(booleanMeshObj(r,op).includes('\nf '));
 }
 assert.equal(solidMeshBoolean(a.slice(1),b,'union').complete,false);
 assert.equal(solidMeshBoolean(a,b,'union',{maxWork:1}).complete,false);
});
test('C04 identical, disjoint, contained and rotated large-coordinate Boolean meshes',()=>{
 const a=c04Box(0,0,0,2,2,2),b=c04Box(.5,.5,.5,1,1,1),d=c04Box(3,0,0,4,1,1);
 const near=(r,v)=>{assert.equal(r.complete,true,r.warning);assert.ok(orientedClosedIndices(r.indices));assert.ok(Math.abs(r.volumeM3-v)<1e-7,String(r.volumeM3));};
 near(solidMeshBoolean(a,a,'intersection'),8);near(solidMeshBoolean(a,a,'difference'),0);near(solidMeshBoolean(a,d,'union'),9);near(solidMeshBoolean(a,d,'intersection'),0);near(solidMeshBoolean(a,b,'difference'),7.875);
 const transform=t=>t.map(({points})=>({points:points.map(([x,y,z])=>[1e5+(x-y)/Math.SQRT2,2e5+(x+y)/Math.SQRT2,3e5+z])}));
 near(solidMeshBoolean(transform(a),transform(c04Box(1,1,1,3,3,3)),'intersection'),1);
});

test('C02 cross-route explicit edits share one history record; compatible and conflicting displacements are preserved',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:batchBLiveWorker}});try{
 const a=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}]),b=e.createPolyline([{x:1000,y:0,z:0},{x:2000,y:0,z:0}]);
 const ra=e.getRoutes().find(r=>r.id===a),rb=e.getRoutes().find(r=>r.id===b),pa={routeId:a,nodeId:ra.nodes[1].id},pb={routeId:b,nodeId:rb.nodes[0].id};
 await e.executeNetwork({type:'link',a:pa,b:pb,toleranceMm:0});
 const edit=(p,dz)=>({type:'ROUTE_NODE_MOVE',payload:{...p,dz}}),before=e.getRoutes(),history=e.getState().history.undoStack.length;
 await e.executePrepared([edit(pa,50),edit(pb,50)]);assert.equal(e.getRoutes()[0].nodes[1].z,50);assert.equal(e.getRoutes()[1].nodes[0].z,50);assert.equal(e.getState().history.undoStack.length,history+1);
 await e.undoAsync();assert.deepEqual(e.getRoutes(),before);
 await e.executePrepared([edit(pa,20),edit(pb,80)]);assert.equal(e.getRoutes()[0].nodes[1].z,20);assert.equal(e.getRoutes()[1].nodes[0].z,80);assert.match(e.getState().diagnostics.networkWarnings.join(';'),/incompatible/);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getRoutes(),before);
 }finally{e.dispose();}
});
test('C01 repeated START begins a distinct route and RUN does not flatten entire model',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:batchBLiveWorker}}),ctx={getRouteEngine:()=>e};
 try{
 e.getDerivedComponents=()=>{throw Error('Unexpected full model materialization');};
 const report=await executeMacroScriptReportAsync('ROUTE OD=100 WALL=5\nSTART 0,0,0\nRUN 1000,0,0\nSTART 0,2000,0\nRUN 1000,0,0\nEND',ctx);
 assert.equal(report.ok,true,JSON.stringify(report.results.filter(x=>!x.ok)));assert.equal(e.getRoutes().length,2);assert.equal(e.getRoutes()[1].nodes[0].y,2000);assert.equal(ctx.lastEntities.length,1);
 }finally{e.dispose();}
});

test('C01 live direct macro preserves explicit OD and unknown bore/material, consumes only configured defaults, and copies current route geometry detached',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:batchBLiveWorker}}),ctx={getRouteEngine:()=>e,defaultOD:168.3,defaultMat:'CS'};
 try{
 const unknown=await executeMacroAsync('PIPE 0,0,0 1000,0,0',ctx);assert.equal(unknown.comp.geometry.odMm,undefined);assert.equal(unknown.comp.geometry.bore,null);assert.equal(unknown.comp.attributes.MATERIAL,undefined);assert.ok(unknown.warnings.length);
 await e.executeNetwork({type:'setProjectDefaults',values:{size:'100',odMm:114.3,wallThicknessMm:6,material:'SS'}});
 const known=await executeMacroAsync('PIPE 0,1000,0 1000,1000,0',ctx);assert.equal(known.comp.geometry.odMm,114.3);assert.equal(known.comp.geometry.wallThicknessMm,6);assert.equal(known.comp.attributes.MATERIAL,'SS');
 const reducer=await executeMacroAsync('REDUCER 0,2000,0 300,2000,0 OD1=200',ctx);assert.equal(reducer.comp.geometry.reducerSmallOdMm,undefined);assert.equal(reducer.comp.attributes.OD2,undefined);
 const created=await executeMacroAsync('POLYLINE 0,3000,0 1000,3000,0 OD=114.3 WALL=6',ctx),route=e.getRoutes().find(r=>r.id===created.routeId);
 await e.executeAsync({type:'ROUTE_NODE_MOVE',payload:{routeId:route.id,nodeId:route.nodes[1].id,dz:100}});
 const copied=await executeMacroAsync('ARRAY LAST 1 0,500,0',ctx),c=copied.comps[0];
 assert.equal(c.geometry.ep2.z,100);assert.equal(c.geometry.ep2.y,3500);assert.equal(c.geometry.odMm,114.3);assert.equal(c.attributes.ROUTE_ID,undefined);assert.equal(c.attributes.SEGMENT_ID,undefined);assert.equal(c.attributes.SOURCE,'macro-authored');
 assert.equal(e.getRoutes().length,1);
 }finally{e.dispose();}
});

test('C04-R Boolean consumes disjoint oriented shells and nested cavity boundary from previous result',()=>{
 const a=c04Box(0,0,0,2,2,2),b=c04Box(4,0,0,6,2,2),hole=c04Box(.5,.5,.5,1.5,1.5,1.5),probe=c04Box(.75,.75,.75,1.25,1.25,1.25);
 const assertVolume=(result,v)=>{assert.equal(result.complete,true,result.warning);assert.ok(orientedClosedIndices(result.indices));assert.ok(Math.abs(result.volumeM3-v)<1e-7,String(result.volumeM3));};
 const cavity=solidMeshBoolean(a,hole,'difference');assertVolume(cavity,7);
 const triangles=[];for(let i=0;i<cavity.indices.length;i+=3)triangles.push({points:cavity.indices.slice(i,i+3).map(id=>cavity.positions.slice(id*3,id*3+3))});
 const inside=solidMeshBoolean(triangles,probe,'intersection');assertVolume(inside,0);assert.deepEqual(inside.inputShells,[2,1]);
 assertVolume(solidMeshBoolean([...a,...b],c04Box(1,0,0,5,2,2),'intersection'),8);
 assert.equal(solidMeshBoolean([...a,...b.slice(1)],probe,'union').complete,false);
});

import {routeRecordDelta as appendDelta,applyRouteRecordDelta as applyAppendDelta} from '../core/engineering/route-record-delta.js';
import {EngineeringInventory as AppendInventory} from '../core/engineering/inventory.js';
import {RouteGroupReconciler as AppendReconciler} from '../js/renderer/route-group-reconciler.js';
import {routeSegmentRecords,updateLocalSpatialSegments} from '../runtime/engineering/spatial-segment-delta.js';
test('C06 append transport, inventory, renderer and spatial publication retain unchanged records',()=>{
 const before={id:'append',spec:{odMm:100,wallThicknessMm:5},nodes:Array.from({length:1001},(_,i)=>({id:'n'+i,x:i*100,y:0,z:0})),segments:Array.from({length:1000},(_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'})),engineering:[]};
 const after={...before,nodes:[...before.nodes,{id:'n1001',x:100100,y:0,z:0}],segments:[...before.segments,{id:'s1000',from:'n1000',to:'n1001',kind:'PIPE'}]};
 const delta=appendDelta(before,after);assert.equal(delta.appendOnly,true);assert.equal(delta.records.nodes.upserts.length,1);assert.equal(delta.records.segments.upserts.length,1);
 const replica=applyAppendDelta(before,delta);assert.equal(replica.nodes[0],before.nodes[0]);assert.equal(replica.segments[0],before.segments[0]);assert.deepEqual(replica,after);
 const inventory=new AppendInventory();inventory.updateRoute(before);const work=inventory.result().work.projectedComponents;inventory.updateRouteDelta(delta);const report=inventory.result();assert.equal(report.componentCount,1001);assert.equal(report.pipeLengthMm,100100);assert.equal(report.work.projectedComponents-work,1);
 const model={routes:[before],components:[],guides:[]},renderer=new AppendReconciler();renderer.reset(model);const diff=renderer.diff({...model,routes:[replica]});assert.equal(diff.added.length,1);assert.equal(diff.updated.length,0);assert.equal(diff.removedIds.length,0);
 const spatial=updateLocalSpatialSegments(before,replica,routeSegmentRecords(before));assert.equal(spatial.upserts.length,1);assert.equal(spatial.removedSegments.length,0);
});

import {projectChangeSet as appendProjectDelta} from '../core/engineering/project-format.js';
import {encodeRecoveryRecord as encodeAppendRecord,decodeRecoveryStack as decodeAppendStack} from '../core/engineering/compact-recovery-history.js';
import {makeHistoryDelta as appendHistoryDelta} from '../editor/route-history-delta.js';
test('C06 append recovery and undo history transfer only changed suffix, exact replay in both directions',()=>{
 const before={id:'long',spec:{odMm:100,wallThicknessMm:5},nodes:Array.from({length:1001},(_,i)=>({id:'n'+i,x:i*100,y:0,z:0})),segments:Array.from({length:1000},(_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'})),engineering:[]};
 const after={...before,nodes:[...before.nodes,{id:'n1001',x:100100,y:0,z:0}],segments:[...before.segments,{id:'s1000',from:'n1000',to:'n1001',kind:'PIPE'}]};
 const a={model:{routes:[before],components:[],guides:[]},selection:{ids:[]}},b={...a,model:{...a.model,routes:[after]}};
 const change=appendProjectDelta(a.model,b.model,{compact:true}).changes[0];assert.equal(change.routeDelta.appendOnly,true);assert.equal(change.value,undefined);
 const record={id:'history-append',meta:{deltaFormat:1},patch:appendHistoryDelta(a,b)},encoded=encodeAppendRecord(record);
 assert.equal(encoded.storageEncoding,'route-local-v1');assert.ok(JSON.stringify(encoded).length<1000);
 assert.deepEqual(decodeAppendStack([encoded],b.model,'before'),[record]);assert.deepEqual(decodeAppendStack([encoded],a.model,'after'),[record]);
 const invalid={...encoded.patch.model.routes[0].local.backward,records:{nodes:{upserts:[],removed:['n0']}}};
 assert.throws(()=>applyAppendDelta(after,invalid),/suffix/);
});

import {RecoveryTransfer,recoveryTransferPackets,recoveryTransferCount} from '../runtime/engineering/recovery-transfer.js';
test('C06 streamed recovery reconstructs exact route records and rejects partial stage without publication',()=>{
 const route={id:'long',nodes:Array.from({length:251},(_,i)=>({id:'n'+i,x:i,y:0,z:0})),segments:Array.from({length:250},(_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1)})),engineering:[],spec:{size:'100'}},changes=[{kind:'routes',id:route.id,value:route},{kind:'components',id:'c',value:{id:'c',type:'SUPPORT'}}];
 assert.equal(recoveryTransferCount(changes),503);
 const packets=[...recoveryTransferPackets(changes,100)],header={projectId:'p',revision:1,baseRevision:0,changeCount:2};
 assert.ok(packets.filter(p=>p.kind==='records').every(p=>p.records.length<=100));
 const staged=new RecoveryTransfer(header);for(const p of packets)staged.accept(structuredClone(p));assert.deepEqual(staged.finish(),{projectId:'p',revision:1,baseRevision:0,changes});
 const partial=new RecoveryTransfer(header);partial.accept(packets[0]);assert.throws(()=>partial.finish(),/Incomplete/);
});

import {buildEngineeringExportGraph as c08Graph} from '../formats/engineering/export-snapshot.js';
import {writeEngineeringPcf as c08Write} from '../formats/pcf/engineering-pcf-writer.js';
import {parsePcf as c08Parse} from '../domains/piping/parser.js';
import {pcfComponentsToCeg as c08Ceg} from '../formats/pcf/pcf-to-ceg.js';
import {cegToDxf as c08Dxf} from '../formats/dxf/ceg-to-dxf.js';
test('C08 PCF stable explicit topology and subtype roundtrip, including noncoincident links',()=>{
 const model={routes:[{id:'a',nodes:[{id:'a0',x:0,y:0,z:0},{id:'a1',x:100,y:0,z:0}],segments:[{id:'p',from:'a0',to:'a1'}],engineering:[],spec:{size:'100'}},{id:'b',nodes:[{id:'b0',x:105,y:0,z:0},{id:'b1',x:200,y:0,z:0}],segments:[{id:'p',from:'b0',to:'b1'}],engineering:[],spec:{size:'100'}}],components:[{id:'ecc',type:'ECCENTRIC-REDUCER',geometry:{ep1:{x:0,y:100,z:0},ep2:{x:300,y:150,z:0},bore:200,outletBore:100,odMm:200,reducerSmallOdMm:100,reducerAxis:{x:1,y:0,z:0}}}],connections:[{id:'gap',a:{routeId:'a',nodeId:'a1'},b:{routeId:'b',nodeId:'b0'}}]};
 const g=c08Graph({model}),file=c08Write(g),log={info(){},warn(){},error(){},count(){return 0;}},components=c08Parse(file.text,log),restored=c08Ceg(components).graph;
 assert.equal(restored.components.ecc.type,'ECCENTRIC-REDUCER');assert.equal(components.find(c=>c.id==='ecc').geometry.reducerSmallOdMm,100);
 const link=restored.topologyLinks.find(l=>l.metadata.connectionId==='gap');assert.ok(link);assert.deepEqual(link.anchorIds.map(id=>restored.anchors[id].point.x),[100,105]);
 const second=c08Ceg(c08Parse(c08Write(restored).text,log)).graph;assert.equal(second.topologyLinks.length,1);
 const guide=c08Ceg([{id:'guide',type:'GUIDE',geometry:{points:[{x:1,y:2,z:3},{x:4,y:5,z:6},{x:7,y:8,z:9}]}},{id:'unknown',type:'UNKNOWN',geometry:{}}]);
 assert.equal(guide.components[0].geometry.points.length,3);const warnings=[];const dxf=c08Dxf(guide.graph,{engineering:true,warnings});assert.equal(dxf.split('\n').filter(s=>s==='POLYLINE').length,1);assert.equal(dxf.split('\n').filter(s=>s==='VERTEX').length,3);assert.ok(!dxf.includes('UNSUPPORTED:unknown'));assert.ok(warnings.some(w=>w.includes('not an exact spline')));assert.ok(warnings.some(w=>w.includes('UNKNOWN')));
});

test('C07 bounded pipelined authority hydration commits only after ordered batch acknowledgments',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:batchBLiveWorker,streamThreshold:1,hydrationChunkSize:32,hydrationWindow:4}});
 try{
 const route={id:'pipelined',nodes:Array.from({length:401},(_,i)=>({id:'n'+i,x:i*100,y:0,z:0})),segments:Array.from({length:400},(_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'})),engineering:[],spec:{size:'100'}};
 e.replaceProject({model:{routes:[route],components:[],guides:[]},selection:{activeRouteId:route.id,ids:[]}});
 await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:route.id,nodeId:'n200',dz:20}}]);
 assert.equal(e.getRoutes()[0].nodes[200].z,20);assert.equal(e.getLastProfile().authority,'worker');assert.ok(e.getLastProfile().hydrationBatchCount>4);assert.equal(e.getLastProfile().hydrationPeak,4);assert.equal(await e.undoAsync(),true);assert.equal(e.getRoutes()[0].nodes[200].z,0);
 }finally{e.dispose();}
});

test('C06 transport failure retains durable edits and history without repeating preparation-worker timeout',async()=>{
 let starts=0,preparations=0;const traces=[];
 const e=createRouteEngine({liveAuthority:{workerFactory:()=>{starts++;throw Error('worker denied');}},preparation:{workerFactory:()=>{preparations++;throw Error('second worker should not start');}},onTrace:t=>traces.push(t)});
 try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{size:'100'}),node=e.getActiveRoute().nodes[1].id;
 for(const dz of [20,30])await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:node,dz}}]);
 assert.equal(e.getActiveRoute().nodes[1].z,50);assert.equal(starts,1);assert.equal(preparations,0);assert.equal(e.getLastProfile().authority,'local-fallback');assert.ok(traces.some(t=>t.event==='ENGINEERING_AUTHORITY_LOCAL_FALLBACK'));
 assert.equal(await e.undoAsync(),true);assert.equal(e.getActiveRoute().nodes[1].z,20);assert.equal(await e.redoAsync(),true);assert.equal(e.getActiveRoute().nodes[1].z,50);
 }finally{e.dispose();}
});

test('C08 live route tee trims real straight faces and supports explicit branch continuation and undo',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:batchBLiveWorker}}),ctx={getRouteEngine:()=>e};
 try{
 const report=await executeMacroScriptReportAsync('ROUTE SIZE=150 OD=168.3 WALL=7\nSTART 0,0,0\nRUN 1000,0,0\nTEE BRANCH-OD=114.3 BRANCH-WALL=6 BRANCH-SIZE=100 LENGTH=200 BRANCH=0,150,0 ID=T1\nRUN 1000,0,0\nEND\nTEE_BRANCH ID=T1 DELTA=0,500,0',ctx);
 assert.equal(report.ok,true,JSON.stringify(report.results.filter(x=>!x.ok)));const route=e.getRoutes()[0],c=e.getDerivedComponents().find(c=>c.id==='T1');
 assert.equal(route.segments.length,3);assert.equal(e.getInlineComponents().length,0);assert.deepEqual(c.geometry.ep1,{x:900,y:0,z:0});assert.deepEqual(c.geometry.ep2,{x:1100,y:0,z:0});assert.deepEqual(c.geometry.bp,{x:1000,y:150,z:0});
 const branch=route.segments.at(-1);assert.equal(branch.from,route.engineering[0].ports.branch);assert.equal(branch.properties.odMm,114.3);assert.equal(branch.properties.wallThicknessMm,6);assert.equal(branch.properties.size,'100');assert.equal(await e.undoAsync(),true);assert.equal(e.getRoutes()[0].segments.length,2);
 const invalid=await executeMacroScriptReportAsync('ROUTE OD=100 WALL=5\nSTART 0,1000,0\nRUN 1000,0,0\nTEE BRANCH-OD=50 ID=unresolved\nRUN 1000,0,0\nEND',ctx);
 assert.equal(invalid.ok,true);const last=e.getRoutes().at(-1);assert.equal(last.engineering[0].ports,undefined);assert.match(last.engineering[0].warning,/retained/);
 }finally{e.dispose();}
});

test('C07 warm profile records acknowledged physical-worker hydration stages separately from edit timing',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:batchBLiveWorker,streamThreshold:1,hydrationChunkSize:8,hydrationWindow:2}});try{
 e.createPolyline(Array.from({length:41},(_,i)=>({x:i*100,y:0,z:0})),{size:'100'});assert.equal(await e.warmActiveRoute(),true);const p=e.getAuthorityWarmProfile();assert.equal(p.complete,true);assert.ok(p.hydrationBatchCount>2);assert.equal(p.hydrationPeak,2);assert.ok(Number.isFinite(p.hydrationWorkerMs));assert.ok(Number.isFinite(p.hydrationPostMs));assert.equal(await e.warmActiveRoute(),true);assert.equal(e.getAuthorityWarmProfile(),p); // already ready; exact receipt retained, no repeated hydration
 }finally{e.dispose();}
});

import {RouteGroupReconciler as CompactReconciler} from '../js/renderer/route-group-reconciler.js';
import {projectImmutableRoute as compactProjection} from '../editor/immutable-route-projection.js';
test('PERF-03 immutable endpoint projections share coordinates and render index stores no redundant fingerprints',()=>{
 const e=createRouteEngine();try{
 const id=e.createPolyline(Array.from({length:1001},(_,i)=>({x:i*100,y:0,z:0})),{size:'100'}),r=e.getActiveRoute(),components=compactProjection(r),reconciler=new CompactReconciler();reconciler.reset(e.getState().model);
 assert.equal(components[0].geometry.ep2,components[1].geometry.ep1);assert.ok(Object.isFrozen(components[0].geometry.ep2));assert.equal(components[0].metadata.warnings,components[1].metadata.warnings);
 assert.equal(reconciler.groups.get('route:'+id).records.get(components[0].id),components[0]);
 e.moveNode(id,r.nodes[500].id,{dz:0.0000001});const next=compactProjection(e.getActiveRoute()),diff=reconciler.diff(e.getState().model);assert.equal(diff.updated.length,2);assert.equal(next[0],components[0]);assert.notEqual(next[499].geometry.ep2,components[499].geometry.ep2);assert.equal(components[499].geometry.ep2.z,0);
 const c={id:'inline',type:'VALVE',geometry:{},metadata:{warnings:['a']}},m={routes:[],components:[c],guides:[]};reconciler.reset(m);assert.equal(reconciler.diff({...m,components:[{...c,metadata:{warnings:['b']}}]}).updated.length,1);
 }finally{e.dispose();}
});

import {diffSpatialRouteRecords} from '../runtime/engineering/spatial-segment-delta.js';
import {NormalizedModelStore as ReducedAuthorityStore} from '../editor/normalized-model-store.js';
test('PERF-03 spatial revisions retain canonical route references and authority resolves child records on demand',()=>{
 const e=createRouteEngine();try{
 const id=e.createPolyline(Array.from({length:1001},(_,i)=>({x:i*100,y:0,z:0})),{size:'100'}),a=e.getActiveRoute(),store=new ReducedAuthorityStore(e.getState().model);
 assert.equal(store.getRoute(id),a);assert.equal(store.getCollectionRecord('routes',id),a);assert.equal(store.tables.get('routes').rows,e.getState().model.routes);assert.equal(store.getRecord(id,'nodes',a.nodes[100].id),a.nodes[100]);
 const initial=diffSpatialRouteRecords(null,a);assert.equal(initial.upserts.length,1000);assert.equal(initial.upserts[0].b,initial.upserts[1].a);
 e.moveNode(id,a.nodes[500].id,{dz:20});const b=e.getActiveRoute(),d=diffSpatialRouteRecords(a,b);assert.equal(d.upserts.length,2);assert.equal(d.removedSegments.length,0);assert.equal(d.upserts[0].b,d.upserts[1].a);
 store.publish(e.getState().model);assert.equal(store.getRecord(id,'nodes',a.nodes[500].id),b.nodes[500]);assert.equal(store.getRecord(id,'nodes',a.nodes[0].id),a.nodes[0]);
 const reverse=diffSpatialRouteRecords(b,a);assert.equal(reverse.upserts.length,2);assert.equal(reverse.upserts[0].b.z,0);
 const removed={...b,segments:b.segments.slice(1)};assert.deepEqual(diffSpatialRouteRecords(b,removed).removedSegments,[{routeId:id,segmentId:b.segments[0].id}]);
 }finally{e.dispose();}
});


import {EngineeringGeometryClient as VisibleGeometryClient} from '../runtime/engineering/geometry-client.js';
test('IR-F02 visible physical geometry runs beside occupied maintenance without fabricating interaction', {timeout:10000}, async()=>{
 const settings=createRuntimeSettings(),scheduler=new ConfigurableScheduler({cores:4,memoryGB:8,settings});
 settings.update({maxWorkers:2,reservedWorkers:1,maxBackground:1,maxGeometryWorkers:2});
 const workerFactory=()=>{const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL('../runtime/engineering/solid-geometry-worker.js',import.meta.url).href}});const adapter={postMessage:(m,transfer)=>w.postMessage(m,transfer),terminate:()=>w.terminate()};w.on('message',data=>adapter.onmessage?.({data}));w.on('error',error=>adapter.onerror?.(error));return adapter;};
 const client=new VisibleGeometryClient({scheduler,settings,workerFactory});let release;
 scheduler.acquire({background:true,service:'recovery'},r=>{release=r;});
 try{
  const component={id:'visible-reducer',type:'REDUCER',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},odMm:200,wallThicknessMm:10,reducerSmallOdMm:100,reducerSmallWallThicknessMm:5}};
  const maintenance=client.batches([component]);const pending=maintenance.next();
  assert.equal(scheduler.snapshot().queued,1);assert.deepEqual(scheduler.snapshot().services,['recovery']);
  const interaction=scheduler.interactiveUntil;
  const visible=client.batches([component],{render:true,visible:true});const first=await visible.next();
  assert.equal(first.value.records[0].id,component.id);assert.ok(first.value.records[0].geometries[0].positions.length>0);
  assert.equal(scheduler.interactiveUntil,interaction);assert.equal(scheduler.snapshot().queued,1);assert.deepEqual(scheduler.snapshot().services,['recovery']);
  release();release=null;const second=await pending;assert.equal(second.value.records[0].id,component.id);
 }finally{release?.();client.dispose();scheduler.dispose();}
});

import {immutableSegmentSpecification} from '../editor/immutable-route-projection.js';
import {segmentSpecificationProjection,routeSegmentToComponent} from '../editor/route-engine-utils.js';
test('IR repeated immutable specification projections preserve override, null, density and occurrence ownership semantics',()=>{
 const spec={size:'100',odMm:114.3,wallThicknessMm:6,material:'CS',materialDensityKgM3:7850,custom:{TAG:'shared',insulationThickness:0},reducerAxis:{x:1,y:0,z:0}},override={material:'SS',wallThicknessMm:null,custom:{TAG:'override'}};
 const base=immutableSegmentSpecification(spec),changed=immutableSegmentSpecification(spec,override);
 assert.equal(base,immutableSegmentSpecification(spec));assert.equal(changed,immutableSegmentSpecification(spec,override));assert.deepEqual(changed,segmentSpecificationProjection(spec,override));assert.notEqual(immutableSegmentSpecification({...spec}),base);
 assert.equal(changed.attributes.MATERIAL,'SS');assert.equal(changed.attributes['MATERIAL-DENSITY-KG-M3'],undefined);assert.equal(changed.physical.wallThicknessMm,undefined);assert.equal(changed.attributes.TAG,'override');
 const route={id:'props',spec,nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:100,y:0,z:0},{id:'c',x:200,y:0,z:0}],segments:[{id:'s1',from:'a',to:'b',kind:'PIPE'},{id:'s2',from:'b',to:'c',kind:'PIPE'}],engineering:[]};
 const [a,b]=compactProjection(route);assert.notEqual(a.attributes,b.attributes);assert.notEqual(a.geometry.reducerAxis,b.geometry.reducerAxis);a.attributes.TAG='occurrence';a.geometry.reducerAxis.x=9;assert.equal(b.attributes.TAG,'shared');assert.equal(b.geometry.reducerAxis.x,1);
 const mutable=routeSegmentToComponent(route,route.segments[0],{a:route.nodes[0],b:route.nodes[1]});route.spec.odMm=168.3;assert.equal(routeSegmentToComponent(route,route.segments[0],{a:route.nodes[0],b:route.nodes[1]}).geometry.odMm,168.3);assert.equal(mutable.geometry.odMm,114.3);
});

test('C01/C02 independent reversed exterior shells normalize without cancelling material; nested cavity polarity is retained',()=>{
 const left=c04Box(0,0,0,2,2,2),right=c04Box(4,0,0,5,1,1),reversed=right.map(({points})=>({points:points.slice().reverse()})),outside=c04Box(10,0,0,11,1,1);
 const near=(r,v)=>{assert.equal(r.complete,true,r.warning);assert.ok(orientedClosedIndices(r.indices));assert.ok(Math.abs(r.volumeM3-v)<1e-7,String(r.volumeM3));};
 near(solidMeshBoolean([...left,...reversed],outside,'union'),10);
 near(solidMeshBoolean([...left,...reversed],c04Box(3,-1,-1,6,2,2),'intersection'),1);
 const hole=c04Box(.5,.5,.5,1.5,1.5,1.5),cavity=hole.map(({points})=>({points:points.slice().reverse()}));
 near(solidMeshBoolean([...left,...cavity,...reversed],outside,'difference'),8);
 const wrong=solidMeshBoolean([...left,...hole],outside,'union');assert.equal(wrong.complete,false);assert.match(wrong.warning,/cavity winding/);
 const touch=c04Box(2,0,0,3,2,2);near(solidMeshBoolean(left,touch,'union'),12);near(solidMeshBoolean(left,touch,'intersection'),0);
 const translated=rows=>rows.map(({points})=>({points:points.map(p=>p.map(v=>v+1000000))}));
 near(solidMeshBoolean(translated([...left,...cavity]),translated(outside),'union'),8);
 assert.equal(solidMeshBoolean(left.slice(1),outside,'union').complete,false);
});

import {analyzeMeshContacts as shellContact} from '../core/engineering/mesh-surface-contact.js';
test('C02R multi-shell contact and volume detect partial containment without filling a cavity',async()=>{
 const outer=c04Box(0,0,0,2,2,2),hole=c04Box(.5,.5,.5,1.5,1.5,1.5).map(({points})=>({points:points.slice().reverse()})),remote=c04Box(4,0,0,5,1,1).map(({points})=>({points:points.slice().reverse()}));
 const probe=c04Box(.1,.1,.1,.3,.3,.3),voidProbe=c04Box(.75,.75,.75,1.25,1.25,1.25),far=c04Box(8,0,0,9,1,1);
 const source=[...outer,...hole,...remote],multi=[...probe,...far],geom=rows=>{const positions=rows.flatMap(r=>r.points.flat());const bounds=[...([0,1,2].map(k=>Math.min(...rows.flatMap(r=>r.points.map(p=>p[k]))))),...([0,1,2].map(k=>Math.max(...rows.flatMap(r=>r.points.map(p=>p[k])))))];return {positions,indices:null,bounds};};
 const entities=[{id:'assembly',type:'VALVE',parts:[{geometry:0,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}]},{id:'probe',type:'VALVE',parts:[{geometry:1,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}]}];
 const result=await shellContact({entities,geometries:[geom(source),geom(multi)]},{maxSignedVolumeWork:5000000});
 assert.equal(result.rows.length,1);assert.equal(result.rows[0].code,'MESH_PARTIAL_CONTAINMENT');assert.equal(result.rows[0].containedId,'probe');
 const actual=await signedShellIntersectionVolume(source,multi,{budget:{remaining:5000000}});assert.ok(actual!==null&&Math.abs(actual-.008)<1e-8,String(actual));
 const cavity=await shellContact({entities,geometries:[geom(source),geom(voidProbe)]});assert.equal(cavity.rows.length,0);assert.equal(await signedShellIntersectionVolume(source,voidProbe,{budget:{remaining:5000000}}),0);
 assert.equal(await signedShellIntersectionVolume([...outer,...hole.map(({points})=>({points:points.slice().reverse()}))],probe),null);
});

test('C03/C04 PCF native roundtrip retains blind type, authored flange dimensions, valve subtype, ellipse clock and sleeve table',()=>{
 const fixtures=[
  {id:'blind-native',type:'BLIND-FLANGE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:30},flangeOdMm:300,flangeThicknessMm:30,flangeBoltCircleMm:240,flangeBoltHoleMm:20,flangeBoltCount:8,flangeBoltClockDeg:0},attributes:{},metadata:{}},
  {id:'elliptic-native',type:'CONTROL-VALVE',geometry:{ep1:{x:0,y:1000,z:0},ep2:{x:300,y:1000,z:0},faceToFaceMm:300,valveProfile:'ELLIPTICAL_SECTIONED',valveSectionClockDeg:45,valveSections:'0,200,160,100,80\n150,240,180,110,90\n300,200,160,100,80',valveTrimSections:'50,60,40;250,60,40'},attributes:{},metadata:{}}
 ];
 const file=c08Write(c08Ceg(fixtures).graph),log={info(){},warn(){},error(){},count(){return 0;}};
 const rows=c08Parse(file.text,log);assert.equal(rows.length,2);
 for(const c of fixtures){const actual=rows.find(r=>r.id===c.id);assert.equal(actual.type,c.type);for(const [k,v] of Object.entries(c.geometry))assert.deepEqual(actual.geometry[k],v,k);}
});

test('C07 live split preserves authored support, external endpoint links, explicit identity and atomic history',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:batchBLiveWorker}});
 try{
  const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0},{x:2000,y:0,z:0},{x:3000,y:0,z:0}],{size:'100',odMm:114.3,wallThicknessMm:6}),other=e.createPolyline([{x:3000,y:0,z:0},{x:4000,y:0,z:0}],{size:'100'});
  const r=e.getRoutes().find(r=>r.id===id),q=e.getRoutes().find(r=>r.id===other);
  const withSupport={...r,engineering:[{id:'support-split',type:'SUPPORT',anchor:{segmentId:r.segments[2].id,fraction:.25},payload:{id:'support-split',type:'SUPPORT',supportType:'REST',supportName:'SPLIT-SUPPORT'}}]};
  e.replaceProject({model:{routes:[withSupport,q],components:[],connections:[{id:'external',a:{routeId:id,nodeId:r.nodes[3].id},b:{routeId:other,nodeId:q.nodes[0].id},gapAtLink:0}]},selection:{activeRouteId:id,ids:[id]}});
  const before=e.getState().model,original=e.getDerivedComponents(),cut=r.nodes[1].id,seed=r.segments[1].id;
  const result=await e.executeNetwork({type:'splitRoute',routeId:id,nodeId:cut,segmentId:seed,newRouteId:'partition',newNodeId:'partition-cut',connectionId:'partition-link'});
  assert.equal(e.getLastProfile().authority,'worker');assert.equal(result.warnings.length,0);
  const next=e.getState().model,part=next.routes.find(r=>r.id==='partition');assert.equal(next.routes.length,3);assert.equal(part.segments.length,2);assert.equal(part.engineering[0].id,'support-split');assert.equal(part.engineering[0].anchor.fraction,.25);assert.equal(next.connections.find(l=>l.id==='external').a.routeId,'partition');assert.equal(next.connections.find(l=>l.id==='partition-link').gapAtLink,0);
  const after=e.getDerivedComponents();assert.deepEqual(after.find(c=>c.id==='support-split').geometry.origin,original.find(c=>c.id==='support-split').geometry.origin);assert.equal(after.filter(c=>c.type==='PIPE').length,4);
  await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:cut,dz:25}}]);assert.equal(e.getRoutes().find(r=>r.id==='partition').nodes.find(n=>n.id==='partition-cut').z,25);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,next);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model,next);
 }finally{e.dispose();}
});
import {prepareRouteSplit as testRouteSplit} from '../core/engineering/split-route-records.js';
test('C07 route split does not lose a derived elbow or divide a rigid authored port group',()=>{
 const base={id:'cut',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:100,y:0,z:0},{id:'c',x:100,y:100,z:0}],segments:[{id:'s1',from:'a',to:'b'},{id:'s2',from:'b',to:'c'}],engineering:[]};
 const capture=route=>({originals:[route],command:{type:'splitRoute',routeId:'cut',nodeId:'b',segmentId:'s2'},connections:[],components:[]});
 const corner=testRouteSplit(capture(base));assert.equal(corner.routes.length,0);assert.match(corner.warnings[0],/derived elbow/);
 const fitting=testRouteSplit(capture({...base,engineering:[{id:'f',ports:{runIn:'b',runOut:'c'}}]}));assert.equal(fitting.routes.length,0);assert.match(fitting.warnings[0],/authored fitting/);
 const straight={...base,nodes:[base.nodes[0],base.nodes[1],{id:'c',x:200,y:0,z:0}]};const valid=testRouteSplit(capture(straight));assert.equal(valid.routes.length,2);assert.equal(valid.connections.length,1);
});

test('C06 transformed physical frames survive native PCF without re-deriving world azimuth',()=>{
 const c={id:'rotated-valve',type:'VALVE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:300},faceToFaceMm:300,valveProfile:'ELLIPTICAL_SECTIONED',valveSectionClockDeg:25,valveSections:'0,200,160,100,80;300,200,160,100,80',fittingRadialReference:{x:0.6,y:0.8,z:0}},attributes:{},metadata:{}};
 const support={id:'rotated-support',type:'SUPPORT',geometry:{origin:{x:1,y:2,z:3},supportProfile:'RECTANGULAR_PLATE',supportPlateLengthMm:300,supportPlateWidthMm:200,supportPlateThicknessMm:20,supportPlateOffsetMm:-150,supportPlateAzimuthDeg:0,supportPlateNormal:{x:1,y:0,z:0},supportPlateLengthDirection:{x:0,y:0,z:1}},attributes:{},metadata:{}};
 const rows=c08Parse(c08Write(c08Ceg([c,support]).graph).text,{info(){},warn(){},error(){},count(){return 0;}});
 for(const fixture of [c,support]){const actual=rows.find(r=>r.id===fixture.id);assert.ok(actual);for(const [k,v] of Object.entries(fixture.geometry))assert.deepEqual(actual.geometry[k],v,k);}
});

import {createDerivedSolid,derivedSolidVolume} from '../core/engineering/derived-solid.js';
import {createProject as solidProject,serializeProject as serializeSolid,parseProject as parseSolid} from '../core/engineering/project-format.js';
test('C10 independent Boolean solid is undoable, portable and excluded from piping inventory',async()=>{
 const result=solidMeshBoolean(c04Box(10000,10000,10000,10002,10002,10002),c04Box(10001,10001,10001,10003,10003,10003),'intersection');
 const c=createDerivedSolid(result,{id:'derived-1',operation:'intersection',a:'a',b:'b'});assert.ok(c);assert.ok(Math.abs(derivedSolidVolume(c.geometry.solidMesh)-1)<1e-8);
 const e=createRouteEngine({liveAuthority:{workerFactory:batchBLiveWorker}});try{
  e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{odMm:100,wallThicknessMm:5});const before=e.getState().model;
  await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[c]},meta:{source:'test'}});
  assert.equal(e.getRoutes()[0],before.routes[0]);assert.deepEqual(e.getInlineComponents()[0],c);
  const restored=parseSolid(serializeSolid(solidProject(e.getState()))).project.model;assert.deepEqual(restored.components[0],c);
  const rows=c08Parse(c08Write(c08Ceg([c]).graph).text,{info(){},warn(){},error(){},count(){return 0;}});assert.equal(rows[0].type,'DERIVED-SOLID');assert.deepEqual(rows[0].geometry.solidMesh,c.geometry.solidMesh);assert.deepEqual(rows[0].geometry.origin,c.geometry.origin);
  const inventory=new AppendInventory();inventory.updateRoute(before.routes[0]);inventory.updateInline([c]);assert.equal(inventory.result().componentCount,1);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getInlineComponents()[0],c);
 }finally{e.dispose();}
 assert.equal(createDerivedSolid(solidMeshBoolean(c04Box(0,0,0,1,1,1),c04Box(2,2,2,3,3,3),'intersection'),{id:'empty',a:'a',b:'b',operation:'intersection'}),null);
 assert.equal(derivedSolidVolume({...c.geometry.solidMesh,indices:c.geometry.solidMesh.indices.slice(3)}),null);
});

test('C08 native PCF roundtrip preserves multi-part support definition and rotated frame',()=>{
 const c={id:'S-assembly-native',type:'SUPPORT',geometry:{origin:{x:100,y:200,z:300},supportProfile:'BOX_ASSEMBLY',supportPlateNormal:{x:1,y:0,z:0},supportPlateLengthDirection:{x:0,y:1,z:0},supportAssemblySections:'0,0,-10,200,100,20\n0,0,-50,40,40,100'},attributes:{'SUPPORT-NAME':'S-1'},metadata:{}};
 const [row]=c08Parse(c08Write(c08Ceg([c]).graph).text,{info(){},warn(){},error(){},count(){return 0;}});
 assert.equal(row.id,c.id);for(const [key,v] of Object.entries(c.geometry))assert.deepEqual(row.geometry[key],v,key);
});

test('E01 actual worker moves and rotates independent derived solid without changing operands or history',async()=>{
 const m={version:1,operation:'intersection',operands:['A','B'],positionsMm:[0,0,0,100,0,0,0,100,0,0,0,100],indices:[0,2,1,0,1,3,1,2,3,0,3,2],basis:'fixture'},c={id:'E-solid',type:'DERIVED-SOLID',geometry:{origin:{x:1e9,y:2e9,z:3e9},solidMesh:m},attributes:{}},source={id:'A',type:'SUPPORT',geometry:{origin:{x:1,y:2,z:3}},attributes:{}};
 const e=createRouteEngine({liveAuthority:{workerFactory:batchBLiveWorker}});try{
  e.replaceProject({model:{routes:[],components:[source,c],guides:[]},selection:{ids:[c.id]}});
  const start=e.getState().model,original=e.getInlineComponents()[1],volume=derivedSolidVolume(original.geometry.solidMesh);
  await e.executeAsync({type:'TRANSFORM_DERIVED_SOLID',payload:{id:c.id,operation:'translate',delta:{x:10,y:-20,z:30}}});
  const moved=e.getInlineComponents()[1];assert.deepEqual(moved.geometry.origin,{x:1e9+10,y:2e9-20,z:3e9+30});assert.deepEqual(moved.geometry.solidMesh,m);assert.equal(moved.geometry.solidMesh,original.geometry.solidMesh);assert.equal(e.getInlineComponents()[0],start.components[0]);
  await e.executeAsync({type:'TRANSFORM_DERIVED_SOLID',payload:{id:c.id,operation:'rotate',axis:{x:1,y:2,z:3},angle:63}});
  const rotated=e.getInlineComponents()[1];assert.ok(Math.abs(derivedSolidVolume(rotated.geometry.solidMesh)-volume)<1e-12);assert.deepEqual(rotated.geometry.solidMesh.operands,['A','B']);assert.notDeepEqual(rotated.geometry.solidMesh.positionsMm,m.positionsMm);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getInlineComponents()[1],moved);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,start);assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getInlineComponents()[1],moved);
 }finally{e.dispose();}
});
