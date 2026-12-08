import test from 'node:test';
import assert from 'node:assert/strict';
import {componentQuantities} from '../core/engineering/engineering-quantities.js';
import {EngineeringInventory as QuantityInventory} from '../core/engineering/inventory.js';
test('analytic pipe quantities use explicit OD, wall and densities; unknown and zero remain distinct',()=>{
 const c={type:'PIPE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:600,y:800,z:0},odMm:200,wallThicknessMm:10},attributes:{'MATERIAL-DENSITY-KG-M3':7850,'FLUID-DENSITY-KG-M3':1000,'INSULATION-THICKNESS':20,'INSULATION-DENSITY-KG-M3':100}};
 const q=componentQuantities(c),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
 near(q.metalVolumeM3,Math.PI*(.1**2-.09**2));near(q.capacityM3,Math.PI*.09**2);near(q.externalAreaM2,Math.PI*.2);near(q.insulationVolumeM3,Math.PI*(.12**2-.1**2));near(q.dryMassKg,q.metalVolumeM3*7850);near(q.operatingMassKg,q.dryMassKg+q.capacityM3*1000+q.insulationVolumeM3*100);
 const missing=componentQuantities({...c,geometry:{...c.geometry,wallThicknessMm:undefined}});assert.equal(missing.dryMassKg,null);assert.equal(missing.operatingMassKg,null);assert.equal(missing.externalAreaM2,q.externalAreaM2);
 const empty=componentQuantities({...c,attributes:{...c.attributes,'FLUID-DENSITY-KG-M3':0,'INSULATION-THICKNESS':0,'INSULATION-DENSITY-KG-M3':undefined}});assert.equal(empty.contentsMassKg,0);assert.equal(empty.insulationMassKg,0);
 assert.equal(componentQuantities({type:'VALVE',attributes:{WEIGHT:123}}).dryMassKg,null);assert.equal(componentQuantities({type:'VALVE',attributes:{'DRY-MASS-KG':123}}).dryMassKg,123);
});
test('inventory quantity coverage and incremental removal are equivalent to clean recomputation',()=>{
 const make=(id,length,wall)=>({id,spec:{size:'150',odMm:200,wallThicknessMm:wall,materialDensityKgM3:7850,fluidDensityKgM3:0,insulationThickness:0},nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:length,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}]});
 const a=make('a',1000,10),b=make('b',2000,undefined),c=make('a',3000,10),i=new QuantityInventory();
 i.updateRoute(a);i.updateRoute(b);let r=i.result();assert.equal(r.rows[0].count,2);assert.equal(r.rows[0].known.dryMassKg,1);assert.equal(r.rows[0].known.externalAreaM2,2);assert.equal(r.rows[0].known.contentsMassKg,1);
 i.updateRoute(c);i.removeRoute('b');const fresh=new QuantityInventory();fresh.updateRoute(c);r=i.result();const expected=fresh.result();assert.equal(r.rows[0].known.dryMassKg,1);assert.ok(Math.abs(r.rows[0].dryMassKg-expected.rows[0].dryMassKg)<1e-10);assert.equal(r.rows[0].count,1);i.removeRoute('a');assert.equal(i.result().quantities.dryMassKg.value,null);
});

import {engineeringAttributes} from '../core/engineering/engineering-properties.js';
import {newRouteSpec} from '../core/engineering/project-defaults.js';
import {effectiveSpecification,setRouteSpecificationProperty} from '../core/engineering/specification-registry.js';
test('material substitution cannot silently carry density of a different material',()=>{
 const base={material:'CS',materialDensityKgM3:7850,insulation:'A',insulationDensityKgM3:100};
 assert.equal(engineeringAttributes(base,{material:'SS'})['MATERIAL-DENSITY-KG-M3'],undefined);
 assert.equal(engineeringAttributes(base,{material:'SS',materialDensityKgM3:8000})['MATERIAL-DENSITY-KG-M3'],8000);
 assert.equal(newRouteSpec(base,{material:'SS'}).materialDensityKgM3,undefined);
 assert.equal(effectiveSpecification(base,{insulation:'B'}).insulationDensityKgM3,undefined);
 const r={spec:{...base}};setRouteSpecificationProperty(r,'material','SS');assert.equal(r.spec.materialDensityKgM3,undefined);
});

