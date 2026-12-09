import test from 'node:test';
import assert from 'node:assert/strict';
import {historyChangeSet,assembleStoredHistory} from '../core/engineering/history-storage.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {projectChangeSet,assembleProject} from '../core/engineering/project-format.js';
test('incremental history records are written once and undo only changes manifest',()=>{
 const e=createRouteEngine();try{
 const id=e.startRoute({x:0,y:0,z:0}),first=e.getState().history;
 e.addToPoint(id,{x:0,y:0,z:100});const second=e.getState().history;
 const initial=historyChangeSet(undefined,first),delta=historyChangeSet(first,second);
 assert.equal(initial.changes.length,1);assert.equal(delta.changes.length,1);
 e.undo();const third=e.getState().history,undo=historyChangeSet(second,third);
 assert.equal(undo.changes.length,0);assert.equal(undo.manifest.redo.length,1);
 const records=[...initial.changes,...delta.changes];
 const h=assembleStoredHistory(undo.manifest,records);assert.deepEqual(h.undoStack,third.undoStack);assert.deepEqual(h.redoStack,third.redoStack);
 const model=e.getState().model,d=projectChangeSet(null,model),meta={...d,name:'Recovered',selection:e.getState().selection,historyManifest:undo.manifest};
 const restored=assembleProject(meta,[...d.changes,...records]);assert.equal(restored.project.history.redoStack.length,1);
 const broken=assembleProject(meta,d.changes);assert.ok(broken.warnings.length);assert.ok(!broken.project.history);
 e.addToPoint(id,{x:0,y:0,z:200});const branch=historyChangeSet(third,e.getState().history);
 assert.equal(branch.changes.filter(c=>c.value===null).length,1);
 }finally{e.dispose();}
});

test('reusable specifications propagate defaults while preserving explicit route and segment overrides',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:()=>{throw Error('unavailable');}}});try{
 const a=e.startRoute({x:0,y:0,z:0},{size:'150',pipelineRef:'P-1'});e.addToPoint(a,{x:0,y:0,z:100});
 const b=e.startRoute({x:100,y:0,z:0},{size:'80',pipelineRef:'P-2'});e.addToPoint(b,{x:100,y:0,z:100});
 await e.executeNetwork({type:'saveSpecification',specId:'A1',values:{size:'100',schedule:'40',pipingClass:'A1',custom:{service:'Steam'}}});
 for(const routeId of [a,b])await e.executeNetwork({type:'assignSpecification',routeId,specId:'A1',retain:false});
 assert.equal(e.getRoutes()[0].spec.pipelineRef,'P-1');assert.equal(e.getRoutes()[0].spec.schedule,'40');
 await e.executePrepared([{type:'SET_ENGINEERING_PROPERTY',payload:{routeId:a,key:'schedule',value:'80'}}]);
 await e.executeNetwork({type:'saveSpecification',specId:'A1',values:{size:'100',schedule:'60',pipingClass:'A1'}});
 assert.equal(e.getRoutes()[0].spec.schedule,'80');assert.equal(e.getRoutes()[1].spec.schedule,'60');
 await e.executePrepared([{type:'SET_ENGINEERING_PROPERTY',payload:{routeId:a,key:'schedule',value:null}}]);
 assert.equal(e.getRoutes()[0].spec.schedule,'60');e.undo();assert.equal(e.getRoutes()[0].spec.schedule,'80');
 }finally{e.dispose();}
});

import {serializeEngineeringExport,buildEngineeringExportGraph} from '../formats/engineering/export-snapshot.js';
import {parsePcfText} from '../js/vendor/parsePcfText.js';
import {normalizePcfModel} from '../js/vendor/normalizePcfModel.js';
import {graphToGenericComponents} from '../core/geometry/geometry-view.js';
import {embedEngineeringProject,readEngineeringProject} from '../formats/gltf/engineering-glb-project.js';
test('PCF component conversion retains actual valve ports and custom attributes',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:()=>{throw Error('unavailable');}}});try{
 const routeId=e.startRoute({x:0,y:0,z:0},{size:'150',schedule:'40'});e.addToPoint(routeId,{x:0,y:0,z:3000});
 await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{routeId,segmentId:e.getActiveRoute().segments[0].id,id:'V',component:'VALVE',stationMm:1500,length:200,size:'150'}}]);
 const snapshot={model:e.getState().model};
 const v=graphToGenericComponents(buildEngineeringExportGraph(snapshot)).find(c=>c.id==='V');
 assert.equal(v.geometry.ep1.z,1400);assert.equal(v.geometry.ep2.z,1600);
 const result=serializeEngineeringExport('pcf',snapshot),parsed=normalizePcfModel(parsePcfText(result.text));
 const valve=parsed.components.find(c=>c.type==='VALVE');assert.equal(valve.ep1.z,1400);assert.equal(valve.ep2.z,1600);assert.equal(valve.attributes['ENGINEERING-ID'],'V');
 }finally{e.dispose();}
});
test('GLB embedding retains binary chunk and editable project',()=>{
 const json=new TextEncoder().encode('{"asset":{"version":"2.0"}}'),size=Math.ceil(json.length/4)*4;
 const bytes=new Uint8Array(20+size+12),v=new DataView(bytes.buffer);v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,bytes.length,true);v.setUint32(12,size,true);v.setUint32(16,0x4e4f534a,true);bytes.fill(32,20,20+size);bytes.set(json,20);
 v.setUint32(20+size,4,true);v.setUint32(24+size,0x004e4942,true);bytes.set([1,2,3,4],28+size);
 const state={model:{routes:[],components:[],guides:[]},selection:{ids:[]}};
 assert.equal(readEngineeringProject(bytes),null);
 const out=embedEngineeringProject(bytes,state);assert.deepEqual([...new Uint8Array(out).slice(-12)],[...bytes.slice(-12)]);
 assert.deepEqual(readEngineeringProject(out).project.model,state.model);
});

