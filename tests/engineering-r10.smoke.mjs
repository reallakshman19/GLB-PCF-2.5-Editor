import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {projectChangeSet,assembleProject} from '../core/engineering/project-format.js';
import {historyChangeSet} from '../core/engineering/history-storage.js';
import {applyRouteRecordDelta} from '../core/engineering/route-record-delta.js';
import {Worker} from 'node:worker_threads';
function realWorker(){
 const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL('../runtime/engineering/route-preparation-worker.js',import.meta.url).href}});
 const a={postMessage:m=>w.postMessage(m),terminate:()=>w.terminate()};w.on('message',data=>a.onmessage?.({data}));w.on('error',e=>a.onerror?.(e));return a;
}
test('real warm worker reuses exact route and reports transaction stage timings',async()=>{
 const profiles=[],e=createRouteEngine({preparation:{workerFactory:realWorker},onProfile:p=>profiles.push(p)});
 try{const id=e.createPolyline([{x:0,y:0,z:0},{x:100,y:0,z:0},{x:200,y:0,z:0}]);
 assert.equal(await e.warmActiveRoute(),true);
 const old=e.getActiveRoute();await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:old.nodes[1].id,dz:50}}]);
 assert.equal(e.getActiveRoute().nodes[1].z,50);assert.equal(profiles.length,1);assert.ok(profiles[0].preparationMs>=0);
 }finally{e.dispose();}
});
test('compact recovery writes local route and history deltas and restores mixed undo/redo',()=>{
 const e=createRouteEngine();try{
 const id=e.createPolyline(Array.from({length:1001},(_,i)=>({x:i*100,y:0,z:0})));
 const first=e.getState();e.moveNode(id,e.getActiveRoute().nodes[500].id,{dz:100});
 const second=e.getState(),delta=projectChangeSet(first.model,second.model,{compact:true});
 assert.ok(delta.changes[0].routeDelta);assert.ok(JSON.stringify(delta.changes).length<2000);
 assert.deepEqual(applyRouteRecordDelta(first.model.routes[0],delta.changes[0].routeDelta),second.model.routes[0]);
 e.moveNode(id,e.getActiveRoute().nodes[501].id,{dz:75});e.undo();
 const state=e.getState(),history=historyChangeSet(null,state.history,{compact:true}),model=projectChangeSet(null,state.model);
 assert.equal(history.changes.filter(c=>c.value.storageEncoding).length,2);
 const restored=assembleProject({...model,name:'Recovered',selection:state.selection,historyManifest:history.manifest},[...model.changes,...history.changes]);
 assert.deepEqual(restored.warnings,[]);assert.deepEqual(restored.project.history.undoStack,state.history.undoStack);assert.deepEqual(restored.project.history.redoStack,state.history.redoStack);
 e.replaceProject(restored.project);assert.equal(e.redo(),true);assert.equal(e.getActiveRoute().nodes[501].z,75);e.undo();e.undo();assert.equal(e.getActiveRoute().nodes[500].z,0);
 }finally{e.dispose();}
});

import {executeMacroAsync} from '../macro/macro-engine.js';
test('auxiliary commands execute through real worker and preserve unrelated route identity',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:realWorker}});
 try{
 const a=e.startRoute({x:0,y:0,z:0});e.addToPoint(a,{x:0,y:0,z:1000});
 const b=e.startRoute({x:1000,y:0,z:0});e.addToPoint(b,{x:1000,y:0,z:1000});const other=e.getActiveRoute();
 await e.executeAsync({type:'GUIDE_CREATE',payload:{id:'G',points:[{x:0,y:0,z:0},{x:100,y:0,z:0}]}});
 await e.executeAsync({type:'GUIDE_MOVE',payload:{id:'G',dx:10}});
 assert.equal(e.getState().model.guides[0].points[0].x,10);
 await e.executeAsync({type:'INSERT_COMPONENT',payload:{id:'F',component:'FLANGE_PAIR',routeId:a,point:{x:0,y:0,z:0}}});
 assert.equal(e.getInlineComponents()[0].id,'F');
 await e.executeAsync({type:'ROUTE_DELETE',payload:{routeId:a}});assert.equal(e.getRoutes().length,1);assert.equal(e.getRoutes()[0],other);
 assert.equal(e.undo(),true);assert.equal(e.getRoutes().length,2);
 await e.executeAsync({type:'DELETE_COMPONENT',payload:{id:'F'}});assert.equal(e.getInlineComponents().length,0);
 }finally{e.dispose();}
});

test('PCF/UXML reference is stored once and restored independently of pipe edits',()=>{
 const e=createRouteEngine();try{
 const id=e.startRoute({x:0,y:0,z:0});e.addToPoint(id,{x:0,y:0,z:1000});
 const ref={kind:'pcf',name:'Source.pcf',components:[{id:'ref',type:'PIPE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:200}}}],graph:{components:{ref:{id:'ref'}}}};
 e.setReference(ref);const first=e.getState(),initial=projectChangeSet(null,first.model,{compact:true});assert.equal(initial.changes.filter(c=>c.kind==='reference').length,1);assert.ok(!initial.extra.reference);
 e.moveNode(id,e.getActiveRoute().nodes[1].id,{dz:100});const delta=projectChangeSet(first.model,e.getState().model,{compact:true});assert.ok(!delta.changes.some(c=>c.kind==='reference'));
 const result=assembleProject({...initial,name:'Reference',selection:first.selection},initial.changes);assert.deepEqual(result.project.model.reference,ref);
 }finally{e.dispose();}
});

test('overlapping asynchronous edits capture in FIFO order and publish both deltas',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:realWorker}});
 try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:100,y:0,z:0},{x:200,y:0,z:0}]),node=e.getActiveRoute().nodes[1].id;
 const cmd=dz=>({type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:node,dz}});
 await Promise.all([e.executePrepared([cmd(50)]),e.executePrepared([cmd(75)]),e.executePrepared([cmd(-25)])]);
 assert.equal(e.getActiveRoute().nodes[1].z,100);assert.equal(e.undo(),true);assert.equal(e.getActiveRoute().nodes[1].z,125);
 const stale=e.executePrepared([cmd(500)]);e.replaceProject({model:{routes:[],components:[],guides:[]},selection:{ids:[]}});
 assert.equal(await stale,null);assert.equal(e.getRoutes().length,0);
 }finally{e.dispose();}
});

import {validGlbReference,glbReferenceBytes} from '../core/engineering/glb-reference.js';
import {createProject,parseProject} from '../core/engineering/project-format.js';
test('raw GLB source is a separate exact-byte recovery record and round trips through project JSON',()=>{
 const bytes=new Uint8Array(32),view=new DataView(bytes.buffer);view.setUint32(0,0x46546c67,true);view.setUint32(4,2,true);view.setUint32(8,32,true);
 const ref={kind:'glb',name:'equipment.glb',base64:Buffer.from(bytes).toString('base64')};
 assert.ok(validGlbReference(ref));assert.deepEqual(glbReferenceBytes(ref),bytes);
 const model={routes:[],components:[],guides:[],reference:ref},project=createProject({model});
 const parsed=parseProject(JSON.stringify(project));assert.deepEqual(parsed.warnings,[]);assert.deepEqual(parsed.project.model.reference,ref);
 const first=projectChangeSet(null,model,{compact:true}),second=projectChangeSet(model,{...model,routes:[]},{compact:true});
 assert.equal(first.changes.filter(v=>v.kind==='reference').length,1);assert.equal(second.changes.filter(v=>v.kind==='reference').length,0);
 assert.deepEqual(assembleProject({...first,name:'Recovery',selection:{ids:[]}},first.changes).project.model.reference,ref);
 assert.equal(projectChangeSet(model,{routes:[],components:[],guides:[]}).changes.find(v=>v.kind==='reference').value,null);
});

