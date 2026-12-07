import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfSpatialIndex} from '../formats/dxf/spatial/dxf-spatial-index.js';
import {createRouteEngine} from '../editor/route-engine.js';

test('window uses complete bounds only when all occurrence paths are eligible',()=>{
 const s=new DxfSpatialIndex();
 const line=(sourceEntityId,x,visible=true)=>({sourceEntityId,type:'LINE',points:[{x,y:0,z:0},{x:x+1,y:1,z:0}],style:{visible}});
 s.loadFromRenderModel({primitives:[line('mixed',1),line('mixed',100,false),line('inside',2),line('outside',200),line('hidden',2,false)]});
 const q={minX:0,minY:-1,maxX:10,maxY:10};
 assert.deepEqual(s.searchWindow(q).sort(),['inside','mixed']);
 assert.deepEqual(s.searchWindow(q,{includeHidden:true}).sort(),['hidden','inside']);
 const item=s.itemMap.get('mixed');assert.ok(item.selectionPathBounds);
 // Re-evaluate visibility at query time, rather than freezing it in a cache.
 item.paths[1].visible=true;assert.deepEqual(s.searchWindow(q),['inside']);
});
test('splitting a reduced-size pipe retains both local property overrides',async()=>{
 const e=createRouteEngine();try{
 const id=e.startRoute({x:0,y:0,z:0},{size:'150'});e.addToPoint(id,{x:0,y:0,z:1000});
 const s=e.getActiveRoute().segments[0];
 e.execute({type:'SET_ENGINEERING_PROPERTY',payload:{routeId:id,segmentId:s.id,key:'size',value:'80'}});
 e.splitSegment(id,s.id,{x:0,y:0,z:500});
 assert.deepEqual(e.getActiveRoute().segments.map(s=>s.properties.size),['80','80']);
 }finally{e.dispose();}
});

test('linked endpoint move propagates only connected nodes and preserves initial gap',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:()=>{throw Error('unavailable');}}});try{
 const a=e.startRoute({x:0,y:0,z:0});e.addToPoint(a,{x:0,y:0,z:100});
 const b=e.startRoute({x:1,y:0,z:100});e.addToPoint(b,{x:100,y:0,z:100});
 let [ra,rb]=e.getRoutes();const end=ra.nodes[1].id,start=rb.nodes[0].id;
 await e.executeNetwork({type:'link',a:{routeId:a,nodeId:end},b:{routeId:b,nodeId:start},toleranceMm:2});
 await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:a,nodeId:end,dx:10,dy:20,dz:30}}]);
 [ra,rb]=e.getRoutes();assert.equal(ra.nodes[1].z,130);assert.equal(rb.nodes[0].z,130);assert.equal(rb.nodes[0].x-ra.nodes[1].x,1);assert.equal(rb.nodes[1].x,100);
 e.undo();assert.equal(e.getRoutes()[1].nodes[0].z,100);
 e.moveNode(a,end,{dx:0,dy:0,dz:50});assert.equal(e.getRoutes()[1].nodes[0].z,150);
 }finally{e.dispose();}
});
test('moving one valve port preserves face-to-face length',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:()=>{throw Error('unavailable');}}});try{
 const id=e.startRoute({x:0,y:0,z:0});e.addToPoint(id,{x:0,y:0,z:3000});
 await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{routeId:id,segmentId:e.getActiveRoute().segments[0].id,id:'V',component:'VALVE',stationMm:1500,length:200}}]);
 const port=e.getActiveRoute().engineering[0].ports.runIn;
 e.moveNode(id,port,{dx:50,dy:0,dz:0});
 const v=e.getDerivedComponents().find(c=>c.id==='V');assert.equal(v.geometry.ep1.x,50);assert.equal(v.geometry.ep2.x,50);assert.equal(v.geometry.ep2.z-v.geometry.ep1.z,200);
 }finally{e.dispose();}
});

import {createProject,parseProject} from '../core/engineering/project-format.js';
test('native project restores undo and redo delta history including network links',()=>{
 const e=createRouteEngine(),f=createRouteEngine();try{
 const id=e.startRoute({x:0,y:0,z:0});e.addToPoint(id,{x:0,y:0,z:100});e.addToPoint(id,{x:0,y:0,z:200});e.undo();
 const project=parseProject(JSON.stringify(createProject(e.getState()))).project;
 f.replaceProject(project);assert.equal(f.getActiveRoute().nodes.at(-1).z,100);
 assert.equal(f.redo(),true);assert.equal(f.getActiveRoute().nodes.at(-1).z,200);
 assert.equal(f.undo(),true);assert.equal(f.getActiveRoute().nodes.at(-1).z,100);
 assert.equal(f.undo(),true);assert.equal(f.getActiveRoute().nodes.length,1);
 }finally{e.dispose();f.dispose();}
});

import {executeMacro,executeMacroAsync,executeMacroScriptReportAsync} from '../macro/macro-engine.js';
import {Worker} from 'node:worker_threads';
function routeWorker(){
 const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL('../runtime/engineering/route-preparation-worker.js',import.meta.url).href}});
 const a={postMessage:m=>w.postMessage(m),terminate:()=>w.terminate()};w.on('message',data=>a.onmessage?.({data}));w.on('error',e=>a.onerror?.(e));return a;
}
test('async macro LINE and MOVE use real worker and preserve sequential context',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:routeWorker}}),ctx={getRouteEngine:()=>e};
 try{
 const result=await executeMacroAsync('LINE START=0,0,0 Z1000 SIZE=150',ctx);
 const route=e.getRoutes().find(r=>r.id===result.routeId);
 assert.equal(route.nodes[1].z,1000);
 const report=await executeMacroScriptReportAsync('MOVE '+route.nodes[1].id+' 0,0,100 ROUTE='+route.id+'\nROUTE_INFO ROUTE='+route.id,ctx);
 assert.equal(report.successCount,2);assert.equal(e.getRoutes()[0].nodes[1].z,1100);
 const sync=executeMacro('LINE START=0,0,0 X100 SIZE=80',ctx);
 assert.ok(sync.routeId);assert.equal(e.getRoutes().length,2);
 }finally{e.dispose();}
});
