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

import {EngineeringInventory} from '../core/engineering/inventory.js';
import {engineeringAttributes} from '../core/engineering/engineering-properties.js';
import {effectiveSpecification} from '../core/engineering/specification-registry.js';
test('G03AB explicit contents fraction and changed fluid identity preserve independent mass bases',()=>{
 const c={type:'PIPE',geometry:{ep1:pt(0),ep2:pt(1000),odMm:200,wallThicknessMm:10},attributes:{'MATERIAL-DENSITY-KG-M3':7850,'FLUID-DENSITY-KG-M3':1000,'FLUID-FILL-FRACTION':.25,'INSULATION-THICKNESS':20,'INSULATION-DENSITY-KG-M3':100}};
 const q=componentQuantities(c),capacity=Math.PI*.09**2;
 close(q.contentsMassKg,capacity*250);close(q.operatingMassKg,q.dryMassKg+capacity*250+q.insulationMassKg);
 assert.equal(componentQuantities({...c,attributes:{...c.attributes,'FLUID-FILL-FRACTION':1.1}}).contentsMassKg,null);
 assert.equal(componentQuantities({...c,attributes:{...c.attributes,'FLUID-FILL-FRACTION':null}}).contentsMassKg,null);
 assert.equal(componentQuantities({...c,attributes:{'FLUID-FILL-FRACTION':0}}).contentsMassKg,0);
 const base={fluid:'WATER',fluidDensityKgM3:1000};assert.equal(engineeringAttributes(base,{fluid:'GAS'})['FLUID-DENSITY-KG-M3'],undefined);assert.equal(effectiveSpecification(base,{fluid:'GAS'}).fluidDensityKgM3,undefined);
 const s=support('0,0,0,100,100,100');const sq=componentQuantities({...s,attributes:{...s.attributes,'INSULATION-THICKNESS':0}});assert.equal(sq.capacityM3,0);assert.equal(sq.contentsMassKg,0);close(sq.operatingMassKg,7.85);
});
test('G03AB physical inventory separates wall and density variants without double counting nominal totals',()=>{
 const make=(id,wall,density)=>({id,spec:{size:'150',schedule:'40',odMm:168.3,wallThicknessMm:wall,material:'CS',materialDensityKgM3:density,fluid:'WATER',fluidDensityKgM3:1000,fluidFillFraction:.5,insulationThickness:0},nodes:[{id:'a',...pt(0)},{id:'b',...pt(1000)}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}]});
 const a=make('a',7,7850),b=make('b',10,8000),inv=new EngineeringInventory();inv.updateRoute(a);inv.updateRoute(b);let result=inv.result();
 assert.equal(result.rows.length,1);assert.equal(result.rows[0].count,2);assert.equal(result.physicalRows.length,2);assert.deepEqual(new Set(result.physicalRows.map(r=>r.actualWallMm)),new Set([7,10]));
 close(result.quantities.dryMassKg.value,result.physicalRows.reduce((sum,r)=>sum+r.dryMassKg,0));
 inv.updateRoute(make('b',7,7850));result=inv.result();assert.equal(result.physicalRows.length,1);assert.equal(result.physicalRows[0].count,2);inv.removeRoute('a');assert.equal(inv.result().componentCount,1);
});
test('G03A circular valve and flange lateral area follows authored physical sections, not nominal size',()=>{
 const flange={type:'FLANGE',geometry:{ep1:pt(0),ep2:pt(30),flangeOdMm:300,flangeThicknessMm:30,flangeBoreMm:100},attributes:{}};
 close(componentQuantities(flange).externalAreaM2,Math.PI*.3*.03);
 const valve={type:'VALVE',geometry:{ep1:pt(0),ep2:pt(200),faceToFaceMm:200,valveProfile:'SECTIONED',valveSections:'0,100,80;100,200,80;200,200,80'},attributes:{}};
 close(componentQuantities(valve).externalAreaM2,Math.PI*(.05+.1)*Math.hypot(.1,.05)+Math.PI*.2*.1);
});