function liveWorker(){
 const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL('../runtime/engineering/live-authority-worker.js',import.meta.url).href}});
 const a={postMessage:(m,transfer)=>w.postMessage(m,transfer),terminate:()=>w.terminate()};w.on('message',data=>a.onmessage?.({data}));w.on('error',e=>a.onerror?.(e));return a;
}
test('live worker authority publishes revision deltas, undo/redo and explicit synchronous ownership handoff',async()=>{
 let starts=0;const profiles=[],e=createRouteEngine({liveAuthority:{workerFactory:()=>{starts++;return liveWorker();}},onProfile:p=>profiles.push(p)});
 try{
 const r=e.createPolyline([{x:0,y:0,z:0},{x:100,y:0,z:0},{x:200,y:0,z:0}]),other=e.startRoute({x:1000,y:0,z:0}),untouched=e.getActiveRoute();
 const n=e.getRoutes().find(v=>v.id===r).nodes[1].id,cmd=dz=>({type:'ROUTE_NODE_MOVE',payload:{routeId:r,nodeId:n,dz}});
 await e.executePrepared([cmd(50)]);await e.executePrepared([cmd(25)]);
 assert.equal(e.getRoutes().find(v=>v.id===r).nodes[1].z,75);assert.equal(e.getRoutes().find(v=>v.id===other),untouched);
 assert.equal(profiles.at(-1).authority,'worker');assert.equal(await e.undoAsync(),true);assert.equal(e.getRoutes().find(v=>v.id===r).nodes[1].z,50);
 assert.equal(await e.redoAsync(),true);assert.equal(e.getRoutes().find(v=>v.id===r).nodes[1].z,75);
 e.moveNode(r,n,{dz:10});await e.executePrepared([cmd(15)]);assert.equal(e.getRoutes().find(v=>v.id===r).nodes[1].z,100);assert.equal(starts,1);
 const pending=e.executePrepared([cmd(500)]);e.moveNode(r,n,{dz:1});await assert.rejects(pending,/Pipe changed/);
 assert.equal(e.getRoutes().find(v=>v.id===r).nodes[1].z,101);
 }finally{e.dispose();}
});
test('live authority denial resumes existing local preparation path with no duplicate mutation',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:()=>{throw Error('denied');}},preparation:{workerFactory:()=>{throw Error('denied');}}});
 try{const id=e.startRoute({x:0,y:0,z:0});await e.executePrepared([{type:'ROUTE_SEGMENT_ADD',payload:{routeId:id,to:{x:0,y:0,z:100}}}]);assert.equal(e.getActiveRoute().segments.length,1);assert.equal(e.getState().history.undoStack.length,2);}finally{e.dispose();}
});

import {triangleContact,analyzeMeshContacts} from '../core/engineering/mesh-surface-contact.js';
test('mesh narrowphase detects crossing and coplanar contacts without AABB-only false positives',async()=>{
 const a=[[0,0,0],[2,0,0],[0,2,0]],b=[[.2,.2,-1],[.2,.2,1],[.3,.3,0]],outside=[[1.5,1.5,0],[3,1.5,0],[1.5,3,0]];
 assert.equal(triangleContact(a,b),true);assert.equal(triangleContact(a,outside),false);assert.equal(triangleContact(a,a),true);
 const geometry=v=>({positions:Float64Array.from(v.flat()),indices:null,bounds:[...([0,1,2].map(k=>Math.min(...v.map(p=>p[k])))),...([0,1,2].map(k=>Math.max(...v.map(p=>p[k]))))]});
 const matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],entity=(id,type,geometry)=>({id,type,parts:[{geometry,matrix}]});
 const snapshot={geometries:[geometry(a),geometry(b),geometry(outside)],entities:[entity('valve','VALVE',0),entity('equipment','EQUIPMENT',1),entity('pipe','PIPE',2)]};
 const result=await analyzeMeshContacts(snapshot);assert.equal(result.counts.MESH_SURFACE_CONTACT,1);assert.equal(result.rows[0].otherId,'equipment');
 const partial=await analyzeMeshContacts(snapshot,{maxPairs:0});assert.equal(partial.partial,true);
});

import {authorityHydrationPackets,AuthorityHydration} from '../runtime/engineering/authority-hydration.js';
test('bounded authority hydration preserves large route and mixed history',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker,streamThreshold:1,hydrationChunkSize:16}});
 try{
  const id=e.createPolyline(Array.from({length:101},(_,i)=>({x:i*100,y:0,z:0}))),n=e.getActiveRoute().nodes[50].id;
  e.moveNode(id,n,{dz:50});e.moveNode(id,n,{dz:25});e.undo();
  const state=e.getState(),packets=[...authorityHydrationPackets(state,16)],receiver=new AuthorityHydration();let decoded;
  for(const p of packets){if(p.records)assert.ok(p.records.length<=16);decoded=receiver.accept(structuredClone(p))||decoded;}
  assert.deepEqual(decoded.model,state.model);assert.deepEqual(decoded.history,state.history);
  assert.equal(await e.warmActiveRoute(),true);assert.equal(await e.redoAsync(),true);assert.equal(e.getActiveRoute().nodes[50].z,75);
  await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:n,dz:25}}]);assert.equal(e.getActiveRoute().nodes[50].z,100);
 }finally{e.dispose();}
});

test('connected rotation preserves fitting closure and endpoint deletion is undoable',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
 try{
  const a=e.createPolyline([{x:0,y:0,z:0},{x:100,y:0,z:0}]),b=e.createPolyline([{x:100,y:0,z:0},{x:200,y:0,z:0}]);
  const r=e.getRoutes().find(r=>r.id===a),q=e.getRoutes().find(r=>r.id===b),n=r.nodes[1].id,m=q.nodes[0].id;
  await e.executeNetwork({type:'link',a:{routeId:a,nodeId:n},b:{routeId:b,nodeId:m},toleranceMm:1});
  await e.executePrepared([{type:'ROUTE_ROTATE',payload:{routeId:a,pivot:{x:0,y:0,z:0},axis:'Z',angle:90}}]);
  const rotated=e.getRoutes().find(r=>r.id===b);assert.ok(Math.abs(rotated.nodes[0].x)<1e-7);assert.equal(rotated.nodes[0].y,100);assert.equal(rotated.nodes[1].x,200);
  await e.executeAsync({type:'ROUTE_DELETE',payload:{routeId:a}});assert.equal(e.getState().model.connections.length,0);
  assert.equal(await e.undoAsync(),true);assert.equal(e.getState().model.connections.length,1);assert.ok(e.getRoutes().some(r=>r.id===a));
 }finally{e.dispose();}
});

