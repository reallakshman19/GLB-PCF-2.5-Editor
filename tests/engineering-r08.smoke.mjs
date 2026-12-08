import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {prepareRouteCommand} from '../editor/scoped-route-command.js';
import {routeRecordDelta} from '../core/engineering/route-record-delta.js';
test('local pipe edits share unaffected immutable records and undo restores original route',()=>{
 const e=createRouteEngine();try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:100,y:0,z:0},{x:200,y:0,z:0},{x:300,y:0,z:0}],{size:'150'});
 const prior=e.getActiveRoute();
 e.moveNode(id,prior.nodes[1].id,{dx:0,dy:0,dz:100});
 const moved=e.getActiveRoute();assert.equal(moved.nodes[0],prior.nodes[0]);assert.equal(moved.nodes[2],prior.nodes[2]);assert.equal(moved.segments[2],prior.segments[2]);assert.equal(prior.nodes[1].z,0);
 e.execute({type:'SET_ENGINEERING_PROPERTY',payload:{routeId:id,segmentId:moved.segments[2].id,key:'schedule',value:'80'}});
 const edited=e.getActiveRoute();assert.equal(edited.nodes,moved.nodes);assert.equal(edited.segments[0],moved.segments[0]);assert.equal(moved.segments[2].properties,undefined);
 e.undo();assert.equal(e.getActiveRoute(),moved);e.undo();assert.equal(e.getActiveRoute(),prior);
 }finally{e.dispose();}
});
test('prepared append avoids copying prior node/segment records',()=>{
 const original={id:'r',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:100,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE',orientation:'HORIZONTAL'}],spec:{}};
 const {route}=prepareRouteCommand({id:'r',original,commands:[{type:'ROUTE_SEGMENT_ADD',payload:{routeId:'r',dx:100,dy:0,dz:0}}]});
 assert.equal(route.nodes[0],original.nodes[0]);assert.equal(route.segments[0],original.segments[0]);assert.equal(original.nodes.length,2);
 const d=routeRecordDelta(original,route);assert.equal(d.records.nodes.upserts.length,1);assert.equal(d.records.segments.upserts.length,1);
});

import {EngineeringDiagnostics,segmentDistance} from '../core/engineering/network-diagnostics.js';
import {EngineeringInventoryClient} from '../runtime/engineering/inventory-client.js';
import {Worker} from 'node:worker_threads';
test('diagnostics distinguishes real 3D clearance, connected ends, and unknown OD',async()=>{
 const mk=(id,a,b,od)=>({id,nodes:[{id:'a',...a},{id:'b',...b}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],spec:{custom:od?{OD_MM:od}:{}}});
 const p=(x,y,z)=>({x,y,z});
 const a=mk('a',p(0,0,0),p(1000,0,0),100),b=mk('b',p(500,-500,50),p(500,500,50),100),c=mk('c',p(500,-500,300),p(500,500,300),100);
 const d=mk('d',p(750,-100,0),p(750,100,0),null);
 assert.equal(segmentDistance(a.nodes[0],a.nodes[1],b.nodes[0],b.nodes[1]),50);
 const inv=new EngineeringDiagnostics();for(const r of [a,b,c,d])inv.updateRoute(r);
 const result=await inv.result();assert.equal(result.counts.PIPE_OVERLAP,1);assert.equal(result.counts.CENTERLINE_INTERSECTION,1);assert.equal(result.missingOD,1);assert.equal(result.counts.OPEN_END,8);
 const limited=await inv.result({maxComparisons:0});assert.equal(limited.partial,true);
});
test('real diagnostics worker updates changed routes and connections',async()=>{
 const c=new EngineeringInventoryClient({service:'diagnostics',createLocal:()=>new EngineeringDiagnostics(),workerFactory:()=>{
 const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL('../runtime/engineering/diagnostics-worker.js',import.meta.url).href}});
 const a={postMessage:m=>w.postMessage(m),terminate:()=>w.terminate()};w.on('message',data=>a.onmessage?.({data}));w.on('error',e=>a.onerror?.(e));return a;
 }});
 const mk=(id,x)=>({id,nodes:[{id:'a',x,y:0,z:0},{id:'b',x:x+100,y:0,z:0}],segments:[{id:'s',from:'a',to:'b'}]});
 const a=mk('a',0),b=mk('b',100),components=[];
 try{
 const first=await c.report({routes:[a,b],components,connections:[]});assert.equal(first.source,'worker');assert.equal(first.networkCount,2);
 const second=await c.report({routes:[a,b],components,connections:[{id:'L',a:{routeId:'a',nodeId:'b'},b:{routeId:'b',nodeId:'a'}}]});assert.equal(second.networkCount,1);assert.equal(second.counts.OPEN_END,2);
 }finally{c.dispose();}
});

