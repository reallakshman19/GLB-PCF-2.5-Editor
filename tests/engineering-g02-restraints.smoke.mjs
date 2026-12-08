import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {executeMacroAsync} from '../macro/macro-engine.js';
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