test('active streamed hydration is reused by an arriving durable edit',async()=>{
 let starts=0;const e=createRouteEngine({liveAuthority:{workerFactory:()=>{starts++;return liveWorker();},streamThreshold:1,hydrationChunkSize:16}});
 try{const id=e.createPolyline(Array.from({length:101},(_,i)=>({x:i*100,y:0,z:0}))),node=e.getActiveRoute().nodes[50].id;
 const warm=e.warmActiveRoute(),edit=e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:node,dz:40}}]);
 assert.equal(await warm,true);await edit;assert.equal(starts,1);assert.equal(e.getActiveRoute().nodes[50].z,40);
 }finally{e.dispose();}
});

test('converted bend binds exact node ports and moves rigidly with a port edit',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
 try{
  const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0},{x:1000,y:1000,z:0}],{size:'150'});
  const center=e.getActiveRoute().nodes[1].id;
  await e.executeAsync({type:'AUTO_BEND',payload:{routeId:id,nodeId:center,resolved:{length:100}}});
  const fit=e.getInlineComponents()[0],refs=fit.metadata.portRefs;assert.ok(refs.ep1&&refs.ep2&&refs.center);
  const a=e.getActiveRoute().nodes.find(n=>n.id===refs.ep1.nodeId);
  await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:a.id,dz:125}}]);
  const moved=e.getInlineComponents()[0];assert.equal(moved.geometry.ep1.z,fit.geometry.ep1.z+125);assert.equal(moved.geometry.ep2.z,fit.geometry.ep2.z+125);
  assert.equal(e.getActiveRoute().nodes.find(n=>n.id===refs.ep2.nodeId).z,125);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getInlineComponents()[0].geometry,fit.geometry);
 }finally{e.dispose();}
});
test('converted tee links branch port to run closure with no proximity inference during edit',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
 try{
  const run=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0},{x:2000,y:0,z:0}],{size:'150'}),branch=e.createPolyline([{x:1000,y:0,z:0},{x:1000,y:1000,z:0}],{size:'100'});
  const center=e.getRoutes().find(r=>r.id===run).nodes[1].id;
  await e.executeAsync({type:'AUTO_TEE',payload:{routeId:run,nodeId:center,resolved:{length:100,branchLength:80}}});
  const fit=e.getInlineComponents()[0],refs=fit.metadata.portRefs;assert.equal(refs.bp.routeId,branch);
  await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:branch,nodeId:refs.bp.nodeId,dz:50}}]);
  assert.equal(e.getRoutes().find(r=>r.id===run).nodes.find(n=>n.id===refs.ep1.nodeId).z,50);
  assert.equal(e.getInlineComponents()[0].geometry.bp.z,50);
  assert.equal(e.getRoutes().find(r=>r.id===branch).nodes[1].z,0);
 }finally{e.dispose();}
});

import {glbReferenceFromBytes} from '../core/engineering/glb-reference.js';
test('binary GLB reference encoder preserves bytes across bounded encoding groups',()=>{
 const bytes=new Uint8Array(100003);for(let i=12;i<bytes.length;i++)bytes[i]=i%251;
 const v=new DataView(bytes.buffer);v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,bytes.length,true);
 const ref=glbReferenceFromBytes('asset.glb',bytes);
 assert.deepEqual(glbReferenceBytes(ref),bytes);assert.equal(ref.base64,Buffer.from(bytes).toString('base64'));
});

import {closedTriangleShell,pointInClosedShell} from '../core/engineering/closed-shell-containment.js';
test('closed-shell containment detects fully enclosed solids and rejects open surfaces',async()=>{
 const cube=(lo,hi)=>{
  const p=[[lo,lo,lo],[hi,lo,lo],[hi,hi,lo],[lo,hi,lo],[lo,lo,hi],[hi,lo,hi],[hi,hi,hi],[lo,hi,hi]];
  return [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]].map(f=>({points:f.map(i=>p[i])}));
 };
 const outer=cube(0,10),inner=cube(2,3);assert.equal(closedTriangleShell(outer),true);assert.equal(closedTriangleShell(outer.slice(1)),false);
 assert.equal(await pointInClosedShell([2,2,2],outer),true);assert.equal(await pointInClosedShell([20,20,20],outer),false);
 const geom=(t,lo,hi)=>({positions:Float64Array.from(t.flatMap(v=>v.points.flat())),indices:null,bounds:[lo,lo,lo,hi,hi,hi]});
 const matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],entities=[{id:'outer',type:'EQUIPMENT',parts:[{geometry:0,matrix}]},{id:'inner',type:'PIPE',parts:[{geometry:1,matrix}]}];
 const result=await analyzeMeshContacts({geometries:[geom(outer,0,10),geom(inner,2,3)],entities});assert.equal(result.counts.MESH_CONTAINMENT,1);assert.equal(result.rows[0].containedId,'inner');
 const open=await analyzeMeshContacts({geometries:[geom(outer.slice(1),0,10),geom(inner,2,3)],entities});assert.equal(open.rows.length,0);assert.ok(open.containmentUnchecked>0);
});
test('auto-fit uses catalog center-to-end dimensions rather than radius interpretation',()=>{
 const e=createRouteEngine();try{
  const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0},{x:1500,y:500,z:0}],{size:'150'});
  e.autoBend({routeId:id,nodeId:e.getActiveRoute().nodes[1].id,resolved:{centerToEnd:120}});
  const g=e.getInlineComponents()[0].geometry;assert.ok(Math.abs(Math.hypot(g.cp.x-g.ep1.x,g.cp.y-g.ep1.y,g.cp.z-g.ep1.z)-120)<1e-6);
 }finally{e.dispose();}
});

import {RouteSpatialClient} from '../runtime/engineering/spatial-client.js';
test('deferred spatial updates coalesce, query flushes current revision before dispatch',async()=>{
 const messages=[],worker={postMessage:m=>messages.push(m),terminate(){}};
 const client=new RouteSpatialClient({workerFactory:()=>worker,deferUpdates:true});
 try{
 const route=z=>({id:'r',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:100,y:0,z}],segments:[{id:'s',from:'a',to:'b'}]});
 client.sync([route(0)]);client.sync([route(25)]);assert.equal(messages.length,0);
 const result=client.query({x:50,y:0,z:10});assert.equal(messages.length,1);assert.equal(messages[0].upserts[0].b.z,25);
 worker.onmessage({data:{id:messages[0].id,revision:messages[0].revision}});assert.equal(messages[1].type,'query');
 worker.onmessage({data:{id:messages[1].id,revision:messages[1].revision,result:{hits:[]}}});assert.equal((await result).revision,messages[1].revision);
 }finally{client.dispose();}
});

