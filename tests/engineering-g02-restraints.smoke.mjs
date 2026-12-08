import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {executeMacro,executeMacroAsync} from '../macro/macro-engine.js';
import {supportScheduleRecord,supportCell} from '../core/engineering/support-schedule.js';
import {resolveRestraint,editSupportRestraints} from '../core/engineering/support-restraints.js';
const p=(x,y=0,z=0)=>({x,y,z}),engine=()=>createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
const schedule=(e,id)=>supportScheduleRecord(e.getDerivedComponents().find(c=>c.id===id));
test('G02E global restraint stays global and pipe lateral rotates with sloping host through actual worker',async()=>{
 const e=engine();try{
  const id=e.createPolyline([p(0),p(1000,1000,0)]),s=e.getActiveRoute().segments[0].id,ctx={getRouteEngine:()=>e};
  await executeMacroAsync('PIPE_SUPPORT ROUTE='+id+' SEGMENT='+s+' ID=S KIND=REST+GUIDE STATION=500',ctx);
  assert.match(schedule(e,'S').warning,/lateral reference missing/i);
  await e.executePrepared([createCommand(CommandTypes.SET_SUPPORT_RESTRAINT,{routeId:id,id:'S',index:1,fields:{reference:p(0,0,1),gap:3,stiffness:1000,load:-5,unilateral:false}})]);
  const before=e.getState().model,row=schedule(e,'S');
  assert.deepEqual(row.restraints[0].resolvedAxis,p(0,0,1));assert.deepEqual(row.restraints[1].resolvedAxis,p(0,0,1));
  assert.equal(row.restraints[1].load,-5);assert.equal(row.restraints[1].gap,3);
  await e.executeNetwork({type:'rotateNetwork',routeId:id,pivot:p(0),axis:'X',angle:90});
  const rotated=schedule(e,'S');
  assert.deepEqual(rotated.restraints[0].resolvedAxis,p(0,0,1));close(rotated.restraints[1].resolvedAxis.y,-1);close(rotated.restraints[1].resolvedAxis.z,0);
  assert.match(supportCell(rotated,'restraints'),/XYZ=0,-1,0/);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
 }finally{e.dispose();}
});
test('G02E arbitrary global vector and lateral2 resolve, parallel and missing hosts remain unresolved',()=>{
 const a=resolveRestraint({frame:'GLOBAL',direction:'CUSTOM',vector:p(3,4,0)},null);
 close(a.resolvedAxis.x,0.6);close(a.resolvedAxis.y,0.8);
 const b=resolveRestraint({frame:'PIPE',direction:'LATERAL_2',reference:p(0,0,1)},p(1,0,0));close(b.resolvedAxis.x,0);close(b.resolvedAxis.y,-1);close(b.resolvedAxis.z,0);
 const c=resolveRestraint({frame:'PIPE',direction:'LATERAL',reference:p(2,0,0)},p(1,0,0));assert.equal(c.resolvedAxis,null);assert.match(c.directionWarning,/parallel/);
 assert.equal(resolveRestraint({frame:'PIPE',direction:'AXIAL'},null).resolvedAxis,null);
});
test('G02E exact row edits preserve unrelated authored restraints and explicit zeros without inferring forces',()=>{
 const rows=[{kind:'REST',frame:'GLOBAL',direction:'Z',extension:'keep'}];
 const added=editSupportRestraints(rows,{action:'add',fields:{kind:'guide',frame:'PIPE',direction:'AXIAL',gap:0,load:-10,unilateral:false}});
 assert.equal(added[0],rows[0]);assert.equal(added[1].gap,0);assert.equal(added[1].stiffness,undefined);
 const edited=editSupportRestraints(added,{index:0,fields:{gap:null,load:0}});assert.equal(edited[0].extension,'keep');assert.equal(rows[0].load,undefined);
 assert.deepEqual(editSupportRestraints(edited,{action:'remove',index:1}),[edited[0]]);
 assert.throws(()=>editSupportRestraints(rows,{index:0,fields:{stiffness:-1}}),/Invalid restraint stiffness/);
});

