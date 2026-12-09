import test from 'node:test';
import assert from 'node:assert/strict';
import {createEditorStore} from '../editor/editor-state-store.js';
import {createInitialHistoryState} from '../editor/history.js';
import {copyRouteNodes} from '../editor/route-copy-on-write.js';
import {replaceFixedRecords} from '../editor/fixed-collection-change.js';
import {encodeRuntimeHistoryRecord,replayRuntimeHistory} from '../editor/runtime-route-history.js';
import {makeHistoryDelta} from '../editor/route-history-delta.js';
import {AuthorityHydration,authorityHydrationPackets} from '../runtime/engineering/authority-hydration.js';
import {assembleStoredHistory,historyChangeSet} from '../core/engineering/history-storage.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {Worker} from 'node:worker_threads';

function route(id,count){
 const nodes=Array.from({length:count},(_,i)=>({id:'n'+i,x:i*100,y:0,z:0}));
 const segments=nodes.slice(1).map((n,i)=>({id:'s'+i,from:nodes[i].id,to:n.id,kind:'PIPE',orientation:'HORIZONTAL'}));
 return {id,nodes,segments,engineering:[],spec:{size:'150'}};
}
const stateFor=routes=>({model:{routes,components:[],guides:[],connections:[]},selection:{ids:[]},diagnostics:{},history:createInitialHistoryState()});
const command={type:'ROUTE_NODE_MOVE',payload:{},meta:{source:'test'}};
function commit(store,next){
 const state=store.getState();return store.applyPatch({model:{...state.model,routes:replaceFixedRecords(state.model.routes,[[0,next]])}},command);
}
test('G01R1 worker history retains changed records rather than 30 complete 50000-node revisions',()=>{
 const base=route('r',50000),other=route('other',2),seed=stateFor([base,other]),store=createEditorStore(seed,200,{adoptSeed:true,normalizeModel:true,compactHistory:true});
 for(let i=1;i<=30;i++){
  const r=store.getRoute('r');commit(store,copyRouteNodes(r,['n25000'],n=>({...n,z:i})));
 }
 const records=store.getState().history.undoStack;
 assert.equal(records.length,30);
 assert.ok(records.every(r=>r.storageEncoding==='route-local-v1'));
 for(const r of records){const c=r.patch.model.routes[0];assert.equal(c.before.v,undefined);assert.equal(c.after.v,undefined);assert.equal(c.local.forward.records.nodes.upserts.length,1);assert.equal(c.local.backward.records.nodes.upserts.length,1);}
 assert.ok(JSON.stringify(records).length<100000);
 for(let i=29;i>=0;i--){assert.equal(store.undo(),true);assert.equal(store.getRecord('r','nodes','n25000').z,i);assert.equal(store.getRoute('other'),other);}
 assert.deepEqual(store.getRoute('r'),base);
 for(let i=1;i<=30;i++){assert.equal(store.redo(),true);assert.equal(store.getRecord('r','nodes','n25000').z,i);}
 assert.equal(store.getState().history.undoStack[0],records[0]);
});
test('G01R1 exact reversible topology splice retains support and extension field presence',()=>{
 const a=route('r',10000),seed=stateFor([a]),newNode={id:'mid',x:250050,y:0,z:0};
 const i=2500,s=a.segments[i],segments=a.segments.slice();segments.splice(i,1,{...s,id:'left',to:'mid'},{...s,id:'right',from:'mid'});
 const b={...a,nodes:a.nodes.concat(newNode),segments,engineering:[{id:'support',anchor:{segmentId:'right',fraction:0.5}}],unknown:undefined};
 const after={...seed,model:{...seed.model,routes:[b]}},record=encodeRuntimeHistoryRecord({id:'split',patch:makeHistoryDelta(seed,after),meta:{deltaFormat:1}});
 assert.equal(record.storageEncoding,'route-runtime-v1');
 const d=record.patch.model.routes[0];assert.equal(d.before.v,undefined);assert.equal(d.after.v,undefined);
 assert.equal(d.runtime.forward.collections.segments.insert.length,2);assert.equal(d.runtime.backward.collections.segments.insert.length,1);
 assert.equal(d.runtime.forward.collections.nodes.insert.length,1);
 assert.ok(JSON.stringify(record).length<5000);
 const undone=replayRuntimeHistory(after,record,'before');assert.deepEqual(undone.model,seed.model);
 const redone=replayRuntimeHistory(undone,record,'after');assert.deepEqual(redone.model,after.model);
 assert.equal(Object.hasOwn(redone.model.routes[0],'unknown'),true);
 assert.equal(redone.model.routes[0].segments[9000],segments[9000]);
});
test('G01R1 streamed and synchronized worker history keeps compact records while legacy recovery remains exact',()=>{
 const seed=stateFor([route('r',100)]),publicStore=createEditorStore(seed,200,{adoptSeed:true});
 commit(publicStore,copyRouteNodes(publicStore.getRoute('r'),['n50'],n=>({...n,z:5})));
 commit(publicStore,copyRouteNodes(publicStore.getRoute('r'),['n51'],n=>({...n,z:9})));
 publicStore.undo();
 const state=publicStore.getState(),legacy=new AuthorityHydration(),compact=new AuthorityHydration({retainCompact:true});let a,b;
 for(const packet of authorityHydrationPackets(state,16)){a=legacy.accept(structuredClone(packet))||a;b=compact.accept(structuredClone(packet))||b;}
 assert.deepEqual(a.history,state.history);
 assert.equal(b.history.undoStack[0].storageEncoding,'route-local-v1');assert.equal(b.history.redoStack[0].storageEncoding,'route-local-v1');
 const {changes,manifest}=historyChangeSet(null,state.history,{compact:true});
 assert.deepEqual(assembleStoredHistory(manifest,changes,state.model),state.history);
 assert.equal(assembleStoredHistory(manifest,changes,state.model,{retainCompact:true}).undoStack[0].storageEncoding,'route-local-v1');
 const workerStore=createEditorStore(b,200,{adoptSeed:true,compactHistory:true});
 assert.equal(workerStore.redo(),true);assert.equal(workerStore.getRoute('r').nodes[51].z,9);
 assert.equal(workerStore.undo(),true);assert.equal(workerStore.undo(),true);assert.deepEqual(workerStore.getRoute('r'),seed.model.routes[0]);
});
function workerFactory(){
 const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL('../runtime/engineering/live-authority-worker.js',import.meta.url).href}});
 const adapter={postMessage:m=>w.postMessage(m),terminate:()=>w.terminate()};
 w.on('message',data=>adapter.onmessage?.({data}));w.on('error',e=>adapter.onerror?.(e));return adapter;
}
test('G01R1 actual authority mixed split, local edit, compatibility sync and replay preserve public project',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory,streamThreshold:1,hydrationChunkSize:32}});
 try{
  const id=e.createPolyline(Array.from({length:201},(_,i)=>({x:i*100,y:0,z:0}))),first=e.getActiveRoute(),n=first.nodes[50].id,s=first.segments[100].id;
  await e.warmActiveRoute();
  await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:n,dz:20}}]);
  const moved=e.getActiveRoute();
  await e.executePrepared([{type:'ROUTE_SPLIT_SEGMENT',payload:{routeId:id,segmentId:s,nodeId:'split-mid',firstSegmentId:'left',secondSegmentId:'right'}}]);
  const split=e.getActiveRoute();assert.equal(split.segments.length,first.segments.length+1);
  e.moveNode(id,n,{dz:5});const sync=e.getActiveRoute();
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getActiveRoute(),split);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getActiveRoute(),moved);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getActiveRoute(),first);
  for(let i=0;i<3;i++)assert.equal(await e.redoAsync(),true);
  assert.deepEqual(e.getActiveRoute(),sync);
  assert.ok(e.getState().history.undoStack.every(r=>!r.storageEncoding));
 }finally{e.dispose();}
});
