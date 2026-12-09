import test from 'node:test';
import assert from 'node:assert/strict';
import {EngineeringEntityStore} from '../core/engineering/entity-store.js';
import {SegmentSpatialIndex} from '../core/engineering/segment-spatial-index.js';
import {RouteSpatialClient} from '../runtime/engineering/spatial-client.js';

const route=(id,z=0)=>({id,nodes:[{id:'a',x:0,y:0,z},{id:'b',x:0,y:0,z:z+3000}],segments:[{id:'s',from:'a',to:'b'}]});
const record=(id,refs=[])=>({id,type:'PIPE',refs});
test('local transaction, dependency closure, version conflict and undo',()=>{
  const s=new EngineeringEntityStore();
  s.commit(['a','b','c'].map((id,i)=>({id,value:record(id,i?[['a','b'][i-1]]:[])})));
  assert.deepEqual(s.dependents(['a']),['a','b','c']);
  const v=s.version('a');
  assert.deepEqual(s.commit([{id:'a',value:{...record('a'),z:7}}],{a:v}).affected,['a','b','c']);
  assert.throws(()=>s.commit([{id:'a',value:null}],{a:v}));
  assert.equal(s.get('a').z,7);
  s.undo();assert.equal(s.get('a').z,undefined);
  s.redo();assert.equal(s.get('a').z,7);
});
test('riser station, negative direction, overlapping elevations and removal',()=>{
  const s=new SegmentSpatialIndex();
  s.replaceRoute(route('a'));s.replaceRoute(route('b',5000));
  let r=s.query({x:0,y:0,z:1600});
  assert.equal(r.total,2);assert.equal(r.hits[0].station,1600);assert.equal(r.hits[0].tangent.z,1);
  assert.equal(s.query({x:0,y:0}).hits[0].elevationAmbiguous,true);
  assert.equal(s.query({x:0,y:0,z:1600},{mode:'3d'}).total,1);
  s.removeRoute('a');assert.equal(s.query({x:0,y:0}).total,1);
  const reversed=route('b');reversed.segments[0].from='b';reversed.segments[0].to='a';s.replaceRoute(reversed);
  assert.equal(s.query({x:0,y:0,z:1000}).hits[0].station,2000);
});
test('worker bridge coalesces changes and drops stale query result',async()=>{
  const messages=[];const worker={postMessage:m=>messages.push(m),terminate(){}};
  const c=new RouteSpatialClient({workerFactory:()=>worker});
  c.sync([route('a')]);const first=messages[0];
  c.sync([route('a',100)]);c.sync([route('a',200)]);
  assert.equal(messages.length,1);
  worker.onmessage({data:{id:first.id,revision:first.revision}});
  const update=messages[1];assert.equal(update.upserts[0].a.z,200);
  worker.onmessage({data:{id:update.id,revision:update.revision}});
  const pending=c.query({x:0,y:0,z:500});const query=messages[2];
  c.sync([]);worker.onmessage({data:{id:query.id,revision:query.revision,result:{hits:[]}}});
  assert.equal(await pending,null);assert.deepEqual(messages[3].removed,['a']);c.dispose();
});
test('local indexed queries exclude unrelated regions',()=>{
  const index=new SegmentSpatialIndex();
  for(let i=0;i<10000;i++){const r=route(String(i));for(const n of r.nodes)n.x=i*4000;index.replaceRoute(r);}
  const result=index.query({x:16000,y:0,z:900});
  assert.equal(result.total,1);assert.equal(result.hits[0].routeId,'4');
});

import {Worker} from 'node:worker_threads';
import {EngineeringAuthorityClient} from '../runtime/engineering/authority-client.js';
import {resolveRouteBreakPlacement} from '../hud/route-break-placement.js';
import {createRouteProjectionCache,createRouteMetricsCache} from '../editor/route-projection-cache.js';

