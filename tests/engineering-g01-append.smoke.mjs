import test from 'node:test';
import assert from 'node:assert/strict';
import {routeDependencies,routeNode} from '../core/engineering/route-dependencies.js';
import {appendRouteRecord} from '../editor/route-append-record.js';
import {routeAppendChange,trustedRouteAppend} from '../core/engineering/route-append-change.js';
import {routeRecordDelta,applyRouteRecordDelta} from '../core/engineering/route-record-delta.js';
import {PersistentLookup} from '../core/engineering/persistent-lookup.js';
import {copyRouteNodes} from '../editor/route-copy-on-write.js';
import {reconcileRemovedEndpoints} from '../editor/reconcile-topology.js';
import {replaceFixedRecords} from '../editor/fixed-collection-change.js';
import {projectImmutableRoute,localProjectionDiff} from '../editor/immutable-route-projection.js';
import {cachedRouteMetrics} from '../editor/incremental-route-metrics.js';

const route=(count=5)=>{const nodes=Array.from({length:count},(_,i)=>({id:'n'+i,x:i*100,y:0,z:0}));return {id:'r',nodes,segments:nodes.slice(1).map((n,i)=>({id:'s'+i,from:'n'+i,to:n.id,kind:'PIPE',orientation:'HORIZONTAL'})),engineering:[],spec:{size:'150'}};};
const append=(r,i,from=r.nodes.at(-1).id)=>appendRouteRecord(r,{payload:{fromNodeId:from,nodeId:'new'+i,segmentId:'seg'+i,to:{x:100000+i*100,y:i%2*100,z:0}}}).route;
function parity(r){const fast=routeDependencies(r),slow=routeDependencies(structuredClone(r));for(const k of Object.keys(slow))assert.deepEqual([...fast[k]],[...slow[k]],k);}

test('G01R1 persistent append indexes preserve 10000-span base and exact branch/corner order over 64 edits',()=>{
 const original=route(10001),base=routeDependencies(original);let r=original,earlier;
 for(let i=0;i<64;i++){
  const before=r;r=append(r,i,i%7===0?'n100':r.nodes.at(-1).id);
  assert.equal(trustedRouteAppend(before,r).segments.length,1);
  const index=routeDependencies(r);
  assert.ok(index.nodes instanceof PersistentLookup);assert.equal(index.nodes.base,base.nodes);
  assert.equal(index.attachments,base.attachments);assert.equal(index.nodes.size,r.nodes.length);
  if(i===15)earlier=r;
 }
 parity(r);parity(earlier);assert.equal(base.nodes.has('new0'),false);
 assert.equal(routeDependencies(earlier).nodes.has('new16'),false);
 assert.equal(routeNode(r,'new63').id,'new63');
 assert.ok(routeDependencies(r).nodes.layers.length<=7);
});

test('G01R1 actual append publication and fixed edits match independent full rebuild and exact previous geometry',()=>{
 const original=route(),base=routeDependencies(original),derived=projectImmutableRoute(original);cachedRouteMetrics(original);
 const next=append(original,0),delta=routeRecordDelta(original,next);
 assert.equal(delta.appendOnly,true);
 const replica=applyRouteRecordDelta(original,structuredClone(delta));
 assert.deepEqual(replica,next);parity(replica);
 assert.equal(routeDependencies(replica).nodes.base,base.nodes);
 const changes=localProjectionDiff(original,next);
 assert.ok(changes.added.some(c=>c.id.includes('seg0')));
 assert.equal(projectImmutableRoute(next)[0],derived[0]);
 const edited=copyRouteNodes(replica,['new0'],n=>({...n,z:125}));
 assert.equal(routeDependencies(edited),routeDependencies(replica));parity(edited);
 assert.equal(replica.nodes.at(-1).z,0);
 const rebuilt={...edited,segments:edited.segments.slice(0,-1)};
 assert.ok(!(routeDependencies(rebuilt).segments instanceof PersistentLookup));parity(rebuilt);
 assert.deepEqual(cachedRouteMetrics(next),cachedRouteMetrics(structuredClone(next)));
});

test('G01R1 append receipt cannot suppress real topology deletion and arbitrary reorder does not inherit index',()=>{
 const r=route(),other={...route(),id:'other'},link={id:'l',a:{routeId:'r',nodeId:'n4'},b:{routeId:'other',nodeId:'n0'}};
 const before={model:{routes:[r,other],connections:[link],components:[]}};
 const next=append(r,1),patch={model:{...before.model,routes:replaceFixedRecords(before.model.routes,[[0,next]])}};
 assert.equal(reconcileRemovedEndpoints(before,patch),patch);
 const deleted={...r,nodes:r.nodes.slice(0,-1),segments:r.segments.slice(0,-1)};
 assert.equal(trustedRouteAppend(r,deleted),null);
 const result=reconcileRemovedEndpoints(before,{model:{...before.model,routes:replaceFixedRecords(before.model.routes,[[0,deleted]])}});
 assert.equal(result.model.connections.length,0);
 const reordered={...next,nodes:next.nodes.slice().reverse()};
 assert.equal(routeAppendChange(r,reordered),null);parity(reordered);
 assert.equal(routeDependencies(reordered).nodes.get('new1'),0);
});