import {binaryGlbReference} from '../core/engineering/glb-reference.js';
import {serializeProject} from '../core/engineering/project-format.js';
import {embedEngineeringProject,readEngineeringProject} from '../formats/gltf/engineering-glb-project.js';
test('live binary GLB reference exports portable JSON and an exact optional binary GLB chunk',()=>{
 const json=Buffer.from('{"asset":{"version":"2.0"}}'),len=Math.ceil(json.length/4)*4,base=new Uint8Array(20+len),v=new DataView(base.buffer);
 v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,base.length,true);v.setUint32(12,len,true);v.setUint32(16,0x4e4f534a,true);base.fill(32,20);base.set(json,20);
 const ref=binaryGlbReference('equipment.glb',base.buffer),state={model:{routes:[],components:[],guides:[],reference:ref},selection:{ids:[]}};
 const portable=parseProject(serializeProject(createProject(state)));assert.deepEqual(glbReferenceBytes(portable.project.model.reference),base);
 const exported=embedEngineeringProject(base.buffer,state),restored=readEngineeringProject(exported);
 assert.ok(restored.project.model.reference.bytes instanceof ArrayBuffer);assert.deepEqual(glbReferenceBytes(restored.project.model.reference),base);
 assert.equal(new TextDecoder().decode(exported).includes(ref.base64||'Z2xURgIAAA'),false);
 const twice=embedEngineeringProject(exported,state);assert.deepEqual(glbReferenceBytes(readEngineeringProject(twice).project.model.reference),base);
});

import {recoverFittingIdentities} from '../core/engineering/recover-fitting-identities.js';
test('historical fitting migration requires source identity, marker and unique exact ports; undoable worker transaction',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
 try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0},{x:1000,y:1000,z:0}],{size:'150'});
 e.autoBend({routeId:id,nodeId:e.getActiveRoute().nodes[1].id,resolved:{length:100}});
 const state=e.getState(),model=structuredClone(state.model),old=model.components[0],refs=old.metadata.portRefs;delete old.metadata.portRefs;
 assert.equal(recoverFittingIdentities(model).recovered,1);
 const noMarker=structuredClone(model);noMarker.routes[0].convertedBendNodes=[];assert.equal(recoverFittingIdentities(noMarker).recovered,0);
 const ambiguous=structuredClone(model),r=ambiguous.routes[0],n=r.nodes.find(n=>n.id===refs.ep1.nodeId);
 r.nodes.push({...n,id:'duplicate'}, {id:'far',x:-100,y:0,z:0});r.segments.push({id:'extra',from:'far',to:'duplicate'});assert.equal(recoverFittingIdentities(ambiguous).recovered,0);
 e.replaceProject({model,selection:state.selection});await e.executeAsync({type:'RECOVER_LEGACY_FITTINGS',payload:{}});
 assert.deepEqual(e.getInlineComponents()[0].metadata.portRefs,refs);assert.equal(e.getState().diagnostics.legacyFittingRecovery,1);
 assert.equal(await e.undoAsync(),true);assert.equal(e.getInlineComponents()[0].metadata.portRefs,undefined);
 }finally{e.dispose();}
});

import {NormalizedModelStore} from '../editor/normalized-model-store.js';
import {authorityHydrationBatches} from '../runtime/engineering/authority-hydration.js';
test('normalized live record table preserves exact record identities through local edits and replay',()=>{
 const e=createRouteEngine();try{
  const id=e.createPolyline(Array.from({length:20},(_,i)=>({x:i*100,y:0,z:0}))),before=e.getState().model,n=before.routes[0].nodes[10],other=before.routes[0].nodes[0],table=new NormalizedModelStore(before);
  assert.equal(table.getRecord(id,'nodes',n.id),n);
  e.moveNode(id,n.id,{dz:40});table.publish(e.getState().model);
  assert.equal(table.getRecord(id,'nodes',n.id).z,40);assert.equal(table.getRecord(id,'nodes',other.id),other);
  e.undo();table.publish(e.getState().model);assert.equal(table.getRecord(id,'nodes',n.id),n);
  e.redo();table.publish(e.getState().model);assert.equal(table.getRecord(id,'nodes',n.id).z,40);
  e.execute({type:'ROUTE_DELETE',payload:{routeId:id}});table.publish(e.getState().model);assert.equal(table.getRoute(id),null);
 }finally{e.dispose();}
});
test('hydration groups short routes within bounded record payloads and preserves the full model',()=>{
 const e=createRouteEngine();try{
  for(let i=0;i<30;i++)e.createPolyline([{x:i,y:0,z:0},{x:i,y:100,z:0}]);
  const state=e.getState(),batches=[...authorityHydrationBatches(state,32)],receiver=new AuthorityHydration();let restored;
  for(const batch of batches){assert.ok(batch.reduce((n,p)=>n+(p.records?.length||1),0)<=32);for(const p of batch)restored=receiver.accept(structuredClone(p))||restored;}
  assert.deepEqual(restored.model,state.model);assert.deepEqual(restored.history,state.history);assert.ok(batches.length<[...authorityHydrationPackets(state,32)].length);
 }finally{e.dispose();}
});

import {convexIntersectionVolume} from '../core/engineering/convex-solid-intersection.js';
test('convex tessellated intersection volume: overlap, containment, touching, disjoint and open shell',()=>{
 const box=(lo,hi)=>{const [x,y,z]=lo,[X,Y,Z]=hi,p=[[x,y,z],[X,y,z],[X,Y,z],[x,Y,z],[x,y,Z],[X,y,Z],[X,Y,Z],[x,Y,Z]];
 return [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]].map(f=>({points:f.map(i=>p[i])}));};
 const a=box([0,0,0],[2,2,2]),b=box([1,1,1],[3,3,3]),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, a+' != '+b);
 near(convexIntersectionVolume(a,b),1);near(convexIntersectionVolume(b,a),1);near(convexIntersectionVolume(a,box([.5,.5,.5],[1,1,1])),.125);
 near(convexIntersectionVolume(a,box([2,0,0],[3,2,2])),0);near(convexIntersectionVolume(a,box([3,0,0],[4,2,2])),0);
 assert.equal(convexIntersectionVolume(a.slice(1),b),null);assert.equal(convexIntersectionVolume(a,b,{budget:{remaining:1}}),null);
 const shifted=t=>t.map(f=>({points:f.points.map(p=>p.map(v=>v+1e6))}));near(convexIntersectionVolume(shifted(a),shifted(b)),1);
});

test('convex volume excludes coplanar interior triangulation vertices and handles rotated boxes',()=>{
 const p=[[0,0,0],[2,0,0],[2,2,0],[0,2,0],[0,0,2],[2,0,2],[2,2,2],[0,2,2]];
 const quads=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]],faces=[];
 for(const q of quads){const center=[0,1,2].map(k=>q.reduce((s,i)=>s+p[i][k],0)/4);for(let i=0;i<4;i++)faces.push({points:[p[q[i]],p[q[(i+1)%4]],center]});}
 const a=faces,b=faces.map(f=>({points:f.points.map(([x,y,z])=>[x+1,y+1,z+1])})),rotate=t=>t.map(f=>({points:f.points.map(([x,y,z])=>[(x-y)/Math.SQRT2,(x+y)/Math.SQRT2,z])}));
 assert.ok(Math.abs(convexIntersectionVolume(a,b)-1)<1e-8);assert.ok(Math.abs(convexIntersectionVolume(rotate(a),rotate(b))-1)<1e-8);
});