function actualWorker(url){
  // Bridge only the browser worker transport; production worker module and
  // algorithms execute in a real independent Node worker thread.
  const wrapper=new URL('./engineering-worker-thread.mjs',import.meta.url);
  const w=new Worker(wrapper,{workerData:{module:url.href}});
  const adapter={postMessage:m=>w.postMessage(m),terminate:()=>w.terminate()};
  w.on('message',data=>adapter.onmessage?.({data}));
  w.on('error',e=>adapter.onerror?.(e));
  return adapter;
}
test('real authority worker transactions and undo',async()=>{
  const client=new EngineeringAuthorityClient({workerFactory:()=>actualWorker(new URL('../runtime/engineering/authority-worker.js',import.meta.url))});
  try{
    assert.equal((await client.commit([{id:'node',value:record('node')}])).revision,1);
    assert.equal((await client.request('get',{entityId:'node'})).version,1);
    await client.undo();assert.equal((await client.request('get',{entityId:'node'})).value,null);
    await client.redo();assert.equal((await client.request('get',{entityId:'node'})).value.id,'node');
  }finally{client.dispose();}
});
test('real spatial worker consumes committed route updates',async()=>{
  const client=new RouteSpatialClient({workerFactory:()=>actualWorker(new URL('../runtime/engineering/spatial-worker.js',import.meta.url))});
  try{
    client.sync([route('A')]);
    const result=await client.query({x:0,y:0,z:1234},{mode:'3d'});
    assert.equal(result.hits[0].station,1234);
    client.sync([route('A',5000)]);
    const next=await client.query({x:0,y:0,z:6000},{mode:'3d'});
    assert.equal(next.hits[0].point.z,6000);
  }finally{client.dispose();}
});
test('slow worker fallback projects onto actual riser, rejects stale route and endpoint',async()=>{
  let routes=[route('a')];
  const engine={getRoutes:()=>routes},shellApi={queryRouteSpatial:()=>new Promise(()=>{})};
  const params={engine,shellApi,routeId:'a',segmentId:'s',point:{x:10,y:40,z:1200},timeoutMs:1};
  assert.deepEqual(await resolveRouteBreakPlacement(params),{point:{x:0,y:0,z:1200}});
  assert.equal((await resolveRouteBreakPlacement({...params,point:{x:0,y:0,z:0}})).endpoint,true);
  const pending=resolveRouteBreakPlacement(params);routes=[route('a',100)];assert.equal(await pending,null);
});
test('unchanged route projections and metrics reuse their records',()=>{
  const a=route('a'),b=route('b',4000);
  const cache=createRouteProjectionCache(),metrics=createRouteMetricsCache();
  const before=cache.get([a,b]),oldMetrics=metrics([a,b]);
  const after=cache.get([route('a',100),b]),newMetrics=metrics([route('a',100),b]);
  assert.equal(before[1],after[1]);assert.equal(oldMetrics.routes.perRoute[1],newMetrics.routes.perRoute[1]);
  assert.equal(newMetrics.routes.totalLength,6000);
});