import {copyRouteNodes} from '../editor/route-copy-on-write.js';
import {routeRecordDelta} from '../core/engineering/route-record-delta.js';
import {Worker} from 'node:worker_threads';
import {EngineeringInventoryClient} from '../runtime/engineering/inventory-client.js';
test('real inventory worker transfers a local node delta and projects only affected components',async()=>{
 const r={id:'large',spec:{size:'100',odMm:100,wallThicknessMm:5,materialDensityKgM3:7850},nodes:Array.from({length:10001},(_,i)=>({id:'n'+i,x:i*100,y:0,z:0})),segments:Array.from({length:10000},(_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'}))};
 const workerFactory=()=>{const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL('../runtime/engineering/inventory-worker.js',import.meta.url).href}}),a={postMessage:m=>w.postMessage(m),terminate:()=>w.terminate()};w.on('message',data=>a.onmessage?.({data}));w.on('error',e=>a.onerror?.(e));return a;};
 const client=new EngineeringInventoryClient({workerFactory});
 try{
  const model={routes:[r],components:[],connections:[]},first=await client.report(model);assert.equal(first.source,'worker');assert.equal(first.componentCount,10000);
  const next=copyRouteNodes(r,['n5000'],n=>({...n,z:50})),second=await client.report({...model,routes:[next]});
  assert.equal(second.source,'worker');assert.deepEqual(second.transport,{fullRoutes:0,deltaRoutes:1});assert.equal(second.work.deltaRoutes,1);
  assert.ok(second.work.projectedComponents-first.work.projectedComponents<=10);
  const fresh=new QuantityInventory();fresh.updateRoute(next);const expected=fresh.result();
  assert.equal(second.componentCount,expected.componentCount);assert.ok(Math.abs(second.pipeLengthMm-expected.pipeLengthMm)<1e-6);assert.ok(Math.abs(second.quantities.dryMassKg.value-expected.quantities.dryMassKg.value)<1e-6);
  const encoded=routeRecordDelta(r,next);assert.equal(encoded.records.nodes.upserts.length,1);
 }finally{client.dispose();}
});

import {normalizePropertySchema,applicableProperties,propertySchemaWarning} from '../core/engineering/property-schema.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
test('project property schema is undoable and portable and does not rewrite existing out-of-schema values',async()=>{
 const e=createRouteEngine();try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{custom:{service:'OLD'}});
 const rows=[{key:'service',label:'Service',type:'enum',choices:['WATER','GAS'],appliesTo:'PIPE'},{key:'pDesign',type:'number',unit:'kPa',appliesTo:'ANY'}];
 await e.executeNetwork({type:'setPropertySchema',rows});const schema=e.getState().model.propertySchema;assert.deepEqual(schema,normalizePropertySchema(rows));
 assert.equal(applicableProperties(schema,'VALVE').length,1);assert.match(propertySchemaWarning(schema[0],'OLD'),/retained/);assert.equal(e.getActiveRoute().spec.custom.service,'OLD');
 assert.deepEqual(parseProject(serializeProject(createProject(e.getState()))).project.model.propertySchema,schema);
 assert.equal(await e.undoAsync(),true);assert.equal(e.getState().model.propertySchema,undefined);assert.equal(e.getActiveRoute().id,id);assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model.propertySchema,schema);
 }finally{e.dispose();}
});