test('record-native node, segment and stretch commands match legacy execution and undo',async()=>{
 const worker=createRouteEngine({liveAuthority:{workerFactory:liveWorker}}),local=createRouteEngine();
 try{
 const id=local.createPolyline([{x:0,y:0,z:0},{x:100,y:0,z:0},{x:200,y:0,z:0}]),r=local.getActiveRoute();
 worker.replaceProject({model:local.getState().model,selection:local.getState().selection,history:local.getState().history});
 for(const command of [
 {type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:r.nodes[1].id,dz:30}},
 {type:'ROUTE_SEGMENT_EDIT',payload:{routeId:id,segmentId:r.segments[1].id,endpoint:'to',dy:20}},
 {type:'ROUTE_STRETCH',payload:{routeId:id,nodeId:[r.nodes[0].id,r.nodes[1].id],dx:15}}
 ]){local.execute(command);await worker.executePrepared([command]);assert.deepEqual(worker.getRoutes(),local.getRoutes());}
 for(let i=0;i<3;i++){local.undo();assert.equal(await worker.undoAsync(),true);assert.deepEqual(worker.getRoutes(),local.getRoutes());}
 }finally{worker.dispose();local.dispose();}
});

import {estimateNonconvexOverlap} from '../core/engineering/nonconvex-overlap-estimate.js';
test('nonconvex closed L prism overlap retains analytic volume inside bounded estimate',async()=>{
 const prism=(p,faces)=>{const n=p.length,points=[...p.map(([x,y])=>[x,y,0]),...p.map(([x,y])=>[x,y,1])],tris=[];
  for(const f of faces){tris.push(f.slice().reverse(),f.map(i=>i+n));}
  for(let i=0;i<n;i++){const j=(i+1)%n;tris.push([i,j,j+n],[i,j+n,i+n]);}
  return tris.map(f=>({points:f.map(i=>points[i])}));
 };
 const l=prism([[0,0],[2,0],[2,1],[1,1],[1,2],[0,2]],[[0,1,2],[0,2,3],[0,3,5],[3,4,5]]);
 const box=prism([[.5,.5],[1.5,.5],[1.5,1.5],[.5,1.5]],[[0,1,2],[0,2,3]]);
 const result=await estimateNonconvexOverlap(l,box,{maxDepth:5,maxCells:4096,budget:{remaining:500000}});
 assert.ok(result);assert.ok(result.lowerM3<=.75+1e-9&&result.upperM3>=.75-1e-9);assert.ok(result.upperM3-result.lowerM3<1);
 assert.equal(await estimateNonconvexOverlap(l.slice(1),box),null);
});

import {propagateConnectedNodes} from '../core/engineering/connected-node-edit.js';
import {networkEditForCommands} from '../editor/engineering-network-dispatch.js';
test('connected record propagation preserves gaps, untouched records, conflicts and topology invalidation',()=>{
 const a={id:'a',nodes:[{id:'p',x:0,y:0,z:0},{id:'q',x:100,y:0,z:0}],segments:[{id:'s',from:'p',to:'q'}]},b={id:'b',nodes:[{id:'p',x:1,y:0,z:0},{id:'q',x:100,y:0,z:0}],segments:[{id:'s',from:'p',to:'q'}]};
 const link={id:'l',a:{routeId:'a',nodeId:'p'},b:{routeId:'b',nodeId:'p'}},connections=[link];
 const edited={...a,nodes:[{...a.nodes[0],z:20},a.nodes[1]]};
 const result=propagateConnectedNodes([a,b],[edited,b],connections);
 assert.equal(result.routes[1].nodes[0].z,20);assert.equal(result.routes[1].nodes[0].x,1);assert.equal(result.routes[1].nodes[1],b.nodes[1]);
 const conflict=propagateConnectedNodes([a,b],[edited,{...b,nodes:[{...b.nodes[0],z:30},b.nodes[1]]}],connections);
 assert.equal(conflict.warnings.length,1);assert.equal(conflict.routes[1].nodes[0].z,30);
 const removed=propagateConnectedNodes([a,b],[edited,{...b,nodes:[b.nodes[1]],segments:[]}],connections);assert.equal(removed.warnings.length,0);
 const command={type:'ROUTE_NODE_MOVE',payload:{routeId:'a',nodeId:'p',dz:20}},state={model:{routes:[a,b],connections,components:[]}};
 assert.ok(networkEditForCommands(state,[command]));assert.equal(networkEditForCommands({...state,model:{...state.model,connections:[]}},[command]),null);
});

import {getInsertDefaults,applyResolverResult,buildInsertPayload} from '../hud/hud-component-insert.js';
import {exportMasterDbCsv} from '../data/masterdb-import-export.js';
import {MASTERDB_VISIBLE_COLUMNS} from '../data/masterdb-schema.js';
test('catalog dimensional columns are editable, exported and propagated without stale matches',()=>{
 const result=(od,wall)=>({ok:true,source:'master-db',resolved:{odMm:od,wallThicknessMm:wall,length:100},warnings:[]});
 const ctx=getInsertDefaults('ELBOW',{resolveComponent:()=>result(168.3,7.11)});
 assert.equal(buildInsertPayload(ctx,{}).odMm,168.3);
 const next=applyResolverResult(ctx,result(114.3,6.02));assert.equal(buildInsertPayload(next,{}).odMm,114.3);assert.equal(next.wallThicknessMm,6.02);
 const invalid=applyResolverResult(next,{...result(999,9),warnings:['SIZE_FALLBACK']});assert.equal(buildInsertPayload(invalid,{}).odMm,undefined);
 const no=applyResolverResult(next,{ok:false,source:'manual',warnings:['NO_MATCH']});assert.equal(no.wallThicknessMm,undefined);assert.equal(no.length,'');
 const manual=applyResolverResult({provenance:'manual',odMm:100,wallThicknessMm:5},result(200,10));assert.equal(manual.odMm,100);
 assert.ok(MASTERDB_VISIBLE_COLUMNS.includes('WallThicknessMm'));
 const csv=exportMasterDbCsv([{component:'PIPE',odMm:168.3,wallThicknessMm:7.11}]);assert.ok(csv.includes('WallThicknessMm'));assert.ok(csv.includes('168.3,7.11'));
});

import {createViewerEngineeringCommands} from '../js/tabs/viewer-engineering-commands.js';
test('viewer command surface commits through live authority and retains undo semantics',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}}),api=createViewerEngineeringCommands(()=>e);
 try{
  const id=await api.startRouteAt({x:0,y:0,z:0},{size:'150'});assert.ok(id);
  await api.addRouteToPoint(id,{x:1000,y:0,z:0});assert.equal(e.getActiveRoute().nodes.length,2);
  assert.equal(e.getLastProfile().authority,'worker');
  await api.riseRoute(250,id);await api.dropRoute(50,id);assert.equal(e.getActiveRoute().nodes.at(-1).z,200);
  assert.equal(await e.undoAsync(),true);assert.equal(e.getActiveRoute().nodes.at(-1).z,250);
  const n=e.getActiveRoute().nodes.at(-1);
  await api.executeEditorCommand({type:'ROUTE_NODE_MOVE',payload:{nodeId:n.id,dz:50}});assert.equal(e.getActiveRoute().nodes.at(-1).z,300);
  const list=await api.insertRouteComponent({id:'viewer-test',component:'VALVE',routeId:id});assert.ok(list.some(c=>c.id==='viewer-test'));
 }finally{e.dispose();}
});