import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {commitPreparedLine} from '../hud/prepared-route-actions.js';
const workerFactory=()=>actualWorker(new URL('../runtime/engineering/route-preparation-worker.js',import.meta.url));
test('live prepared route transaction creates vertical pipe atomically and preserves unrelated route',async()=>{
  const engine=createRouteEngine({preparation:{workerFactory}});
  try{
    const other=engine.startRoute({x:500,y:0,z:0},{size:'80'});
    const untouched=engine.getRoutes().find(r=>r.id===other);
    const routeId='riser';
    const result=await engine.executePrepared([
      createCommand(CommandTypes.ROUTE_START,{routeId,x:0,y:0,z:2000,spec:{size:'150'}}),
      createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId,to:{x:0,y:0,z:5000}})
    ]);
    assert.equal(result.segments[0].orientation,'VERTICAL');
    assert.equal(engine.getRoutes()[0],untouched);
    assert.equal(engine.getState().history.undoStack.length,2);
    assert.equal(engine.getMetrics().verticalLength,3000);
  }finally{engine.dispose();}
});
test('prepared route conflict cannot overwrite synchronous edit',async()=>{
  const engine=createRouteEngine({preparation:{workerFactory}});
  try{
    const routeId=engine.startRoute({x:0,y:0,z:0});
    const pending=engine.executePrepared([createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId,to:{x:100,y:0,z:0}})]);
    engine.addToPoint(routeId,{x:0,y:0,z:100});
    await assert.rejects(pending,/Pipe changed/);
    assert.equal(engine.getActiveRoute().nodes.at(-1).z,100);
  }finally{engine.dispose();}
});
test('worker denial fallback uses same scoped handler and cancelled action never commits',async()=>{
  const engine=createRouteEngine({preparation:{workerFactory:()=>{throw Error('denied');}}});
  try{
    const id=engine.startRoute({x:0,y:0,z:0});
    const cmd=createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId:id,to:{x:0,y:0,z:100}});
    assert.equal(await engine.executePrepared([cmd],{isCurrent:()=>false}),null);
    assert.equal(engine.getActiveRoute().nodes.length,1);
    await engine.executePrepared([cmd]);assert.equal(engine.getActiveRoute().nodes.at(-1).z,100);
  }finally{engine.dispose();}
});

test('spatial worker publishes only changed segments and removes stale segments',async()=>{
  const messages=[];const worker={postMessage:m=>messages.push(m),terminate(){}};
  const c=new RouteSpatialClient({workerFactory:()=>worker});
  const a={id:'long',nodes:[{id:'0',x:0,y:0,z:0},{id:'1',x:0,y:0,z:100},{id:'2',x:100,y:0,z:100},{id:'3',x:200,y:0,z:100}],
    segments:[{id:'s1',from:'0',to:'1'},{id:'s2',from:'1',to:'2'},{id:'s3',from:'2',to:'3'}]};
  c.sync([a]);assert.equal(messages[0].upserts.length,3);
  worker.onmessage({data:{id:messages[0].id,revision:messages[0].revision}});
  const next=structuredClone(a);next.nodes[0].z=-100;next.segments.pop();
  c.sync([next]);assert.equal(messages[1].upserts.length,1);assert.equal(messages[1].upserts[0].segmentId,'s1');
  assert.deepEqual(messages[1].removedSegments,[{routeId:'long',segmentId:'s3'}]);
  c.dispose();
});
test('spatial delta updates leave unaffected index records unchanged',()=>{
  const i=new SegmentSpatialIndex();i.replaceRoute(route('a'));i.replaceRoute(route('b',5000));
  const before=i.records.get(i.key('b','s'));
  i.upsertSegment({routeId:'a',segmentId:'s',a:{x:10,y:0,z:0},b:{x:10,y:0,z:3000}});
  assert.equal(i.records.get(i.key('b','s')),before);
  assert.equal(i.query({x:10,y:0,z:1000},{mode:'3d',tolerance:1}).hits[0].station,1000);
  i.removeSegment('a','s');assert.equal(i.records.size,1);
});


import {fixedCollectionChange,replaceFixedRecords} from '../editor/fixed-collection-change.js';
import {NormalizedModelStore} from '../editor/normalized-model-store.js';
import {makeHistoryDelta,applyHistoryDelta} from '../editor/route-history-delta.js';
import {publishedModelDelta,applyPublishedModelDelta} from '../editor/published-model-delta.js';
import {reconcileRemovedEndpoints} from '../editor/reconcile-topology.js';
import {copyRouteNodes} from '../editor/route-copy-on-write.js';
import {mergePreparedRoute} from '../editor/scoped-route-command.js';