test('dimensioned reducer and tangent elbow quantities match independent analytic volume; unsupported profiles stay unknown',()=>{
 const attrs={'MATERIAL-DENSITY-KG-M3':7850,'FLUID-DENSITY-KG-M3':0,'INSULATION-THICKNESS':0};
 const reducer={type:'ECCENTRIC-REDUCER',attributes:attrs,geometry:{ep1:{x:0,y:0,z:0},ep2:{x:200,y:0,z:50},reducerAxis:{x:1,y:0,z:0},odMm:200,wallThicknessMm:10,reducerSmallOdMm:100,reducerSmallWallThicknessMm:5}};
 const q=componentQuantities(reducer),expected=Math.PI*.2/3*((.1**2+.1*.05+.05**2)-(.09**2+.09*.045+.045**2));
 assert.ok(Math.abs(q.metalVolumeM3-expected)<1e-12);// Independent midpoint integration of the ruled eccentric frustum surface.
 const n=8192;let skin=0;for(let i=0;i<n;i++)skin+=Math.hypot(.2,-.05+.05*Math.cos(2*Math.PI*(i+.5)/n));
 assert.ok(Math.abs(q.externalAreaM2-skin*Math.PI*.15/n)<1e-10);assert.equal(q.operatingMassKg,q.dryMassKg);
 const missingAxis=componentQuantities({...reducer,geometry:{...reducer.geometry,reducerAxis:undefined}});assert.equal(missingAxis.metalVolumeM3,null);assert.equal(missingAxis.externalAreaM2,null);
 const elbow={type:'ELBOW',attributes:attrs,geometry:{ep1:{x:0,y:0,z:0},cp:{x:1000,y:0,z:0},ep2:{x:1000,y:1000,z:0},odMm:200,wallThicknessMm:10}};
 const e=componentQuantities(elbow);assert.ok(Math.abs(e.metalVolumeM3-Math.PI*(.1**2-.09**2)*Math.PI/2)<1e-12);
 assert.equal(componentQuantities({...elbow,geometry:{...elbow.geometry,ep2:{x:1000,y:700,z:0}}}).metalVolumeM3,null);
 assert.equal(engineeringAttributes({dryMassKg:100},{size:'150'})['DRY-MASS-KG'],undefined);
});

test('material registry is explicit, undoable and preserves component overrides and unknown densities',async()=>{
 const e=createRouteEngine();try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{material:'old',materialDensityKgM3:7850});
 const original=e.getActiveRoute(),rows=[{id:'new',densityKgM3:8000,source:'authored datasheet'},{id:'unknown',densityKgM3:null}];
 await e.executeNetwork({type:'setMaterialRegistry',rows});assert.equal(e.getActiveRoute(),original);
 await e.executeNetwork({type:'applyMaterial',routeId:id,materialId:'new'});assert.equal(e.getActiveRoute().spec.materialDensityKgM3,8000);
 await e.executeNetwork({type:'applyMaterial',routeId:id,materialId:'unknown'});assert.equal(e.getActiveRoute().spec.materialDensityKgM3,undefined);
 assert.equal(await e.undoAsync(),true);assert.equal(e.getActiveRoute().spec.materialDensityKgM3,8000);
 assert.equal(parseProject(serializeProject(createProject(e.getState()))).project.model.materials[0].source,'authored datasheet');
 }finally{e.dispose();}
});
test('support schedule reports actual station and follows local edit/removal, retaining unresolved support',()=>{
 const e=createRouteEngine();try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{size:'100',isonote:'ISO-01'}),r=e.getActiveRoute();
 e.execute({type:'INSERT_PIPE_ATTACHMENT',payload:{routeId:id,segmentId:r.segments[0].id,id:'S',component:'SUPPORT',stationMm:250,supportType:'REST+GUIDE',supportName:'SP-1'}});
 const before=e.getActiveRoute(),inv=new QuantityInventory();inv.updateRoute(before);
 let s=inv.result().supports[0];assert.equal(s.tag,'SP-1');assert.equal(s.xMm,250);assert.equal(s.isonote,'ISO-01');assert.equal(s.restraints.length,2);
 const next=copyRouteNodes(before,[r.nodes[1].id],n=>({...n,z:400}));inv.updateRoute(next);s=inv.result().supports[0];assert.equal(s.zMm,100);
 inv.updateRoute({...next,engineering:next.engineering.map(x=>({...x,anchor:null,lastPoint:{x:250,y:0,z:100},warning:'Host removed'}))});assert.match(inv.result().supports[0].warning,/Host removed/);
 inv.removeRoute(id);assert.equal(inv.result().supports.length,0);
 }finally{e.dispose();}
});