import {createRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {EngineeringWorkScheduler as ConfigurableScheduler} from '../runtime/engineering/work-scheduler.js';
test('runtime settings persist, apply live, and never interrupt an active lease',()=>{
 const storage={value:null,getItem(){return this.value;},setItem(k,v){this.value=v;}};
 const settings=createRuntimeSettings({storage}),scheduler=new ConfigurableScheduler({settings,cores:8,memoryGB:8});
 const released=[],started=[];const enqueue=n=>scheduler.acquire({},release=>{started.push(n);released.push(release);});
 try{settings.update({maxWorkers:1});enqueue(1);enqueue(2);assert.deepEqual(started,[1]);
 settings.update({maxWorkers:2});assert.deepEqual(started,[1,2]);settings.update({maxWorkers:1});enqueue(3);assert.deepEqual(started,[1,2]);
 released[0]();assert.deepEqual(started,[1,2]);released[1]();assert.deepEqual(started,[1,2,3]);
 assert.equal(createRuntimeSettings({storage}).get().maxWorkers,1);
 settings.update({hydrationChunkSize:17,authorityTimeoutMs:1234});assert.equal(createRuntimeSettings({storage}).get().hydrationChunkSize,17);
 settings.update({maxWorkers:-1});assert.equal(settings.get().maxWorkers,4);
 }finally{scheduler.dispose();}
});

import {insertPipeAttachment as insertPhysicalAttachment,extendTeeBranch as extendPhysicalBranch} from '../core/engineering/pipe-attachments.js';
import {routeModelToComponents as derivePhysicalComponents} from '../editor/route-engine-utils.js';
test('reducer and tee outlets never inherit the larger pipe physical dimensions',()=>{
 const route=()=>({id:'physical',spec:{size:'200',odMm:219.1,wallThicknessMm:8},nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:1000,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],engineering:[]});
 for(const explicit of [true,false]){
  const r=route();insertPhysicalAttachment(r,{id:'reducer',component:'REDUCER',segmentId:'s',stationMm:500,length:100,branchSize:'100',...(explicit?{reducerSmallOdMm:114.3,reducerSmallWallThicknessMm:6}:{} )});
  const out=derivePhysicalComponents([r]).filter(c=>c.type==='PIPE');
  assert.equal(out[0].geometry.odMm,219.1);assert.equal(out[1].geometry.odMm,explicit?114.3:undefined);assert.equal(out[1].geometry.wallThicknessMm,explicit?6:undefined);
 }
 const r=route();insertPhysicalAttachment(r,{id:'tee',component:'TEE',segmentId:'s',stationMm:500,length:100,branchLength:100,facing:'Y+',branchSize:'80',branchOdMm:88.9,branchWallThicknessMm:4});
 extendPhysicalBranch(r,{id:'tee',dx:0,dy:200,dz:0});
 const branch=derivePhysicalComponents([r]).filter(c=>c.type==='PIPE').at(-1);
 assert.equal(branch.geometry.odMm,88.9);assert.equal(branch.geometry.wallThicknessMm,4);
});

test('persisted null runtime policy is recoverable and configurable',()=>{
 const storage={getItem:()=> 'null',setItem(){}},settings=createRuntimeSettings({storage});
 assert.equal(settings.get().maxWorkers,4);assert.equal(settings.update({maxWorkers:2}).maxWorkers,2);
});

test('live record split preserves exact support positions, unrelated record identity and undo/redo',async()=>{
 const engine=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
 try{
 const id='record-split',route={id,spec:{size:'100'},nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:1000,y:0,z:0},{id:'c',x:2000,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE',orientation:'HORIZONTAL'},{id:'t',from:'b',to:'c',kind:'PIPE',orientation:'HORIZONTAL'}],engineering:[]};
 insertPhysicalAttachment(route,{id:'left',component:'SUPPORT',segmentId:'s',stationMm:200,supportType:'REST'});
 insertPhysicalAttachment(route,{id:'right',component:'SUPPORT',segmentId:'s',stationMm:800,supportType:'REST'});
 insertPhysicalAttachment(route,{id:'unaffected',component:'SUPPORT',segmentId:'t',stationMm:500,supportType:'REST'});
 engine.replaceProject({model:{routes:[route],components:[],guides:[]},selection:{activeRouteId:id,ids:[id]}});
 const before=engine.getRoutes()[0],positions=r=>derivePhysicalComponents([r]).filter(c=>c.type==='SUPPORT').map(c=>[c.id,c.geometry.origin]);
 await engine.executePrepared([{type:'ROUTE_SPLIT_SEGMENT',payload:{routeId:id,segmentId:'s',nodeId:'middle',firstSegmentId:'first',secondSegmentId:'second',point:{x:500,y:0,z:0}}}]);
 const after=engine.getRoutes()[0];assert.equal(engine.getLastProfile().authority,'worker');assert.deepEqual(positions(after),positions(before));
 assert.deepEqual(after.engineering.slice(0,2).map(e=>e.anchor),[{segmentId:'first',fraction:.4},{segmentId:'second',fraction:.6000000000000001}]);
 assert.equal(after.engineering[2],before.engineering[2]);assert.equal(after.segments[2],before.segments[1]);
 assert.equal(await engine.undoAsync(),true);assert.deepEqual(engine.getRoutes()[0],before);assert.equal(await engine.redoAsync(),true);assert.deepEqual(engine.getRoutes()[0],after);
 // Falsifier: station cannot remain valid when split falls outside host span.
 await engine.executePrepared([{type:'ROUTE_SPLIT_SEGMENT',payload:{routeId:id,segmentId:'first',point:{x:-100,y:0,z:0}}}]);
 const orphan=engine.getRoutes()[0].engineering.find(e=>e.id==='left');assert.equal(orphan.anchor,null);assert.deepEqual(orphan.lastPoint,{x:200,y:0,z:0});assert.match(orphan.warning,/unresolved/);
 }finally{engine.dispose();}
});

test('canonical attachment edits preserve untouched records and refuse destructive healing while permitting warned removal',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
 try{
 const id='topology',route={id,spec:{size:'100'},nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:1000,y:0,z:0},{id:'c',x:2000,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'},{id:'t',from:'b',to:'c',kind:'PIPE'}],engineering:[]};
 insertPhysicalAttachment(route,{id:'S',component:'SUPPORT',segmentId:'t',stationMm:250,supportType:'REST'});
 e.replaceProject({model:{routes:[route],components:[],guides:[]},selection:{activeRouteId:id,ids:[id]}});
 const before=e.getRoutes()[0],cmd=(type,payload)=>e.executePrepared([{type,payload:{routeId:id,...payload}}]);
 await cmd('INSERT_PIPE_ATTACHMENT',{id:'T',component:'TEE',segmentId:'s',stationMm:500,length:100,branchLength:150,facing:'Y+',branchSize:'80'});
 let r=e.getRoutes()[0];assert.equal(r.engineering[0],before.engineering[0]);assert.equal(r.segments.at(-1),before.segments[1]);
 await cmd('EXTEND_TEE_BRANCH',{id:'T',dx:0,dy:200,dz:0});const extended=e.getRoutes()[0];assert.equal(extended.engineering[0],before.engineering[0]);
 await assert.rejects(cmd('DELETE_PIPE_ATTACHMENT',{id:'T',heal:true}),/Cannot heal/);assert.equal(e.getRoutes()[0],extended);
 await cmd('DELETE_PIPE_ATTACHMENT',{id:'T',heal:true,removeOnHealFailure:true});r=e.getRoutes()[0];
 assert.equal(r.nodes,extended.nodes);assert.deepEqual(r.segments,extended.segments);assert.equal(r.engineering.length,1);assert.match(e.getState().diagnostics.networkWarnings.join('; '),/open gap/);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getRoutes()[0],extended);
 await e.executeAsync({type:'ROUTE_DELETE',payload:{routeId:id,segmentId:'t'}});const support=e.getRoutes()[0].engineering.find(x=>x.id==='S');assert.equal(support.anchor,null);assert.deepEqual(support.lastPoint,{x:1250,y:0,z:0});
 }finally{e.dispose();}
});

