import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {executeMacroAsync} from '../macro/macro-engine.js';
import {routeNode} from '../core/engineering/route-dependencies.js';
import {componentQuantities} from '../core/engineering/engineering-quantities.js';
import {teeBuffers} from '../geometry/annular-wall-kernel.js';
import {teeBranchDirection} from '../core/engineering/fitting-direction.js';
const pt=(x,y=0,z=0)=>({x,y,z}),spec={size:'150',odMm:200,wallThicknessMm:10},dims={branchOdMm:100,branchWallThicknessMm:5,branchSize:'80'};
const engine=()=>createRouteEngine({liveAuthority:{workerFactory:liveWorker}}),route=(e,id)=>e.getRoutes().find(r=>r.id===id);
const close=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);
const insert=(e,id,fields)=>e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId:id,segmentId:route(e,id).segments[0].id,id:'T',component:'TEE',stationMm:1500,length:800,branchLength:300,...dims,...fields})]);
const projected=e=>e.getDerivedComponents().find(c=>c.id==='T');
test('G03D edit CF01 actual worker insertion preserves 45 degree branch axis, CP, material, history and branch connectivity',async()=>{
 const e=engine();try{
  const id=e.createPolyline([pt(0),pt(3000)],spec),before=e.getState().model;
  await insert(e,id,{branchDirection:'AXIS:1,1,0'});const r=route(e,id),t=r.engineering[0],c=projected(e);
  assert.equal(r.segments.length,2);assert.equal(t.warning,undefined);assert.deepEqual(c.geometry.cp,pt(1500));
  close(c.geometry.bp.x,1500+300*Math.SQRT1_2);close(c.geometry.bp.y,300*Math.SQRT1_2);
  assert.ok(teeBuffers(c,{teeRadialSegments:96}));close(componentQuantities(c).metalVolumeM3,.004931618698515546,1e-9);
  await e.executePrepared([createCommand(CommandTypes.EXTEND_TEE_BRANCH,{routeId:id,id:'T',dx:500,dy:500,dz:0})]);
  assert.equal(route(e,id).segments.at(-1).from,t.ports.branch);
  assert.equal(await e.undoAsync(),true);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
  assert.equal(await e.redoAsync(),true);assert.deepEqual(projected(e).geometry.cp,pt(1500));
 }finally{e.dispose();}
});
test('G03D edit CF02 macro authors 135 degree axis without radial projection',async()=>{
 const e=engine();try{
  const id=e.createPolyline([pt(0),pt(3000)],spec),s=route(e,id).segments[0].id;
  const result=await executeMacroAsync('PIPE_ATTACHMENT TEE ROUTE='+id+' SEGMENT='+s+' ID=T STATION=1500 LENGTH=800 BRANCH_LENGTH=300 BRANCH_DIRECTION=AXIS:-1,1,0 BRANCHODMM=100 BRANCHWALLTHICKNESSMM=5 BRANCH_SIZE=80',{getRouteEngine:()=>e});
  assert.equal(result.warnings.length,0);const t=route(e,id).engineering[0],c=projected(e);
  close(t.branchDirection.x,-Math.SQRT1_2);close(t.branchDirection.y,Math.SQRT1_2);close(c.geometry.bp.x,1500-300*Math.SQRT1_2);assert.ok(teeBuffers(c,{teeRadialSegments:96}));
 }finally{e.dispose();}
});
test('G03D edit CF03 append command produces a true oblique tee at the original corner and trims run',async()=>{
 const e=engine();try{
  const id=e.createPolyline([pt(0),pt(1500)],spec),r=route(e,id);
  await e.executePrepared([createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId:id,fromNodeId:r.nodes.at(-1).id,to:pt(3000),tee:{id:'T',length:800,branchDelta:pt(300*Math.SQRT1_2,300*Math.SQRT1_2),...dims}})]);
  const next=route(e,id),t=next.engineering[0],c=projected(e);
  assert.ok(t.ports);assert.equal(t.warning,undefined);assert.deepEqual(c.geometry.cp,pt(1500));close(c.geometry.ep1.x,1100);close(c.geometry.ep2.x,1900);assert.ok(teeBuffers(c,{teeRadialSegments:96}));
 }finally{e.dispose();}
});
test('G03D edit GF01 parallel or too-short authored oblique branch retains original pipe and explicit unresolved record',async()=>{
 for(const fields of [{branchDirection:'AXIS:1,0,0'},{branchDirection:'AXIS:1,1,0',branchLength:50}]){
  const e=engine();try{const id=e.createPolyline([pt(0),pt(3000)],spec),prior=route(e,id);
   await insert(e,id,fields);const next=route(e,id);assert.deepEqual(next.segments,prior.segments);assert.ok(next.engineering[0].warning);assert.equal(next.engineering[0].ports,undefined);assert.equal(componentQuantities(projected(e)).metalVolumeM3,null);
  }finally{e.dispose();}
 }
});
test('G03D edit GF02 old radial XYZ and explicit axis preserve distinct orientation semantics',()=>{
 assert.deepEqual(teeBranchDirection(pt(1),'1,1,0'),pt(0,1));
 const a=teeBranchDirection(pt(1),'AXIS:1,1,0');close(a.x,Math.SQRT1_2);close(a.y,Math.SQRT1_2);
 assert.equal(teeBranchDirection(pt(1),'AXIS:garbage'),null);assert.equal(teeBranchDirection(pt(1),'AXIS:1,0,0'),null);
});