test('G02F actual inline support restraint edit preserves node binding, add/remove and history',async()=>{
 const e=engine();try{
  const id=e.createPolyline([p(0),p(1000)]),ctx={getRouteEngine:()=>e};
  await executeMacroAsync('SUPPORT_ATTACH 1000,0,0 ROUTE='+id+' NAME=S KIND=REST',ctx);
  const old=e.getState().model,oldSupport=e.getInlineComponents()[0];
  assert.equal(oldSupport.metadata.restraints.length,1);
  await executeMacroAsync('SUPPORT_RESTRAINT ROUTE='+id+' ID=S INLINE=TRUE ACTION=ADD KIND=GUIDE FRAME=GLOBAL DIRECTION=CUSTOM VECTOR=0,3,4 GAP=0 UNILATERAL=FALSE',ctx);
  let c=e.getInlineComponents()[0];assert.deepEqual(c.metadata.portRefs,oldSupport.metadata.portRefs);assert.equal(c.metadata.restraints.length,2);
  close(schedule(e,'S').restraints[1].resolvedAxis.y,0.6);assert.equal(schedule(e,'S').restraints[1].gap,0);
  await executeMacroAsync('SUPPORT_RESTRAINT ROUTE='+id+' ID=S INLINE=TRUE ACTION=REMOVE INDEX=1',ctx);
  assert.equal(e.getInlineComponents()[0].metadata.restraints.length,1);
  assert.equal(await e.undoAsync(),true);assert.equal(e.getInlineComponents()[0].metadata.restraints.length,2);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,old);
 }finally{e.dispose();}
});
test('G02F macro replacement, pipe sizing and branch move use actual authoritative commands with sync parity',async()=>{
 const e=engine();try{
  const id=e.createPolyline([p(0),p(3000)],{size:'150',odMm:168.3,wallThicknessMm:7}),ctx={getRouteEngine:()=>e},seg=e.getActiveRoute().segments[0].id;
  await executeMacroAsync('PIPE_ATTACHMENT VALVE ROUTE='+id+' SEGMENT='+seg+' ID=V STATION=1500 LENGTH=200',ctx);
  const original=e.getActiveRoute(),ports=original.engineering[0].ports;
  await executeMacroAsync('REPLACE_FITTING ROUTE='+id+' ID=V TYPE=FLANGE LENGTH=200 FLANGE_OD_MM=250',ctx);
  assert.equal(e.getActiveRoute().engineering[0].type,'FLANGE');assert.deepEqual(e.getActiveRoute().engineering[0].ports,ports);
  assert.equal(e.getActiveRoute().engineering[0].payload.flangeOdMm,250);
  const s=e.getActiveRoute().segments[0];await executeMacroAsync('MOVE_BRANCH ROUTE='+id+' SEGMENT='+s.id+' NODE='+s.to+' DELTA=0,0,100',ctx);
  assert.equal(e.getActiveRoute().nodes.find(n=>n.id===s.from).z,0);assert.equal(e.getActiveRoute().nodes.find(n=>n.id===s.to).z,100);
  const r=e.createPolyline([p(10000),p(11000),p(12000)],{size:'80',odMm:88.9,wallThicknessMm:5});
  const ss=e.getActiveRoute().segments[0].id;
  await e.executePrepared([createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:r,segmentId:ss,key:'odMm',value:101})]);
  const result=executeMacro('PROPAGATE_PIPE_SPEC ROUTE='+r+' SEGMENT='+ss,ctx);
  assert.equal(result.routeId,r);assert.equal(e.getActiveRoute().segments[1].properties.odMm,101);
  assert.equal(await e.undoAsync(),true);assert.equal(e.getActiveRoute().segments[1].properties?.odMm,undefined);
 }finally{e.dispose();}
});
test('G02F station support macro uses the same row contract as Inspector',async()=>{
 const e=engine();try{
  const id=e.createPolyline([p(0),p(1000)]),ctx={getRouteEngine:()=>e},seg=e.getActiveRoute().segments[0].id;
  await executeMacroAsync('PIPE_SUPPORT ROUTE='+id+' SEGMENT='+seg+' ID=S STATION=500 KIND=GUIDE',ctx);
  await executeMacroAsync('SUPPORT_RESTRAINT ROUTE='+id+' ID=S INDEX=0 REFERENCE=0,0,1 GAP=0 LOAD=-10',ctx);
  assert.deepEqual(schedule(e,'S').restraints[0].resolvedAxis,p(0,0,1));
  assert.equal(schedule(e,'S').restraints[0].gap,0);
  await executeMacroAsync('SUPPORT_RESTRAINT ROUTE='+id+' ID=S INDEX=0 GAP=NULL',ctx);
  assert.equal(schedule(e,'S').restraints[0].gap,null);
 }finally{e.dispose();}
});
