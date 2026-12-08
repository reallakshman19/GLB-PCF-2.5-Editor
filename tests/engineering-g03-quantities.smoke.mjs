import test from 'node:test';
import assert from 'node:assert/strict';
import {supportAssembly} from '../geometry/support-assembly-kernel.js';
import {componentQuantities} from '../core/engineering/engineering-quantities.js';
import {supportScheduleRecord} from '../core/engineering/support-schedule.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
const pt=(x,y=0,z=0)=>({x,y,z});
const close=(a,b,t=1e-10)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<t,a+' != '+b);
const support=sections=>({id:'S',type:'SUPPORT',geometry:{origin:pt(0),supportProfile:'BOX_ASSEMBLY',supportPlateAzimuthDeg:0,supportAssemblySections:sections},attributes:{MATERIAL:'CS','MATERIAL-DENSITY-KG-M3':7850}});
test('G03C heterogeneous support mass uses exact disjoint volumes and retains old six-column parts',()=>{
 const c=support('0,0,0,100,100,100;100,0,0,100,100,100,AL,2700'),a=supportAssembly(c,{mesh:true}),q=componentQuantities(c);
 close(a.metalVolumeM3,.002);close(q.modeledMetalMassKg,10.55);close(q.dryMassKg,10.55);close(a.externalAreaM2,.1);
 assert.equal(a.closed,true);assert.equal(a.materialBreakdown.length,2);assert.deepEqual(a.materialWarnings,[]);
 const row=supportScheduleRecord(c);assert.equal(row.materialBreakdown[1].material,'AL');close(row.materialBreakdown[1].massKg,2.7);
});
test('G03C conflicting material overlap is unresolved, equal material overlap counts once independent of row order',()=>{
 const c=support('0,0,0,100,100,100,CS,7850;50,0,0,100,100,100,AL,2700'),a=supportAssembly(c),q=componentQuantities(c);
 close(a.metalVolumeM3,.0015);close(a.conflictVolumeM3,.0005);close(a.knownMetalMassKg,5.275);assert.equal(q.dryMassKg,null);
 assert.match(supportScheduleRecord(c).warning,/conflicting material/);
 const reversed=support(c.geometry.supportAssemblySections.split(';').reverse().join(';'));close(supportAssembly(reversed).knownMetalMassKg,a.knownMetalMassKg);assert.equal(componentQuantities(reversed).dryMassKg,null);
 const equal=support('0,0,0,100,100,100,CS,7850;50,0,0,100,100,100,CS,7850');close(componentQuantities(equal).dryMassKg,11.775);
 const missing=support('0,0,0,100,100,100,AL,');assert.equal(componentQuantities(missing).dryMassKg,null);close(supportAssembly(missing).unknownDensityVolumeM3,.001);
 assert.equal(componentQuantities({...missing,attributes:{...missing.attributes,'DRY-MASS-KG':12}}).dryMassKg,12);
});
test('G03C actual support editing roundtrips authored material parts and exact worker history',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});try{
  const id=e.createPolyline([pt(0),pt(1000)]),seg=e.getActiveRoute().segments[0].id;
  await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId:id,segmentId:seg,id:'S',component:'SUPPORT',stationMm:500,supportType:'REST',supportProfile:'BOX_ASSEMBLY',supportPlateAzimuthDeg:0,supportAssemblySections:'0,0,0,100,100,100,CS,7850'})]);
  const before=e.getState().model,parts='0,0,0,100,100,100,CS,7850;100,0,0,100,100,100,AL,2700';
  await e.executePrepared([createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:id,id:'S',key:'supportAssemblySections',value:parts})]);
  close(componentQuantities(e.getDerivedComponents().find(c=>c.id==='S')).dryMassKg,10.55);
  const model=parseProject(serializeProject(createProject(e.getState()))).project.model;
  assert.equal(model.routes[0].engineering[0].properties.supportAssemblySections,parts);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
  assert.equal(await e.redoAsync(),true);close(componentQuantities(e.getDerivedComponents().find(c=>c.id==='S')).dryMassKg,10.55);
 }finally{e.dispose();}
});
