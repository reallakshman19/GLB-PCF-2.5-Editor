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
  const update=messages[1];assert.equal(update.routes[0].nodes[0].z,200);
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
