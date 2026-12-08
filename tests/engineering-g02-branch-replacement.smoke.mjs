import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {routeNode} from '../core/engineering/route-dependencies.js';
const pt=(x,y=0,z=0)=>({x,y,z});
const engine=()=>createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
const route=(e,id)=>e.getRoutes().find(r=>r.id===id);
const attachment=(e,id,component,extra={})=>e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId:id,segmentId:route(e,id).segments[0].id,id:'F',component,stationMm:1500,length:200,...extra})]);
const replacement=(e,id,component,extra={})=>e.executePrepared([createCommand(CommandTypes.REPLACE_PIPE_FITTING,{routeId:id,id:'F',component,...extra})]);
test('G02 branch translation follows explicit cross-route tee branches and preserves opposite span endpoint and unrelated identity',async()=>{
 const e=engine();try{
  const id=e.createPolyline([pt(0),pt(3000)]),other=e.createPolyline([pt(10000),pt(11000)]);
  await attachment(e,id,'TEE',{facing:'Y+',branchLength:100,branchSize:'50',branchOdMm:60.3,branchWallThicknessMm:3});
  let r=route(e,id),tee=r.engineering[0],branch=routeNode(r,tee.ports.branch),b=e.createPolyline([pt(branch.x,branch.y),pt(branch.x,branch.y+500)]);
  await e.executeNetwork({type:'link',a:{routeId:id,nodeId:branch.id},b:{routeId:b,nodeId:route(e,b).nodes[0].id},toleranceMm:1});
  const before=e.getState().model;r=route(e,id);const span=r.segments[0],hold=routeNode(r,span.from),end=routeNode(r,span.to);
  const result=await e.executeNetwork({type:'moveBranch',routeId:id,segmentId:span.id,nodeId:span.to,dx:0,dy:0,dz:250});
  assert.equal(result.warnings.length,0);assert.deepEqual(routeNode(route(e,id),hold.id),hold);assert.equal(routeNode(route(e,id),end.id).z,250);
  assert.equal(routeNode(route(e,id),tee.ports.runOut).z,250);assert.equal(routeNode(route(e,id),tee.ports.branch).z,250);
  assert.deepEqual(route(e,b).nodes.map(n=>n.z),[250,250]);assert.equal(route(e,other),before.routes.find(r=>r.id===other));
  assert.equal(e.getState().model.connections,before.connections);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
  assert.equal(await e.redoAsync(),true);assert.equal(route(e,b).nodes[1].z,250);
 }finally{e.dispose();}
});
test('G02 cyclic branch warns and moves explicit endpoint without silently translating closed network',async()=>{
 const e=engine();try{
  const id=e.createPolyline([pt(0),pt(100),pt(100,100),pt(0,100)]),r=route(e,id);
  await e.executePrepared([createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId:id,fromNodeId:r.nodes.at(-1).id,to:pt(0)})]);
  // Use an explicit link via another route to close the loop, not coincidence.
  const rr=route(e,id),bridge=e.createPolyline([pt(0),pt(0,-100)]);
  await e.executeNetwork({type:'link',a:{routeId:id,nodeId:rr.nodes[0].id},b:{routeId:bridge,nodeId:route(e,bridge).nodes[0].id},toleranceMm:1});
  await e.executeNetwork({type:'link',a:{routeId:id,nodeId:rr.nodes.at(-1).id},b:{routeId:bridge,nodeId:route(e,bridge).nodes[1].id},toleranceMm:1});
  const before=route(e,id),span=before.segments[0],res=await e.executeNetwork({type:'moveBranch',routeId:id,segmentId:span.id,nodeId:span.to,dx:0,dy:0,dz:20});
  assert.match(res.warnings.join('; '),/Alternate connected path/);assert.equal(routeNode(route(e,id),span.from).z,0);assert.equal(routeNode(route(e,id),span.to).z,20);
  assert.equal(route(e,id).nodes[2],before.nodes[2]);
 }finally{e.dispose();}
});
test('G02 valve to flange replacement preserves port geometry and connections, removes old fitting dimensions and warns nominal mismatch',async()=>{
 const e=engine();try{
  const id=e.createPolyline([pt(0),pt(3000)]);await attachment(e,id,'VALVE',{valveBodyOdMm:250,odMm:168.3,wallThicknessMm:7,dryMassKg:99,isonote:'TAG-A'});
  const before=e.getState().model,old=route(e,id),record=old.engineering[0];
  await replacement(e,id,'FLANGE',{fields:{subtype:'WN',length:120,flangeOdMm:250,flangeThicknessMm:30}});
  const next=route(e,id),f=next.engineering[0];
  assert.equal(f.type,'FLANGE');assert.deepEqual(f.ports,record.ports);assert.equal(next.nodes,old.nodes);assert.equal(next.segments,old.segments);
  assert.equal(f.payload.valveBodyOdMm,undefined);assert.equal(f.payload.dryMassKg,undefined);assert.equal(f.payload.isonote,'TAG-A');assert.match(f.warning,/differs from existing 200/);
  const projected=e.getDerivedComponents().find(c=>c.id==='F');assert.equal(projected.type,'FLANGE');assert.equal(projected.geometry.ep1.x,1400);assert.equal(projected.geometry.ep2.x,1600);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);assert.equal(await e.redoAsync(),true);assert.equal(route(e,id).engineering[0].type,'FLANGE');
 }finally{e.dispose();}
});
test('G02 tee replacement retains open branch and can author explicit new tee port without fabricating dimensions',async()=>{
 const e=engine();try{
  const id=e.createPolyline([pt(0),pt(3000)]);await attachment(e,id,'TEE',{facing:'Y+',branchLength:100,branchSize:'50'});
  await e.executePrepared([createCommand(CommandTypes.EXTEND_TEE_BRANCH,{routeId:id,id:'F',dx:0,dy:500,dz:0})]);
  const old=route(e,id),branch=old.engineering[0].ports.branch;
  await replacement(e,id,'VALVE',{fields:{length:200}});let next=route(e,id);
  assert.equal(next.engineering[0].ports.branch,undefined);assert.ok(routeNode(next,branch));assert.ok(next.segments.some(s=>s.from===branch));assert.match(next.engineering[0].warning,/open endpoint/);
  await replacement(e,id,'TEE',{fields:{length:200},branchPoint:pt(1500,0,100)});next=route(e,id);
  const port=next.engineering[0].ports.branch;assert.notEqual(port,branch);assert.deepEqual({...routeNode(next,port),id:undefined},{id:undefined,x:1500,y:0,z:100});
  assert.ok(next.segments.some(s=>s.from===branch));assert.equal(next.engineering[0].payload.branchOdMm,undefined);
 }finally{e.dispose();}
});
