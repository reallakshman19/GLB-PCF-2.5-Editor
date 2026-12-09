import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
const engine=()=>createRouteEngine({preparation:{workerFactory:()=>{throw Error('worker unavailable');}}});
function riser(e){const id=e.startRoute({x:0,y:0,z:0},{size:'150',schedule:'40',pipingClass:'A1',insulation:'HOT'});e.addToPoint(id,{x:0,y:0,z:3000});return e.getActiveRoute();}
function insert(e,r,type,extra={}){return e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId:r.id,segmentId:r.segments[0].id,component:type,stationMm:1500,id:type,length:200,...extra})]);}
test('vertical valve trims pipe and uses shared node ports',async()=>{
 const e=engine();try{const r=riser(e);const next=await insert(e,r,'VALVE');
 assert.equal(next.segments.length,2);assert.equal(next.nodes.at(-1).z,3000);
 const v=e.getDerivedComponents().find(c=>c.id==='VALVE');
 assert.equal(v.geometry.ep1.z,1400);assert.equal(v.geometry.ep2.z,1600);
 assert.equal(v.attributes.SCHEDULE,'40');assert.equal(v.attributes['PIPING-CLASS'],'A1');
 assert.equal(e.getMetrics().totalLength,2800);
 assert.equal(next.segments[0].to,next.engineering[0].ports.runIn);
 }finally{e.dispose();}
});
test('vertical tee has horizontal branch and unresolved dimensions do not trim',async()=>{
 const e=engine();try{let r=riser(e);await insert(e,r,'TEE',{branchLength:100,facing:'AUTO'});
 const v=e.getDerivedComponents().find(c=>c.id==='TEE');assert.equal(v.geometry.bp.x,100);assert.equal(v.geometry.bp.z,1500);
 }finally{e.dispose();}
 const f=engine();try{const r=riser(f);await insert(f,r,'FLANGE',{length:''});
 assert.equal(f.getActiveRoute().segments.length,1);
 assert.ok(f.getDerivedComponents().find(c=>c.id==='FLANGE').metadata.warnings.length);
 }finally{f.dispose();}
});
test('support follows pipe, split rehomes station, property overrides retained',async()=>{
 const e=engine();try{let r=riser(e);await insert(e,r,'SUPPORT',{subtype:'REST+GUIDE+LINESTOP',supportName:'S-101',isonote:'NOTE'});
 r=e.getActiveRoute();e.moveNode(r.id,r.nodes[1].id,{x:0,y:0,z:4000});
 let s=e.getDerivedComponents().find(c=>c.id==='SUPPORT');assert.equal(s.geometry.origin.z,2000);assert.equal(s.metadata.restraints.length,3);assert.equal(s.attributes.ISONOTE,'NOTE');
 r=e.getActiveRoute();e.splitSegment(r.id,r.segments[0].id,{x:0,y:0,z:1000});
 s=e.getDerivedComponents().find(c=>c.id==='SUPPORT');assert.equal(s.geometry.origin.z,2000);
 await e.executePrepared([createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:r.id,id:'SUPPORT',key:'CUSTOM-LOAD',value:42})]);
 s=e.getDerivedComponents().find(c=>c.id==='SUPPORT');assert.equal(s.attributes['CUSTOM-LOAD'],42);
 }finally{e.dispose();}
});
test('selected fitting deletion does not delete route',async()=>{
 const e=engine();try{const r=riser(e);await insert(e,r,'VALVE');await e.executePrepared([createCommand(CommandTypes.DELETE_PIPE_ATTACHMENT,{routeId:r.id,id:'VALVE'})]);
 assert.equal(e.getActiveRoute().segments.length,2);assert.ok(!e.getDerivedComponents().some(c=>c.id==='VALVE'));
 }finally{e.dispose();}
});

// IR-S2-C2 physical command ownership and station-preserving split regressions.
test('IR-S2-C2 CF01 generic API with explicit host uses physical insertion and history',()=>{
 const e=createRouteEngine();try{
  const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{}, {routeId:'hosted'});
  const r=e.getActiveRoute(),segmentId=r.segments[0].id;
  const rows=e.insertComponent({id:'valve',component:'VALVE',routeId:id,segmentId,point:{x:500,y:0,z:0},length:200});
  assert.equal(rows[0].id,'valve');assert.equal(e.getInlineComponents().length,0);
  assert.equal(e.getMetrics().totalLength,800);
  assert.equal(e.getActiveRoute().engineering.length,1);
  assert.equal(rows[0].geometry.ep1.x,400);assert.equal(rows[0].geometry.ep2.x,600);
  for(let i=0;i<100;i++){
   assert.equal(e.undo(),true);assert.equal(e.getMetrics().totalLength,1000);assert.equal(e.getActiveRoute().engineering?.length||0,0);
   assert.equal(e.redo(),true);assert.equal(e.getMetrics().totalLength,800);assert.equal(e.getActiveRoute().engineering.length,1);
  }
 }finally{e.dispose();}
});
test('IR-S2-C2 CF02 split projects XYZ and preserves attached station, endpoints do not create zero spans',()=>{
 const e=createRouteEngine();try{
  const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{}, {routeId:'split'});
  let r=e.getActiveRoute(),segmentId=r.segments[0].id;
  e.execute(createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId:id,segmentId,component:'SUPPORT',id:'s',stationMm:750}));
  e.splitSegment(id,segmentId,{x:500,y:100,z:0});r=e.getActiveRoute();
  assert.equal(e.getMetrics().totalLength,1000);assert.equal(r.nodes.at(-1).x,500);assert.equal(r.nodes.at(-1).y,0);
  assert.equal(e.getDerivedComponents().find(c=>c.id==='s').geometry.origin.x,750);
  e.breakSegment(id,r.segments[0].id,{x:-100,y:20,z:0});
  assert.equal(e.getActiveRoute().segments.length,2);
  assert.equal(e.getMetrics().totalLength,1000);
 }finally{e.dispose();}
});
test('IR-S2-C2 CF03 explicit host without dimensions stays unresolved and does not trim',()=>{
 const e=createRouteEngine();try{const r=riser(e);
  const rows=e.insertComponent({routeId:r.id,segmentId:r.segments[0].id,id:'missing',component:'VALVE',stationMm:1500});
  assert.equal(e.getMetrics().totalLength,3000);assert.equal(e.getInlineComponents().length,0);
  assert.ok(rows[0].metadata.warnings.length);
 }finally{e.dispose();}
});
test('IR-S2-C2 GF01 unhosted authored object stays inline with explicit warning',()=>{
 const e=createRouteEngine();try{const r=riser(e);const rows=e.insertComponent({routeId:r.id,id:'free',component:'VALVE',point:{x:1000,y:0,z:0},length:200});
  assert.equal(e.getMetrics().totalLength,3000);assert.equal(rows.at(-1).id,'free');assert.match(rows.at(-1).metadata.warnings.join(' '),/Unhosted/);
 }finally{e.dispose();}
});
test('IR-S2-C2 GF02 explicit reroute changes length, not a split',()=>{
 const e=createRouteEngine();try{
  const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{}, {routeId:'reroute'}),r=e.getActiveRoute();
  e.execute(createCommand(CommandTypes.ROUTE_REPLACE_SPAN,{routeId:id,segmentId:r.segments[0].id,points:[{x:500,y:100,z:0}]}));
  assert.ok(Math.abs(e.getMetrics().totalLength-2*Math.hypot(500,100))<1e-9);
 }finally{e.dispose();}
});