import {createMasterDbResolver} from '../data/masterdb-resolver.js';
import {applyResolverResult} from '../hud/hud-component-insert.js';
test('catalog selection respects schedule and incompatible dimensions remain unresolved',()=>{
 const rows=[{component:'VALVE',subtype:'GATE',size:'100',rating:'150',schedule:'40',length:200},{component:'VALVE',subtype:'GATE',size:'100',rating:'150',schedule:'80',length:300}];
 const resolver=createMasterDbResolver({getRows:()=>rows,setLastResolution(){}});
 const exact=resolver.resolveComponent({component:'VALVE',subtype:'GATE',size:'100',rating:'150',schedule:'80'});
 assert.equal(exact.resolved.length,300);assert.equal(exact.source,'master-db');
 const mismatch=resolver.resolveComponent({component:'VALVE',subtype:'GATE',size:'150',rating:'150',schedule:'80'});
 assert.ok(mismatch.warnings.includes('SIZE_FALLBACK'));
 const ctx=applyResolverResult({component:'VALVE',size:'150',length:200,provenance:'master-db'},mismatch);
 assert.equal(ctx.length,'');assert.ok(ctx.warnings.length);
});

import {routeRecordDelta,applyRouteRecordDelta,RouteWorkingSetCache} from '../core/engineering/route-record-delta.js';
import {RoutePreparationClient} from '../runtime/engineering/route-preparation-client.js';
import {Worker} from 'node:worker_threads';
test('record delta preserves unaffected node identity and sends only changed entries',()=>{
 const a={id:'r',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:0,y:0,z:100}],segments:[{id:'s',from:'a',to:'b'}]};
 const b=structuredClone(a);b.nodes[1].z=200;
 const d=routeRecordDelta(a,b);assert.equal(d.records.nodes.upserts.length,1);assert.ok(!d.records.segments);
 const next=applyRouteRecordDelta(a,d);assert.deepEqual(next,b);assert.equal(next.nodes[0],a.nodes[0]);assert.equal(next.segments,a.segments);
 const c=new RouteWorkingSetCache({maxRoutes:1,maxRecords:100});c.put(a,1);c.put({...b,id:'other'},2);assert.equal(c.get('r',1),null);
});
test('real preparation worker reuses multiple route working sets and returns local record deltas',async()=>{
 const messages=[];
 const c=new RoutePreparationClient({workerFactory:()=>{
  const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL('../runtime/engineering/route-preparation-worker.js',import.meta.url).href}});
  const a={postMessage:m=>{messages.push(m);w.postMessage(m);},terminate:()=>w.terminate()};w.on('message',data=>a.onmessage?.({data}));w.on('error',e=>a.onerror?.(e));return a;
 }});
 try{
 const make=async id=>(await c.prepare({id,original:null,commands:[{type:'ROUTE_START',payload:{routeId:id,x:0,y:0,z:0}}]})).route;
 const a=await make('a'),b=await make('b');
 const changed=await c.prepare({id:'a',original:a,commands:[{type:'ROUTE_SEGMENT_ADD',payload:{routeId:'a',dx:0,dy:0,dz:100}}]});
 assert.equal(messages.at(-1).capture.original,null);assert.equal(changed.route.nodes[0],a.nodes[0]);assert.equal(changed.route.nodes[1].z,100);
 await c.prepare({id:'b',original:b,commands:[{type:'ROUTE_SEGMENT_ADD',payload:{routeId:'b',dx:100,dy:0,dz:0}}]});
 assert.equal(messages.at(-1).capture.original,null);
 }finally{c.dispose();}
});

import {executeMacroAsync} from '../macro/macro-engine.js';
test('connected network rigid rotation preserves linked endpoints and support position',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:()=>{throw Error('unavailable');}}});try{
 const a=e.startRoute({x:0,y:0,z:0});e.addToPoint(a,{x:100,y:0,z:0});
 const b=e.startRoute({x:100,y:0,z:0});e.addToPoint(b,{x:200,y:0,z:0});
 const [ra,rb]=e.getRoutes();
 await e.executeNetwork({type:'link',a:{routeId:a,nodeId:ra.nodes[1].id},b:{routeId:b,nodeId:rb.nodes[0].id}});
 const ctx={getRouteEngine:()=>e};
 await executeMacroAsync('PIPE_SUPPORT ROUTE='+a+' SEGMENT='+ra.segments[0].id+' STATION=50 KIND=REST+GUIDE NAME=S1 ISONOTE=N1',ctx);
 await e.executeNetwork({type:'rotateNetwork',routeId:a,pivot:{x:0,y:0,z:0},axis:'Y',angle:-90});
 const [x,y]=e.getRoutes();assert.ok(Math.abs(x.nodes[1].z-100)<1e-8);assert.ok(Math.abs(y.nodes[0].z-100)<1e-8);
 const support=e.getDerivedComponents().find(c=>c.id==='S1');assert.ok(Math.abs(support.geometry.origin.z-50)<1e-8);assert.equal(support.attributes.ISONOTE,'N1');
 e.undo();assert.equal(e.getRoutes()[0].nodes[1].x,100);
 }finally{e.dispose();}
});
