import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {routeNode} from '../core/engineering/route-dependencies.js';
import {radialFittingDirection} from '../core/engineering/fitting-direction.js';
import {specificationValues,effectiveSpecification,setRouteSpecificationProperty} from '../core/engineering/specification-registry.js';
import {executeMacroAsync} from '../macro/macro-engine.js';
const pt=(x,y=0,z=0)=>({x,y,z}),engine=()=>createRouteEngine({liveAuthority:{workerFactory:liveWorker}}),route=(e,id)=>e.getRoutes().find(r=>r.id===id);
const close=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);
const spec={size:'150',schedule:'40',odMm:168.3,wallThicknessMm:7.11};
test('G02C sloping pipe custom radial tee uses explicit orthogonal vector, invalid parallel input retains pipe',async()=>{
 const e=engine();try{
  const id=e.createPolyline([pt(0),pt(3000,3000,3000)],spec),r=route(e,id);
  const result=await executeMacroAsync('PIPE_ATTACHMENT TEE ROUTE='+id+' SEGMENT='+r.segments[0].id+' ID=T STATION=1500 LENGTH=200 BRANCH_LENGTH=300 BRANCH_DIRECTION=1,-1,0',{getRouteEngine:()=>e});
  assert.equal(result.warnings.length,0);const next=route(e,id),t=next.engineering[0],b=routeNode(next,t.ports.branch);
  close(t.branchDirection.x,Math.SQRT1_2);close(t.branchDirection.y,-Math.SQRT1_2);close(t.branchDirection.z,0);
  close(b.x-t.lastPoint.x,300*Math.SQRT1_2);close(b.y-t.lastPoint.y,-300*Math.SQRT1_2);close(b.z,t.lastPoint.z);
  await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId:id,segmentId:next.segments[1].id,component:'TEE',id:'bad',stationMm:500,length:200,branchLength:200,branchDirection:'1,1,1'})]);
  assert.equal(route(e,id).segments.length,2);assert.match(route(e,id).engineering[1].warning,/Unresolved/);
  assert.equal(radialFittingDirection(pt(1,0,0),'garbage',{allowAuto:true}),null);
 }finally{e.dispose();}
});
test('G02C custom eccentric radial offset preserves axial length and downstream physical outlet size',async()=>{
 const e=engine();try{
  const id=e.createPolyline([pt(0),pt(3000),pt(5000)],spec),r=route(e,id);
  await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId:id,segmentId:r.segments[0].id,component:'REDUCER',id:'R',subtype:'ECCENTRIC',stationMm:1500,length:200,branchSize:'100',odMm:168.3,wallThicknessMm:7.11,reducerSmallOdMm:114.3,reducerSmallWallThicknessMm:6,eccentricDirection:'0,1,1'})]);
  const next=route(e,id),f=next.engineering[0],a=routeNode(next,f.ports.runIn),b=routeNode(next,f.ports.runOut);
  close(b.x-a.x,200);close(b.y-a.y,27*Math.SQRT1_2);close(b.z-a.z,27*Math.SQRT1_2);
  close(next.nodes.at(-1).y,27*Math.SQRT1_2);assert.equal(next.segments.at(-1).properties.odMm,114.3);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(route(e,id),r);
 }finally{e.dispose();}
});
test('G02D connected pipe spec crosses explicit linked route, stops at reducer and conflicting local override, exact undo',async()=>{
 const e=engine();try{
  const a=e.createPolyline([pt(0),pt(1000)],spec),b=e.createPolyline([pt(1000),pt(4000),pt(5000)],{size:'80',odMm:88.9,wallThicknessMm:5});
  await e.executeNetwork({type:'link',a:{routeId:a,nodeId:route(e,a).nodes.at(-1).id},b:{routeId:b,nodeId:route(e,b).nodes[0].id},toleranceMm:1});
  const rb=route(e,b);
  await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId:b,segmentId:rb.segments[0].id,id:'R',component:'REDUCER',stationMm:1500,length:200,branchSize:'50',reducerSmallOdMm:60.3,reducerSmallWallThicknessMm:3})]);
  const before=e.getState().model,old=route(e,b),source=route(e,a).segments[0].id;
  await e.executeNetwork({type:'propagatePipeSpec',routeId:a,segmentId:source});
  const next=route(e,b);assert.equal(next.segments[0].properties.odMm,168.3);assert.equal(next.segments[1],old.segments[1]);assert.equal(next.segments[2].properties.odMm,60.3);
  assert.equal(next.nodes,old.nodes);assert.equal(e.getState().model.connections,before.connections);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
  await e.executePrepared([createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:b,segmentId:old.segments[0].id,key:'odMm',value:90})]);
  const conflict=await e.executeNetwork({type:'propagatePipeSpec',routeId:a,segmentId:source});
  assert.match(conflict.warnings.join('; '),/Explicit pipe specification retained/);assert.equal(route(e,b).segments[0].properties.odMm,90);
  await e.executeNetwork({type:'propagatePipeSpec',routeId:a,segmentId:source,overwriteLocal:true});
  assert.equal(route(e,b).segments[0].properties.odMm,168.3);assert.equal(route(e,b).segments[1].properties.odMm,60.3);
 }finally{e.dispose();}
});
test('G02D specification registry stores actual dimensions, invalidates stale inherited size and schedule dimensions',()=>{
 assert.deepEqual(specificationValues(spec),spec);
 const base=specificationValues(spec),local=effectiveSpecification(base,{size:'100'});
 assert.equal(local.odMm,null);assert.equal(local.wallThicknessMm,null);
 const r={id:'r',spec:{...base}};setRouteSpecificationProperty(r,'schedule','80');assert.equal(r.spec.odMm,null);assert.equal(r.spec.wallThicknessMm,null);
 assert.equal(effectiveSpecification(base,{size:'100',odMm:114.3,wallThicknessMm:6}).odMm,114.3);
});