test('G01 fixed-position edits preserve index ownership, immutable predecessor and unrelated record identity',()=>{
 const routes=Array.from({length:10000},(_,i)=>route('r'+i)),model={routes,components:[],guides:[]};
 const index=new NormalizedModelStore(model),positions=index.tables.get('routes').positions,old=routes[5000];
 const next=copyRouteNodes(old,['b'],n=>({...n,z:3200}));
 const state={model,selection:{},diagnostics:{}};
 const patch=mergePreparedRoute(state,{id:old.id,original:old,commands:[{type:'ROUTE_NODE_MOVE'}]},{id:old.id,route:next},{getPosition:id=>index.getCollectionPosition('routes',id)});
 assert.deepEqual(fixedCollectionChange(routes,patch.model.routes),[5000]);
 index.publish(patch.model);
 assert.equal(index.tables.get('routes').positions,positions);
 assert.equal(index.getRoute(old.id),next);
 assert.equal(index.getRecord(old.id,'nodes','b').z,3200);
 assert.equal(old.nodes[1].z,3000);
 assert.equal(index.getRoute('r4999'),routes[4999]);
 const reordered=[...patch.model.routes].reverse();index.publish({...patch.model,routes:reordered});
 assert.notEqual(index.tables.get('routes').positions,positions);
 assert.equal(index.getCollectionPosition('routes','r5000'),4999);
});

test('G01 worker receipt and history replay share exact changed records in both directions',()=>{
 const a=route('a'),b=route('b'),next=copyRouteNodes(a,['b'],n=>({...n,z:3200}));
 const before={model:{routes:[a,b]},selection:{ids:[]},diagnostics:{}};
 const after={...before,model:{routes:replaceFixedRecords(before.model.routes,[[0,next]])}};
 const history=makeHistoryDelta(before,after);
 assert.deepEqual(history.model.routes.map(c=>c.id),['a']);
 assert.deepEqual(publishedModelDelta(before,after,history),publishedModelDelta(before,after));
 const receipt=structuredClone(publishedModelDelta(before,after,history));
 const replica=applyPublishedModelDelta(before,receipt);
 assert.deepEqual(replica.model,after.model);
 assert.equal(replica.model.routes[1],b);
 assert.deepEqual(fixedCollectionChange(before.model.routes,replica.model.routes),[0]);
 const undone=applyHistoryDelta(after,history,'before');
 assert.deepEqual(undone.model,before.model);
 assert.equal(undone.model.routes[0],a);
 const redone=applyHistoryDelta(undone,history,'after');
 assert.equal(redone.model.routes[0],next);
 assert.equal(redone.model.routes[1],b);
 assert.deepEqual(fixedCollectionChange(undone.model.routes,redone.model.routes),[0]);
});

test('G01 fixed topology cannot suppress actual endpoint deletion or erase imported unresolved fittings',()=>{
 const a=route('a'),b=route('b'),ref={routeId:'a',nodeId:'b'};
 const fitting={id:'valve',metadata:{portRefs:{in:ref}}},link={id:'l',a:ref,b:{routeId:'b',nodeId:'a'}};
 const state={model:{routes:[a,b],connections:[link],components:[fitting]},diagnostics:{}};
 const moved=copyRouteNodes(a,['b'],n=>({...n,z:3300}));
 const patch={model:{...state.model,routes:replaceFixedRecords(state.model.routes,[[0,moved]])}};
 assert.equal(reconcileRemovedEndpoints(state,patch),patch);
 const deleted={...a,nodes:[a.nodes[0]],segments:[]};
 const removed=reconcileRemovedEndpoints(state,{model:{...state.model,routes:replaceFixedRecords(state.model.routes,[[0,deleted]])}});
 assert.deepEqual(removed.model.connections,[]);
 assert.equal(removed.model.components[0].id,'valve');
 assert.match(removed.model.components[0].metadata.warnings[0],/Fitting port deleted/);
 assert.equal(state.model.connections[0],link);
});