import {createProject as defaultsProject,serializeProject as defaultsSerialize,parseProject as defaultsParse} from '../core/engineering/project-format.js';
test('project defaults are undoable, portable and apply only to new compatible routes',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
 try{
 const existing=e.startRoute({x:0,y:0,z:0},{size:'80'}),original=e.getRoutes()[0];
 await e.executeNetwork({type:'setProjectDefaults',values:{size:'150',schedule:'40',odMm:168.3,wallThicknessMm:7.11,material:'CS',rating:'300',lineLengthMm:1200}});
 assert.equal(e.getRoutes()[0],original);
 const create=(id,spec)=>e.executePrepared([{type:'ROUTE_START',payload:{routeId:id,x:0,y:0,z:0,spec}}]);
 const inherited=await create('defaulted',{});assert.equal(inherited.spec.odMm,168.3);assert.equal(inherited.spec.rating,'300');
 const mismatch=await create('different',{size:'80'});assert.equal(mismatch.spec.size,'80');assert.equal(mismatch.spec.odMm,undefined);assert.equal(mismatch.spec.wallThicknessMm,undefined);
 const cleared=await create('explicit-unknown',{odMm:null});assert.equal(cleared.spec.odMm,null);
 const roundtrip=defaultsParse(defaultsSerialize(defaultsProject(e.getState()))).project;assert.equal(roundtrip.model.projectDefaults.lineLengthMm,1200);
 await e.executeNetwork({type:'setProjectDefaults',values:{}});assert.deepEqual(e.getProjectDefaults(),{});assert.equal(e.getRoutes().find(r=>r.id==='defaulted').spec.odMm,168.3);
 assert.equal(await e.undoAsync(),true);assert.equal(e.getProjectDefaults().size,'150');
 }finally{e.dispose();}
});

import {LiveEngineeringAuthorityClient as StageAuthority} from '../runtime/engineering/live-authority-client.js';
test('authority selection-only sync does not re-encode history and retains undo through real worker',async()=>{
 const engine=createRouteEngine(),client=new StageAuthority({workerFactory:liveWorker});
 try{
 const id=engine.startRoute({x:0,y:0,z:0});engine.addToPoint(id,{x:0,y:0,z:100});
 const state=engine.getState();await client.request(state);const selection={...state,selection:{...state.selection,ids:[]}};
 const delta=client.syncEnvelope(selection);assert.equal(delta.history,null);assert.deepEqual(delta.delta.collections,{});
 const receipt=await client.request(selection,{kind:'undo'});
 assert.equal(receipt.ok,true);assert.equal(receipt.recordId,state.history.undoStack.at(-1).id);
 for(const key of ['workerReceiveDelayMs','workerReplyDelayMs','workerInitMs','operationPostMs','syncBuildMs'])assert.ok(Number.isFinite(receipt.timing[key]),key);
 }finally{client.dispose();engine.dispose();}
});

test('mid-segment tee conversion uses canonical split, and copied network has independent fitting and attachment identities',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
 try{
 const run=e.createPolyline([{x:0,y:0,z:0},{x:2000,y:0,z:0}],{size:'150'}),branch=e.createPolyline([{x:1000,y:0,z:0},{x:1000,y:1000,z:0}],{size:'100'});
 const original=e.getRoutes().find(r=>r.id===run);
 await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{routeId:run,segmentId:original.segments[0].id,id:'support-mid-tee',component:'SUPPORT',stationMm:250,supportType:'REST'}}]);
 const candidate=e.getAutoTeeCandidate(run);assert.equal(candidate.isMidSegmentSplit,true);
 await e.executeAsync({type:'AUTO_TEE',payload:{routeId:run,candidate,resolved:{length:100,branchLength:80}}});
 const before=e.getRoutes(),fit=e.getInlineComponents()[0];assert.equal(fit.metadata.portRefs.bp.routeId,branch);
 assert.equal(e.getDerivedComponents().find(c=>c.id==='support-mid-tee').geometry.origin.x,250);
 const result=await e.executeNetwork({type:'copyNetwork',routeId:run,dx:0,dy:0,dz:2000});
 assert.equal(result.routes.length,2);assert.equal(result.components.length,1);
 assert.equal(e.getRoutes().length,4);assert.equal(e.getRoutes()[0],before[0]);assert.equal(e.getRoutes()[1],before[1]);
 const copied=result.components[0];assert.notEqual(copied.id,fit.id);assert.equal(copied.geometry.ep1.z,2000);
 const refs=copied.metadata.portRefs;for(const r of Object.values(refs)){assert.ok(result.routes.some(x=>x.id===r.routeId&&x.nodes.some(n=>n.id===r.nodeId)));assert.ok(![run,branch].includes(r.routeId));}
 const copiedSupport=e.getDerivedComponents().find(c=>c.type==='SUPPORT'&&c.id!=='support-mid-tee');assert.equal(copiedSupport.geometry.origin.z,2000);
 await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:refs.bp.routeId,nodeId:refs.bp.nodeId,dz:50}}]);
 assert.equal(e.getInlineComponents()[0],fit);assert.equal(e.getInlineComponents().find(c=>c.id===copied.id).geometry.bp.z,2050);
 assert.equal(await e.undoAsync(),true);assert.equal(await e.undoAsync(),true);assert.equal(e.getRoutes().length,2);assert.equal(e.getInlineComponents().length,1);
 assert.equal(await e.redoAsync(),true);assert.equal(e.getRoutes().length,4);
 }finally{e.dispose();}
});

