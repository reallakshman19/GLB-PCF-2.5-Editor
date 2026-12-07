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