test('G01 arbitrary collection reorder, addition and removal retain exact history ordering',()=>{
 const routes=[route('a'),route('b'),route('c')],before={model:{routes},selection:{}};
 const after={...before,model:{routes:[routes[2],route('d'),routes[0]]}};
 assert.equal(fixedCollectionChange(routes,after.model.routes),null);
 const delta=makeHistoryDelta(before,after);
 assert.deepEqual(applyHistoryDelta(after,delta,'before').model,before.model);
 assert.deepEqual(applyHistoryDelta(before,delta,'after').model,after.model);
 assert.throws(()=>replaceFixedRecords(routes,[[0,routes[1]]]),/Invalid fixed collection replacement/);
});


import {recordPositions,replaceRecordsById} from '../editor/fixed-collection-change.js';
import {routeRecords,connectionRecords,componentRecords,specificationRoutes} from '../core/engineering/network-record-index.js';
import {captureNetworkTransaction,prepareNetworkTransaction,mergeNetworkTransaction} from '../core/engineering/network-transaction.js';
import {protectFittingCommand} from '../editor/scoped-route-command.js';

test('G01B reverse memberships retain old revisions, rebind owners and preserve collection order',()=>{
 const rows=[{id:'f1',attributes:{ROUTE_ID:'a',BRANCH_ROUTE_ID:'b'},metadata:{portRefs:{in:{routeId:'a',nodeId:'b'}}}},{id:'f2',attributes:{ROUTE_ID:'c'}},{id:'f3',attributes:{ROUTE_ID:'a'}}];
 const before=componentRecords(rows),scope=before.scoped;
 assert.deepEqual(scope.collect(['b','a']),[rows[0],rows[2]]);
 const next=replaceRecordsById(rows,[{...rows[0],attributes:{ROUTE_ID:'c'},metadata:{portRefs:{in:{routeId:'d',nodeId:'b'}}}}]);
 const current=componentRecords(next);
 assert.deepEqual(current.scoped.collect(['c','d']),[next[0],rows[1]]);
 assert.deepEqual(current.scoped.get('a'),[rows[2]]);
 assert.equal(current.scoped.has('b'),false);
 assert.deepEqual(scope.get('b'),[rows[0]]);
 const newGeometry=replaceRecordsById(next,[{...next[0],geometry:{origin:{x:1,y:2,z:3}}}]);
 assert.equal(componentRecords(newGeometry).scoped.buckets,current.scoped.buckets);
 assert.equal(componentRecords(newGeometry).scoped.get('c')[0],newGeometry[0]);
 assert.equal(recordPositions(next),recordPositions(newGeometry));
});

test('G01B connected capture touches only selected graph; branch ownership and stale insertion retained',()=>{
 const routes=Array.from({length:10000},(_,i)=>route('r'+i,i*10));
 const links=[{id:'l1',a:{routeId:'r5000',nodeId:'b'},b:{routeId:'r5001',nodeId:'a'}},{id:'l2',a:{routeId:'r0',nodeId:'b'},b:{routeId:'r1',nodeId:'a'}}];
 const components=[{id:'branch',attributes:{ROUTE_ID:'r2',BRANCH_ROUTE_ID:'r5001'}},{id:'unrelated',attributes:{ROUTE_ID:'r0'}}];
 const state={model:{routes,components,connections:links},selection:{},diagnostics:{}};
 const command={type:'nodeEdit',routeId:'r5000',commands:[{type:'ROUTE_NODE_MOVE',payload:{routeId:'r5000',nodeId:'b',dz:25}}]};
 const capture=captureNetworkTransaction(state,command);
 assert.deepEqual(capture.originals,[routes[5000],routes[5001]]);
 assert.deepEqual(capture.components,[components[0]]);
 assert.deepEqual(capture.localConnections,[links[0]]);
 const result=prepareNetworkTransaction(capture);
 const patch=mergeNetworkTransaction(state,capture,result);
 assert.equal(patch.model.routes[5000].nodes[1].z,routes[5000].nodes[1].z+25);
 assert.equal(patch.model.routes[5001].nodes[0].z,routes[5001].nodes[0].z+25);
 assert.equal(patch.model.routes[0],routes[0]);
 assert.equal(patch.model.connections,links);
 assert.deepEqual(fixedCollectionChange(routes,patch.model.routes),[5000,5001]);
 assert.equal(routeRecords(routes).positions,routeRecords(patch.model.routes).positions);
 assert.throws(()=>mergeNetworkTransaction({...state,model:{...state.model,components:[...components,{id:'new',attributes:{ROUTE_ID:'r5001'}}]}},capture,result),/component list changed/);
});