import {projectImmutableRoute} from '../editor/immutable-route-projection.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {RouteGroupReconciler} from '../js/renderer/route-group-reconciler.js';
test('immutable projection reuses unaffected pipe and shares render projection',()=>{
 const e=createRouteEngine();try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:100,y:0,z:0},{x:200,y:0,z:0},{x:300,y:0,z:0}],{size:'150'});
 const before=e.getActiveRoute(),first=projectImmutableRoute(before),group=new RouteGroupReconciler();group.reset(e.getState().model);
 e.moveNode(id,before.nodes[1].id,{dx:0,dy:0,dz:30});
 const next=e.getActiveRoute(),second=projectImmutableRoute(next);
 assert.equal(second[2],first[2]);assert.notEqual(second[0],first[0]);assert.deepEqual(second,routeModelToComponents([next]));
 const diff=group.diff(e.getState().model);assert.ok(diff.updated.some(c=>c===second[0]));assert.ok(!diff.updated.some(c=>c.id===second[2].id));
 }finally{e.dispose();}
});

import {localProjectionDiff} from '../editor/immutable-route-projection.js';
import {routeSegmentRecords,updateLocalSpatialSegments} from '../runtime/engineering/spatial-segment-delta.js';
import {applyRouteRecordDelta} from '../core/engineering/route-record-delta.js';
test('fixed topology delta drives localized projection and spatial updates',()=>{
 const e=createRouteEngine();try{
 const id=e.createPolyline(Array.from({length:21},(_,i)=>({x:i*100,y:0,z:0})),{size:'150'});
 const old=e.getActiveRoute(),prior=projectImmutableRoute(old),published=routeSegmentRecords(old);
 e.moveNode(id,old.nodes[10].id,{dx:0,dy:0,dz:100});
 const next=e.getActiveRoute(),d=routeRecordDelta(old,next);
 assert.equal(d.fixedTopology,true);assert.equal(d.records.nodes.upserts.length,1);
 const applied=applyRouteRecordDelta(old,d);assert.deepEqual(applied,next);
 assert.deepEqual(projectImmutableRoute(applied),routeModelToComponents([next]));
 const diff=localProjectionDiff(old,applied);assert.equal(diff.updated.length,2);assert.equal(diff.added.length,3);
 assert.equal(projectImmutableRoute(applied)[0],prior[0]);
 const spatial=updateLocalSpatialSegments(old,applied,published);assert.equal(spatial.upserts.length,2);assert.deepEqual(published,routeSegmentRecords(next));
 }finally{e.dispose();}
});

