import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {AuthorityHydration,authorityHydrationBatches,packAuthorityHydrationBatch} from '../runtime/engineering/authority-hydration.js';
import {AuthorityTransportWindow,estimateTransportBytes,transportArrayChunks} from '../runtime/engineering/authority-transport-budget.js';
import {fragmentAuthorityValue,AuthorityFragmentReceiver} from '../runtime/engineering/authority-fragments.js';
import {createRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
const points=n=>Array.from({length:n},(_,i)=>({x:i*100,y:0,z:i%3}));
test('G01R2 history hydration fragments creation audit and deleted-route records without changing public recovery',()=>{
 const e=createRouteEngine();
 try{
  const id=e.createPolyline(points(800)),route=e.getActiveRoute();
  e.execute({type:'ROUTE_DELETE',payload:{routeId:id}});
  const state=e.getState(),receiver=new AuthorityHydration();let decoded,count=0;
  assert.equal(state.model.routes.length,0);
  for(const batch of authorityHydrationBatches(state,32,16384)){
   for(const packet of structuredClone(batch)){
    if(packet.kind==='historyPart'){assert.ok(packet.records.length<=32);count++;}
    decoded=receiver.accept(packet)||decoded;
   }
  }
  assert.ok(count>50);assert.deepEqual(decoded.history,state.history);assert.deepEqual(decoded.model,state.model);
  e.replaceProject(decoded);assert.equal(e.undo(),true);assert.deepEqual(e.getActiveRoute(),route);
 }finally{e.dispose();}
});
test('G01R2 fragment receiver preserves sparse positions and undefined, rejects incomplete or duplicate pieces',()=>{
 const sparse=new Array(100);sparse[50]={number:-0,optional:undefined};sparse[99]='last';
 const record={a:sparse,b:sparse,extra:new Float64Array([Math.PI,-0])},plan=fragmentAuthorityValue(record,8,1024);
 assert.equal(plan.count,1);
 const receiver=new AuthorityFragmentReceiver(structuredClone(plan.header),plan.arrays),parts=[...plan.parts()];
 receiver.accept(structuredClone(parts[0]));assert.throws(()=>receiver.accept(parts[0]),/offset/);assert.throws(()=>receiver.finish(),/Incomplete/);
 for(const part of parts.slice(1))receiver.accept(structuredClone(part));
 const restored=receiver.finish();assert.deepEqual(restored,record);assert.equal(restored.a,restored.b);
});
test('G01R2 byte pressure bounds concurrent messages and permits an oversized indivisible record alone',()=>{
 const w=new AuthorityTransportWindow(1000);
 assert.equal(w.canSend(800),true);w.sent(1,800);assert.equal(w.canSend(300),false);
 w.sent(2,100);assert.equal(w.canSend(150),false);w.ack(1);assert.equal(w.canSend(150),true);
 assert.equal(w.canSend(1500),false);w.ack(2);assert.equal(w.canSend(1500),true);w.sent(3,1500);assert.equal(w.oversized,1);assert.equal(w.canSend(1),false);w.ack(3);assert.equal(w.bytes,0);
 const rows=[{text:'a'.repeat(2000)},...Array.from({length:10},()=>({text:'b'.repeat(300)}))],chunks=[...transportArrayChunks(rows,4,1000)];
 assert.equal(chunks[0].records.length,1);assert.deepEqual(chunks.flatMap(c=>c.records),rows);assert.ok(estimateTransportBytes(chunks[0].records[0])>1000);
});
test('G01R2 actual worker streams deleted-history cold seed and subsequent large compatibility sync before replay',async()=>{
 const settings=createRuntimeSettings();settings.update({hydrationThreshold:1000000,hydrationChunkSize:32,hydrationMessageKiB:16,hydrationInFlightMiB:1,hydrationWindow:4});
 let coldParts=0,syncParts=0;
 const e=createRouteEngine({liveAuthority:{settings,workerFactory:()=>{const w=liveWorker(),post=w.postMessage.bind(w);w.postMessage=(m,t)=>{if(m.hydrateBatch)coldParts+=m.hydrateBatch.filter(p=>p.kind==='historyPart').length;if(m.syncBatch)syncParts+=m.syncBatch.filter(p=>p.kind==='syncPart').length;post(m,t);};return w;}}});
 try{
  const id=e.createPolyline(points(800)),old=e.getActiveRoute();
  e.execute({type:'ROUTE_DELETE',payload:{routeId:id}});
  assert.equal(await e.warmActiveRoute(),true);assert.ok(coldParts>50);
  assert.ok(e.getAuthorityWarmProfile().transportPeakEstimatedBytes<=1024*1024);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getActiveRoute(),old);
  const second=e.createPolyline(points(700));assert.equal(e.getRoutes().length,2);
  assert.equal(await e.undoAsync(),true);assert.ok(syncParts>30);assert.equal(e.getRoutes().length,1);
  assert.equal(await e.redoAsync(),true);assert.equal(e.getRoutes().length,2);assert.ok(e.getRoutes().some(r=>r.id===second));assert.deepEqual(e.getRoutes().find(r=>r.id===id),old);
 }finally{e.dispose();}
});