test('auto bend trim preserves pre-existing support station and retains support in removed interval',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
 try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0},{x:1000,y:1000,z:0}],{size:'150'}),r=e.getActiveRoute();
 for(const [support,station] of [['keep',250],['inside',950]])await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{routeId:id,segmentId:r.segments[0].id,id:support,component:'SUPPORT',stationMm:station,supportType:'REST'}}]);
 await e.executeAsync({type:'AUTO_BEND',payload:{routeId:id,nodeId:r.nodes[1].id,resolved:{length:100}}});
 const next=e.getActiveRoute(),keep=e.getDerivedComponents().find(c=>c.id==='keep'),inside=next.engineering.find(c=>c.id==='inside');
 assert.equal(keep.geometry.origin.x,250);assert.equal(inside.anchor,null);assert.deepEqual(inside.lastPoint,{x:950,y:0,z:0});assert.match(inside.warning,/outside trimmed/);
 assert.equal(await e.undoAsync(),true);assert.equal(e.getActiveRoute().engineering.find(c=>c.id==='inside').anchor.fraction,.95);
 }finally{e.dispose();}
});

test('join merges exact compatible routes, remaps colliding local IDs and keeps external connections and undo',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});try{
 const make=(id,x,y,size='100')=>({id,spec:{size},nodes:[{id:'a',x,y:0,z:0},{id:'b',x:y,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],engineering:[]});
 const a=make('A',0,1000),b=make('B',1000,2000),c=make('C',2000,3000,'80');
 insertPhysicalAttachment(b,{id:'S',component:'SUPPORT',segmentId:'s',stationMm:250,supportType:'REST'});
 e.replaceProject({model:{routes:[a,b,c],components:[],guides:[],connections:[{id:'BC',a:{routeId:'B',nodeId:'b'},b:{routeId:'C',nodeId:'a'}}]},selection:{activeRouteId:'A',ids:['A']}});
 const original=e.getRoutes(),join=(a,b)=>e.executeNetwork({type:'joinRoutes',a,b,toleranceMm:0});
 await join({routeId:'A',nodeId:'b'},{routeId:'B',nodeId:'a'});
 const r=e.getRoutes()[0];assert.equal(e.getRoutes().length,2);assert.equal(e.getRoutes()[1],original[2]);assert.equal(r.nodes.length,3);assert.equal(new Set(r.segments.map(s=>s.id)).size,2);assert.equal(r.segments[0].to,r.segments[1].from);
 assert.equal(e.getDerivedComponents().find(c=>c.id==='S').geometry.origin.x,1250);
 assert.equal(e.getState().model.connections[0].a.routeId,'A');assert.equal(e.getState().model.connections[0].a.nodeId,r.nodes.at(-1).id);
 await join({routeId:'A',nodeId:r.nodes.at(-1).id},{routeId:'C',nodeId:'a'});assert.equal(e.getRoutes().length,2);assert.match(e.getState().diagnostics.networkWarnings.join(';'),/specifications/);
 assert.equal(await e.undoAsync(),true);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getRoutes(),original);
 }finally{e.dispose();}
});
test('span replacement preserves endpoint IDs, physical properties and unresolved support source position',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0},{x:2000,y:0,z:0}],{size:'100'}),r=e.getActiveRoute(),s=r.segments[0];
 await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{routeId:id,segmentId:s.id,id:'station',component:'SUPPORT',stationMm:500,supportType:'REST'}}]);
 const before=e.getActiveRoute();await e.executePrepared([{type:'ROUTE_REPLACE_SPAN',payload:{routeId:id,segmentId:s.id,points:[{x:0,y:100,z:0},{x:1000,y:100,z:0}]}}]);
 const next=e.getActiveRoute();assert.equal(next.segments.length,4);assert.equal(next.segments[0].from,s.from);assert.equal(next.segments[2].to,s.to);assert.equal(next.segments[3],before.segments[1]);assert.equal(next.engineering[0].anchor,null);assert.deepEqual(next.engineering[0].lastPoint,{x:500,y:0,z:0});assert.match(e.getState().diagnostics.networkWarnings[0],/unresolved/);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getActiveRoute(),before);
 }finally{e.dispose();}
});

import './engineering-b2-runtime.smoke.mjs';
import './engineering-b3-quantities.smoke.mjs';


// IR-R01 independent source-to-output challenges.
import {pcfComponentsToCeg as irPcfCeg} from '../formats/pcf/pcf-to-ceg.js';
import {writeEngineeringPcf as irWritePcf} from '../formats/pcf/engineering-pcf-writer.js';
test('IR source roles never invent missing endpoints or origin',()=>{
 const ep2={x:120,y:10,z:20};const r=irPcfCeg([{id:'p',type:'PIPE',geometry:{ep2}},{id:'s',type:'SUPPORT',geometry:{origin:{x:10,y:20}}}]);
 assert.equal(r.components[0].geometry.ep1,null);assert.deepEqual(r.components[0].geometry.ep2,ep2);
 assert.equal(r.graph.components.s.anchorIds.length,0);assert.equal(r.components[1].geometry.origin,null);
 assert.ok(r.components[1].metadata.warnings.includes('SOURCE_COORDINATES_UNRESOLVED'));
});
test('IR explicit physical geometry survives CEG projection; unresolved reducer outlet is not fabricated',()=>{
 const c={id:'r',type:'REDUCER',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:200,y:0,z:0},bore:150,odMm:168.3,wallThicknessMm:7.11,reducerSmallOdMm:114.3,reducerSmallWallThicknessMm:6}};
 const r=irPcfCeg([c]),g=r.components[0].geometry;assert.equal(g.odMm,168.3);assert.equal(g.wallThicknessMm,7.11);assert.equal(g.reducerSmallOdMm,114.3);assert.equal(g.reducerSmallWallThicknessMm,6);
 const file=irWritePcf(r.graph);assert.match(file.text,/END-POINT 200 0 0\n/);assert.ok(file.warnings.some(w=>w.includes('outlet bore unavailable')));
 r.graph.components.r.attributes.BRANCH_SIZE='100';assert.match(irWritePcf(r.graph).text,/END-POINT 200 0 0 100\n/);
});

import {parsePcf as irParsePcf} from '../domains/piping/parser.js';
test('IR actual PCF serialization and parser preserve authored ID, unknown upstream port and reducer dimensions',()=>{
 const r=irPcfCeg([{id:'line-r',type:'REDUCER',geometry:{ep2:{x:200,y:0,z:0},bore:150,odMm:168.3,wallThicknessMm:7.11,reducerSmallOdMm:114.3,reducerSmallWallThicknessMm:6,outletBore:100}}]);
 const text=irWritePcf(r.graph).text,log={info(){},warn(){},error(){},count(){return 0;}};
 const [c]=irParsePcf(text,log);assert.equal(c.id,'line-r');assert.equal(c.geometry.ep1,null);assert.deepEqual(c.geometry.ep2,{x:200,y:0,z:0});assert.equal(c.geometry.outletBore,100);assert.equal(c.geometry.odMm,168.3);assert.equal(c.geometry.reducerSmallWallThicknessMm,6);
 const [s]=irParsePcf('SUPPORT\n    ENGINEERING-ID support-a\n',log);assert.equal(s.geometry.origin,null);assert.ok(s.metadata.warnings.includes('SOURCE_COORDINATES_UNRESOLVED'));
});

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