import {cachedRouteMetrics} from '../editor/incremental-route-metrics.js';
import {routeMetrics} from '../editor/route-metrics.js';
import {ComponentRootIndex} from '../js/renderer/component-root-index.js';
test('incremental metrics match full computation for growing and shrinking extrema',()=>{
 const e=createRouteEngine();try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:100,y:0,z:0},{x:200,y:0,z:0},{x:300,y:0,z:0}]);
 for(const [idx,z] of [[1,100],[2,50],[1,0],[2,0],[0,50]]){
 const prior=e.getActiveRoute();cachedRouteMetrics(prior);e.moveNode(id,prior.nodes[idx].id,{x:prior.nodes[idx].x,y:0,z});
 const route=e.getActiveRoute(),a=cachedRouteMetrics(route),b=routeMetrics(route);
 assert.deepEqual(a.bounds,b.bounds);assert.deepEqual(a.orientations,b.orientations);
 for(const k of ['totalLength','verticalLength','horizontalLength','spatialLength'])assert.ok(Math.abs(a[k]-b[k])<1e-7);
 }
 }finally{e.dispose();}
});
test('authored scene removal does not scan unrelated object roots',()=>{
 const index=new ComponentRootIndex(),removed=[],disposed=[];
 const root={uuid:'target',parent:{remove:v=>removed.push(v)}},unrelated={traverse(){throw Error('Unrelated tree scanned');}};
 const renderer={_meshGroup:{children:[unrelated]},_symbolGroup:{children:[unrelated]},_labelGroup:{children:[unrelated]},_previewGroup:{children:[]},_meshIndex:new Map([['target',{id:'A'}],['other',{id:'B'}]]),_compIndex:new Map([['A',{}],['B',{}]]),_disposeObjectTree:o=>disposed.push(o)};
 index.add('A',root);assert.equal(index.remove('A',renderer),1);assert.deepEqual(removed,[root]);assert.deepEqual(disposed,[root]);assert.equal(renderer._meshIndex.size,1);assert.ok(renderer._compIndex.has('B'));
});

import {createSceneSnapshotCache} from '../js/renderer/scene-component-snapshot.js';
test('A01 scene revision snapshots are lazy, memoized and retain exact historical ordering',()=>{
 const cache=createSceneSnapshotCache(),source=[{id:'imported'}],r1=[{id:'a'}],r2=[{id:'b'}],inline=[],guides=[];
 const project=m=>m.routes;
 const before=cache.capture(source,{routes:r1,components:inline,guides},project);
 const after=cache.capture(source,{routes:r2,components:inline,guides},project);
 assert.equal(cache.stats().materializations,0);
 assert.equal(cache.capture(source,{routes:r2,components:inline,guides},project),after);
 assert.deepEqual(after.read().map(c=>c.id),['imported','b']);
 assert.deepEqual(before.read().map(c=>c.id),['imported','a']);
 assert.equal(after.read(),after.read());assert.equal(cache.stats().materializations,2);
});
test('A01 local edits publish a small delta without reading complete snapshot; undo preserves identities',()=>{
 const e=createRouteEngine(),cache=createSceneSnapshotCache(),group=new RouteGroupReconciler(),source=[];
 try{
 const id=e.createPolyline(Array.from({length:1001},(_,i)=>({x:i*100,y:0,z:0})));
 const before=e.getState().model,old=cache.capture(source,before,e.getDerivedComponents);group.reset(before);
 const beforeRoute=e.getActiveRoute();e.moveNode(id,beforeRoute.nodes[500].id,{dx:0,dy:0,dz:20});
 const next=e.getState().model,latest=cache.capture(source,next,e.getDerivedComponents),delta=group.diff(next);
 assert.ok(delta.changed);assert.ok(delta.updated.length+delta.added.length+delta.removedIds.length<10);
 assert.equal(cache.stats().materializations,0);
 assert.equal(group.diff({...next}).changed,false);
 assert.deepEqual(latest.read(),routeModelToComponents(next.routes));assert.deepEqual(old.read(),routeModelToComponents(before.routes));
 e.undo();assert.ok(group.diff(e.getState().model).changed);assert.deepEqual(e.getDerivedComponents(),old.read());
 }finally{e.dispose();}
});

import {ProjectionRecords} from '../editor/persistent-projection-records.js';
test('A05 large immutable projection shares untouched pages and preserves sparse corner order',()=>{
 const length=50000,base=ProjectionRecords.build(length,i=>({id:i})),old=base.get(100),next=base.withChanges([[300,{id:'changed'}],[301,null],[49999,{id:'last'}]]);
 assert.equal(next.changedPages,2);assert.equal(next.pages[0],base.pages[0]);assert.equal(next.get(100),old);assert.equal(base.get(300).id,300);assert.equal(next.get(300).id,'changed');assert.equal(next.get(301),undefined);assert.equal([...next].length,length-1);
 const sparse=ProjectionRecords.build(length,i=>i===99||i===49999?i:null),updated=sparse.withChanges([[99,null],[256,256]]);
 assert.deepEqual([...updated],[256,49999]);assert.deepEqual([...sparse],[99,49999]);
});