test('C09 flange and valve quantities integrate authored material once, retain actual mass separately and preserve unknowns',()=>{
 const attrs={'MATERIAL-DENSITY-KG-M3':7850,'FLUID-DENSITY-KG-M3':1000,'INSULATION-THICKNESS':0};
 const blind={type:'BLIND-FLANGE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:30},flangeOdMm:300,flangeThicknessMm:30,flangeBoltCircleMm:240,flangeBoltHoleMm:20,flangeBoltCount:8,flangeBoltClockDeg:0},attributes:attrs};
 const valve={type:'VALVE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},faceToFaceMm:300,valveProfile:'ELLIPTICAL_SECTIONED',valveSectionClockDeg:0,valveSections:'0,200,160,100,80;300,200,160,100,80',valveTrimSections:'50,60,40;250,60,40'},attributes:attrs};
 const b=componentQuantities(blind),v=componentQuantities(valve),trim=Math.PI*(.03**2-.02**2)*.2,expected=Math.PI*(.1*.08-.05*.04)*.3+trim,near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,String(a)+' vs '+b);
 near(b.metalVolumeM3,Math.PI*(.15**2-8*.01**2)*.03);assert.equal(b.capacityM3,0);near(v.metalVolumeM3,expected);near(v.capacityM3,Math.PI*.05*.04*.3-trim);near(v.modeledMetalMassKg,expected*7850);assert.equal(v.dryMassKg,null);assert.equal(v.operatingMassKg,null);
 const actual=componentQuantities({...valve,attributes:{...attrs,'DRY-MASS-KG':50}});assert.equal(actual.dryMassKg,50);near(actual.modeledMetalMassKg,v.modeledMetalMassKg);near(actual.operatingMassKg,50+1000*v.capacityM3);
 assert.equal(componentQuantities({...blind,geometry:{...blind.geometry,flangeBoltClockDeg:undefined}}).metalVolumeM3,null);
 assert.equal(componentQuantities({...valve,geometry:{...valve.geometry,valveTrimSections:'50,100,40;250,100,40'}}).metalVolumeM3,null);
});

import {supportScheduleRecord,supportCell} from '../core/engineering/support-schedule.js';
test('C08 support schedule preserves explicit load and zero gap, and flags invalid part geometry independently of restraint',()=>{
 const c={id:'S',type:'SUPPORT',geometry:{origin:{x:0,y:0,z:0},supportProfile:'BOX_ASSEMBLY',supportPlateAzimuthDeg:0,supportAssemblySections:'0,0,0,200,100,20;0,0,-50,40,40,100'},metadata:{attachment:{segmentId:'s',fraction:.5},restraints:[{kind:'REST',frame:'GLOBAL',direction:'Z',gap:0,load:-500,stiffness:1000}]}};
 const row=supportScheduleRecord(c);assert.equal(row.physicalParts,2);assert.match(supportCell(row,'restraints'),/load=-500/);assert.match(supportCell(row,'restraints'),/gap=0/);
 const invalid=supportScheduleRecord({...c,geometry:{...c.geometry,supportAssemblySections:'1,2,3,4,5,0'}});assert.equal(invalid.physicalParts,null);assert.match(invalid.warning,/unresolved/);assert.deepEqual(invalid.restraints,row.restraints);
});