test('G01B specification and protected port indexes follow exact reassignment and legacy owner aliases',()=>{
 const routes=[{...route('a'),specTemplateId:'A'},route('b')],prior=specificationRoutes(routes);
 const next=replaceRecordsById(routes,[{...routes[0],specTemplateId:'B'}]);
 assert.equal(specificationRoutes(next).has('A'),false);assert.equal(specificationRoutes(next).get('B')[0],next[0]);assert.equal(prior.get('A')[0],routes[0]);
 const l={id:'link',a:{routeId:'a',nodeId:'b'},b:{routeId:'b',nodeId:'a'}};
 const components=[{id:'old',attributes:{ROUTE_ID:'other'},metadata:{source:{routeId:'a'}}},{id:'port',metadata:{portRefs:{in:{routeId:'a',nodeId:'a'}}}}];
 const state={model:{routes,components,connections:[l]}};
 const command={type:'ROUTE_SEGMENT_ADD',payload:{routeId:'a',bend:{}}};
 protectFittingCommand(state,command);
 assert.deepEqual(new Set(command.payload.protectedPorts),new Set(['a','b']));
 assert.equal(command.payload.hasUnboundRouteComponents,true);
 assert.deepEqual(connectionRecords([l]).collect(['a','b']),[l]);
});

test('G01B geometry-only edit shares unchanged segment collection and exact prior topology',()=>{
 const original={...route('a'),segments:[{...route('a').segments[0],orientation:'VERTICAL'}]};
 const edited=copyRouteNodes(original,['b'],n=>({...n,z:4000}));
 assert.equal(edited.segments,original.segments);
 assert.equal(edited.nodes[0],original.nodes[0]);assert.equal(original.nodes[1].z,3000);
 const angled=copyRouteNodes(edited,['b'],n=>({...n,x:200}));
 assert.notEqual(angled.segments,edited.segments);
 assert.equal(edited.segments[0].orientation,'VERTICAL');
});

import './engineering-g01-command.smoke.mjs';

import './engineering-g01-history.smoke.mjs';

import './engineering-g01-append.smoke.mjs';

import './engineering-g01-transport.smoke.mjs';

import './engineering-g01-authority-macro.smoke.mjs';

import './engineering-g02-branch-replacement.smoke.mjs';

import './engineering-g02-direction-spec.smoke.mjs';

import './engineering-g02-restraints.smoke.mjs';

import './engineering-g03-quantities.smoke.mjs';

import './engineering-g03-contact-topology.smoke.mjs';

import './engineering-g03-physical-surfaces.smoke.mjs';

import './engineering-g03-oblique-edit.smoke.mjs';

import './engineering-g03-shell-contact-index.smoke.mjs';

import './engineering-g03-contact-delta.smoke.mjs';

import './engineering-g03-support-prism.smoke.mjs';

import './engineering-g03-shell-self-contact.smoke.mjs';

import './engineering-g04-glb-io.smoke.mjs';

import './engineering-g03-general-solids.smoke.mjs';

import './engineering-g03-boundary-areas.smoke.mjs';

import './engineering-s2-export-recovery.smoke.mjs';
