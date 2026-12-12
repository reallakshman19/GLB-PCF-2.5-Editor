import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCatalogueLibrary,createDesignerCatalogueResolver} from '../data/catalogue/library.js';
import {createMasterDbStore} from '../data/masterdb-store.js';
import {applyResolverResult,buildInsertPayload} from '../hud/hud-component-insert.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {resolveViewportEndpoints,viewportEndpointCommand,viewportNetworkRotationCommand,viewportBranchMoveCommand} from '../editor/viewport-endpoint-intent.js';
const library=createCatalogueLibrary({read:async name=>JSON.parse(await readFile(new URL('../data/catalogue/snapshot/'+name,import.meta.url)))}),resolver=createDesignerCatalogueResolver(createMasterDbStore(),library);
const rows=(await Promise.all(['PIPE','VALVE','FLANGE','FITTING','REDUCER','SUPPORT'].map(f=>library.loadFamily(f)))).flat();
const family=['VALVE','FLANGE','TEE','REDUCER','SUPPORT'],source=type=>rows.find(r=>r.component===type&&r.source&&(type==='SUPPORT'||r.size&&r.length>0&&r.length<2000)&&(type!=='TEE'||r.branchCenterToEnd>0)&&(type!=='REDUCER'||r.subtype==='CONCENTRIC')&&(type!=='FLANGE'||r.subtype==='WN'));
const identity=r=>Object.fromEntries(['component','subtype','size','rating','schedule','endType','facing','angle','branchSize'].filter(k=>r[k]!=null&&r[k]!=='').map(k=>[k,r[k]]));
const p=(x,y,z)=>({x,y,z}),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b),dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
for(const axis of ['x','y','z'])test('3D Edit real linked route and source fitting family matrix '+axis,async()=>{
 const point=n=>({...p(0,0,0),[axis]:n});
 for(const type of family){
  const row=source(type);assert.ok(row,'Missing actual catalogue '+type);
  const e=createRouteEngine();
  try{
   const pipe=rows.find(p=>p.component==='PIPE'&&p.source&&p.odMm>0&&p.wallThicknessMm>0&&(type==='SUPPORT'&&!row.size||p.size===row.size)&&(!row.schedule||p.schedule===row.schedule));assert.ok(pipe,'Source pipe dimensions not resolved for '+row.id);
   const spec={size:pipe.size,schedule:pipe.schedule,odMm:pipe.odMm,wallThicknessMm:pipe.wallThicknessMm},id=e.createPolyline([point(0),point(6000)],spec),other=e.createPolyline([point(6000),point(9000)],spec),[r,s]=e.getRoutes();
   const cmd={type:'routeToPort',routeId:id,a:{routeId:id,nodeId:r.nodes.at(-1).id},b:{routeId:other,nodeId:s.nodes[0].id},offsetAngle:''};
   const linked=await e.executeNetwork(cmd);
   assert.equal(linked.connections.length,1,JSON.stringify(linked.warnings));const host=e.getRoutes().find(x=>x.id===id),before=e.getState().model;
   const hit=resolver.resolveComponent({...identity(row),recordId:row.id});assert.equal(hit.ok,true,row.id);
   const ctx=applyResolverResult({component:type,size:pipe.size,manualFields:{},routeId:id,segmentId:host.segments[0].id,stationMm:2500,point:point(2500),facing:type==='TEE'?(axis==='y'?'X+':'Y+'):row.facing},hit);
   const insertion=createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{...buildInsertPayload(ctx,{}),id:'r03-'+type});
   const preview=await e.previewFitting(insertion);assert.equal(e.getState().model,before);assert.equal(preview.recordId,row.id);
   await e.executePrepared([insertion]);const model=e.getState().model,actual=e.getRoutes().find(x=>x.id===id),c=e.getDerivedComponents().find(x=>x.id==='r03-'+type);
   assert.ok(c);assert.deepEqual(model.connections,before.connections);assert.deepEqual(e.getRoutes().find(x=>x.id===other),before.routes.find(x=>x.id===other));
   assert.deepEqual(preview.geometry,c.geometry);assert.equal(actual.engineering.find(x=>x.id===c.id).payload.catalogueRecordId,row.id);assert.equal(c.attributes['CATALOGUE-RECORD-ID'],row.id);
   if(type==='SUPPORT')near(c.geometry.origin[axis],2500);else{near(dist(c.geometry.ep1,c.geometry.ep2),row.length);assert.equal(preview.portCount,type==='TEE'?3:2);}
   if(type==='SUPPORT'){const target=e.getRoutes().find(x=>x.id===other);await e.executeAsync(createCommand(CommandTypes.EDIT_INLINE_COMPONENT,{operation:'moveHostedSupport',id:c.id,routeId:id,targetRouteId:other,segmentId:target.segments[0].id,stationMm:750,placement:'MOVE_TO_STATION'}));const moved=e.getDerivedComponents().find(x=>x.id===c.id);near(moved.geometry.origin[axis],6750);assert.equal(e.getRoutes().find(x=>x.id===other).engineering.find(x=>x.id===c.id).payload.catalogueRecordId,row.id);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,model);}assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
  }finally{e.dispose();}
 }
});

import {catalogueRouteCommands} from '../core/engineering/catalogue-route-plan.js';
for(const [name,points] of [['XY',[p(0,0,0),p(4000,0,0),p(4000,4000,0)]],['YZ',[p(0,0,0),p(0,4000,0),p(0,4000,4000)]],['XZ',[p(0,0,0),p(4000,0,0),p(4000,0,4000)]]])test('R08 source PIPE and ELBOW route '+name,async()=>{
 const match=(q,r)=>q.component==='PIPE'&&q.size===r.size&&q.schedule&&q.odMm===r.odMm&&q.wallThicknessMm>0&&!(r.wallThicknessMm>0&&Math.abs(q.wallThicknessMm-r.wallThicknessMm)>1e-6);
 const elbow=rows.find(r=>r.component==='ELBOW'&&r.angle===90&&r.centerToEnd>0&&r.odMm>0&&rows.some(q=>match(q,r)));assert.ok(elbow);const pipe=rows.find(q=>match(q,elbow));
 const e=createRouteEngine();try{const plan=catalogueRouteCommands(pipe,points,{90:elbow});await e.executePrepared(plan.commands);const route=e.getRoutes()[0],fitting=route.engineering[0];assert.equal(route.spec.custom['CATALOGUE-RECORD-ID'],pipe.id);assert.ok(fitting.ports);assert.equal(fitting.payload.catalogueRecordId,elbow.id);near(fitting.payload.centerToEnd,elbow.centerToEnd);const derived=e.getDerivedComponents(),pipes=derived.filter(c=>c.type==='PIPE'&&c.attributes.ROUTE_ID===route.id),body=derived.find(c=>c.id===fitting.id);assert.equal(pipes.length,2);for(const c of pipes){near(c.geometry.odMm,pipe.odMm);near(c.geometry.wallThicknessMm,pipe.wallThicknessMm);}assert.ok(body);assert.equal(body.attributes['CATALOGUE-RECORD-ID'],elbow.id);assert.ok(body.geometry.ep1&&body.geometry.ep2);console.log('R20_PIPE_ELBOW_SOURCE '+JSON.stringify({name,pipe:pipe.id,elbow:elbow.id,geometry:body.geometry}));assert.equal(await e.undoAsync(),true);assert.equal(e.getRoutes().length,0);}finally{e.dispose();}
});

import {reducerEndCandidates,selectReducerEndWall} from '../data/catalogue/pipe-end-authority.js';
import {catalogueOccurrencePayload} from '../core/engineering/catalogue-authoring.js';
test('R22 actual reducer end records expose exact selectable source walls with provenance',()=>{
 const pipes=rows.filter(r=>r.component==='PIPE'),reducers=rows.filter(r=>r.component==='REDUCER'),cases=[];
 for(const row of reducers){for(const side of ['inlet','outlet']){const key=side==='inlet'?'wallThicknessMm':'reducerSmallWallThicknessMm';if(row[key]>0)continue;const candidates=reducerEndCandidates(row,side,pipes,id=>library.hasConflict(id));if(!candidates.length)continue;const source=candidates[0],next=selectReducerEndWall(row,side,source,pipes,id=>library.hasConflict(id));assert.equal(next[key],source.wallThicknessMm);assert.equal(next.fieldSources[key].recordId,source.id);assert.equal(next.fieldSources[key].basis,'DESIGNER_SELECTED_MATCHING_PIPE_END_WALL');assert.equal(catalogueOccurrencePayload(next).catalogueRecordId,row.id);assert.ok(!(row[key]>0));assert.throws(()=>selectReducerEndWall(row,side,{id:'unavailable'},pipes));cases.push({id:row.id,side,source:source.id,wall:next[key]});}}
 assert.ok(cases.length>0,'Actual pinned catalogue contains no selectable end-wall candidates');console.log('R22_REDUCER_END_SOURCES '+JSON.stringify({count:cases.length,samples:cases.slice(0,5)}));
});
test('R22 real catalogue physical field trace inventory',()=>{const fields=['flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm','flangeBoltHoleMm','flangeBoreMm','branchWallThicknessMm','valveBodyOdMm','valveBodyLengthMm','valveEndOdMm','valveEndLengthMm','supportPlateLengthMm','supportPlateWidthMm','supportPlateThicknessMm'];const inventory={};for(const row of rows)for(const key of fields)if(row[key]!=null){const trace=row.fieldSources?.[key];assert.ok(trace?.source&&trace.recordId===row.id&&trace.sourceValue===row[key],row.id+' '+key);inventory[key]=(inventory[key]||0)+1;}console.log('R22_PHYSICAL_SOURCE_INVENTORY '+JSON.stringify(inventory));});

import {reducerBuffers} from '../geometry/annular-wall-kernel.js';
for(const axis of ['x','y','z'])test('R23 pinned reducer selected mating-end physical geometry '+axis,async()=>{
 const pipes=rows.filter(r=>r.component==='PIPE'),conflict=id=>library.hasConflict(id);
 let selected=null,host=null;
 for(const r of rows.filter(r=>r.component==='REDUCER'&&r.subtype==='CONCENTRIC'&&r.length>0)){
  const a=reducerEndCandidates(r,'inlet',pipes,conflict)[0],b=reducerEndCandidates(r,'outlet',pipes,conflict)[0];if(!a||!b)continue;
  const chosen=selectReducerEndWall(selectReducerEndWall(r,'inlet',a,pipes,conflict),'outlet',b,pipes,conflict);
  if(chosen.odMm>chosen.reducerSmallOdMm&&chosen.wallThicknessMm>0&&chosen.reducerSmallWallThicknessMm>0){selected=chosen;host=a;break;}
 }
 assert.ok(selected,'No complete compatible pinned reducer end pair found');const point=n=>({...p(0,0,0),[axis]:n}),e=createRouteEngine();
 try{const id=e.createPolyline([point(0),point(6000)],{size:host.size,schedule:host.schedule,odMm:host.odMm,wallThicknessMm:host.wallThicknessMm}),r=e.getRoutes()[0],before=e.getState().model,cmd=createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{...catalogueOccurrencePayload(selected),routeId:id,segmentId:r.segments[0].id,stationMm:2500,point:point(2500),id:'physical-reducer'});
 const preview=await e.previewFitting(cmd);assert.equal(e.getState().model,before);await e.executePrepared([cmd]);const c=e.getDerivedComponents().find(c=>c.id==='physical-reducer');assert.ok(c);assert.deepEqual(c.geometry,preview.geometry);near(c.geometry.odMm,selected.odMm);near(c.geometry.reducerSmallOdMm,selected.reducerSmallOdMm);near(c.geometry.wallThicknessMm,selected.wallThicknessMm);near(c.geometry.reducerSmallWallThicknessMm,selected.reducerSmallWallThicknessMm);near(dist(c.geometry.ep1,c.geometry.ep2),selected.length);
 const mesh=reducerBuffers(c,64);assert.ok(mesh&&mesh.positions.length&&mesh.indices.length);assert.ok(mesh.positions.every(Number.isFinite));assert.ok(mesh.indices.every(i=>i<mesh.positions.length/3));const source=JSON.parse(c.attributes['CATALOGUE-FIELD-SOURCES']);for(const k of ['wallThicknessMm','reducerSmallWallThicknessMm'])assert.deepEqual(source[k],selected.fieldSources[k]);assert.equal(c.attributes['CATALOGUE-RECORD-ID'],selected.id);
 const edited=e.getState().model;assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model,edited);
 console.log('R23_PHYSICAL_REDUCER '+JSON.stringify({axis,record:selected.id,large:selected.fieldSources.wallThicknessMm,small:selected.fieldSources.reducerSmallWallThicknessMm,basis:mesh.basis,vertices:mesh.positions.length/3,triangles:mesh.indices.length/3}));
 }finally{e.dispose();}
});

import {flangePlateBuffers} from '../geometry/annular-wall-kernel.js';
test('R24 recovered upstream WN source dimensions and explicit placement construct physical flange',()=>{
 const candidates=rows.filter(r=>r.component==='FLANGE'&&r.subtype==='WN'&&r.flangeBoreMm>0&&r.flangeHubBaseOdMm>0&&r.flangeHubEndOdMm>0&&r.flangeHubLengthMm>0&&r.flangeBoltHoleMm>0);
 assert.ok(candidates.length,'Pinned raw WN source column recovery must produce eligible rows');let passed=0;
 for(const axis of ['x','y','z']){const row=candidates[0],end={...p(0,0,0),[axis]:row.length},geometry={...row,ep1:p(0,0,0),ep2:end,flangeBoltClockDeg:0,flangeMatingFace:'EP1'},mesh=flangePlateBuffers({type:'FLANGE',geometry,attributes:{SUBTYPE:'WN'}},{flangeRadialSegments:32});assert.ok(mesh);assert.ok(mesh.positions.every(Number.isFinite));assert.ok(mesh.indices.length>0);near(row.flangeHubLengthMm,row.length-row.flangeThicknessMm);assert.equal(row.fieldSources.flangeHubLengthMm.basis,'DERIVED_SOURCE_AXIAL_SPAN');passed++;}
 console.log('R24_WN_SOURCE_RECOVERY '+JSON.stringify({records:candidates.length,orientations:passed,record:candidates[0].id,fields:candidates[0].fieldSources}));
});

for(const axis of ['x','y','z'])test('R25 recovered WN flange actual authoring, exact preview and history '+axis,async()=>{
 const row=rows.find(r=>r.component==='FLANGE'&&r.subtype==='WN'&&r.flangeBoreMm>0&&r.flangeHubBaseOdMm>0&&r.flangeHubEndOdMm>0&&r.flangeHubLengthMm>0&&r.flangeBoltHoleMm>0&&rows.some(p=>p.component==='PIPE'&&p.size===r.size&&p.odMm>0&&p.wallThicknessMm>0));assert.ok(row);const pipe=rows.find(p=>p.component==='PIPE'&&p.size===row.size&&p.odMm>0&&p.wallThicknessMm>0),point=n=>({...p(0,0,0),[axis]:n}),engine=createRouteEngine();
 try{const id=engine.createPolyline([point(0),point(6000)],{size:pipe.size,schedule:pipe.schedule,odMm:pipe.odMm,wallThicknessMm:pipe.wallThicknessMm}),route=engine.getRoutes()[0],before=engine.getState().model,chosen={...row,flangeBoltClockDeg:30,flangeMatingFace:'EP2'},cmd=createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{...catalogueOccurrencePayload(chosen),routeId:id,segmentId:route.segments[0].id,stationMm:2500,point:point(2500),id:'source-wn'});const preview=await engine.previewFitting(cmd);assert.equal(engine.getState().model,before);await engine.executePrepared([cmd]);const c=engine.getDerivedComponents().find(x=>x.id==='source-wn');assert.ok(c);assert.deepEqual(c.geometry,preview.geometry);for(const key of ['flangeBoreMm','flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm','flangeBoltHoleMm','flangeBoltClockDeg'])near(c.geometry[key],chosen[key]);assert.equal(c.geometry.flangeMatingFace,'EP2');const mesh=flangePlateBuffers(c,{flangeRadialSegments:32});assert.ok(mesh&&mesh.indices.length);assert.equal(c.attributes['CATALOGUE-RECORD-ID'],row.id);const provenance=JSON.parse(c.attributes['CATALOGUE-FIELD-SOURCES']);assert.deepEqual(provenance.flangeBoreMm,row.fieldSources.flangeBoreMm);const edited=engine.getState().model;assert.equal(await engine.undoAsync(),true);assert.deepEqual(engine.getState().model,before);assert.equal(await engine.redoAsync(),true);assert.deepEqual(engine.getState().model,edited);console.log('R25_WN_AUTHORING '+JSON.stringify({axis,record:row.id,triangles:mesh.indices.length/3,clock:c.geometry.flangeBoltClockDeg,face:c.geometry.flangeMatingFace}));}finally{engine.dispose();}
});

import {authorCatalogueBody} from '../core/engineering/catalogue-body-authoring.js';
import {plateDirections} from '../core/engineering/physical-frame-transform.js';
import {valveBodyProfile} from '../geometry/annular-wall-kernel.js';
import {catalogueReplacement} from '../data/catalogue/replacement.js';
test('R26 explicit valve profile preserves pinned source and replacement provenance',()=>{
 const row=rows.find(r=>r.component==='VALVE'&&r.length>0&&!r.valveProfile&&!r.valveBodyOdMm&&!r.valveBoreMm&&!r.valveEndOdMm&&!r.valveBodyLengthMm&&!r.valveEndLengthMm);assert.ok(row);
 const face=row.faceToFaceMm??row.length,values={valveProfile:'AXISYMMETRIC',valveBodyOdMm:100,valveBoreMm:40,valveEndOdMm:70,valveBodyLengthMm:face*.4,valveEndLengthMm:face*.1};
 const result=authorCatalogueBody(row,values);assert.deepEqual(result.warnings,[]);assert.equal(result.row.id,row.id);assert.deepEqual(result.row.catalogueOverrides,values);assert.equal(result.row.fieldSources.valveBodyOdMm,undefined);assert.equal(row.valveProfile??'', '');
 for(const axis of ['x','y','z'])assert.ok(valveBodyProfile({geometry:{...result.row,faceToFaceMm:face,ep1:p(0,0,0),ep2:{...p(0,0,0),[axis]:face}}}));
 const target={type:'VALVE',attributes:{ROUTE_ID:'r',ENGINEERING_ATTACHMENT_ID:'v'}};assert.deepEqual(catalogueReplacement(result.row,target).payload.fields.catalogueOverrides,values);
 const incomplete=authorCatalogueBody(row,{valveProfile:'AXISYMMETRIC',valveBodyOdMm:-1});assert.ok(incomplete.warnings.length>=2);assert.equal(incomplete.row.valveBodyOdMm,row.valveBodyOdMm);
});
test('R26 explicit support plate frame is optional and designer-authored',()=>{
 const row=rows.find(r=>r.component==='SUPPORT'&&!r.supportProfile&&!r.supportPlateLengthMm&&!r.supportPlateWidthMm&&!r.supportPlateThicknessMm&&!r.supportPlateNormal&&!r.supportPlateLengthDirection);assert.ok(row);
 const values={supportProfile:'RECTANGULAR_PLATE',supportPlateLengthMm:200,supportPlateWidthMm:100,supportPlateThicknessMm:12,supportPlateOffsetMm:0,supportPlateNormal:p(0,0,1),supportPlateLengthDirection:p(1,0,0)};
 const result=authorCatalogueBody(row,values);assert.deepEqual(result.warnings,[]);assert.deepEqual(result.row.catalogueOverrides,values);assert.deepEqual(plateDirections(result.row),{normal:p(0,0,1),direction:p(1,0,0)});assert.equal(result.row.id,row.id);
 assert.ok(authorCatalogueBody(row,{...values,supportPlateLengthDirection:p(0,0,1)}).warnings.length);
 assert.equal(authorCatalogueBody(row,{}).row.supportProfile,row.supportProfile);
});

import {reviseDesignerProfileField} from '../core/engineering/designer-profile-revision.js';
test('R26 authored profile revision retains source trace and rejects non-authored changes',()=>{
 const row=rows.find(r=>r.component==='VALVE'&&!r.valveBodyOdMm);assert.ok(row);
 const authored=authorCatalogueBody(row,{valveBodyOdMm:100}).row,payload=catalogueOccurrencePayload(authored),record={type:'VALVE',payload};const original=structuredClone(payload);
 reviseDesignerProfileField(record,'valveBodyOdMm',120);assert.equal(record.payload.catalogueOverrides.valveBodyOdMm,120);assert.equal(record.payload.catalogueRecordId,original.catalogueRecordId);assert.deepEqual(record.payload.catalogueFieldSources,original.catalogueFieldSources);
 assert.throws(()=>reviseDesignerProfileField(record,'valveBodyOdMm',-1));assert.throws(()=>reviseDesignerProfileField(record,'valveBoreMm',30));assert.equal(record.payload.catalogueOverrides.valveBodyOdMm,120);
});

test('R26 mating schedule selection cannot contradict known source OD or wall',()=>{
 const pipes=rows.filter(r=>r.component==='PIPE'),conflict=id=>library.hasConflict(id);let exercised=0;
 for(const row of rows.filter(r=>r.component==='REDUCER')){for(const side of ['inlet','outlet']){const end=reducerEndCandidates(row,side,pipes,conflict)[0];if(!end)continue;const k=side==='inlet'?'wallThicknessMm':'reducerSmallWallThicknessMm',od=side==='inlet'?'odMm':'reducerSmallOdMm',schedule=side==='inlet'?'schedule':'smallSchedule',copy={...row,[k]:end.wallThicknessMm,[od]:end.odMm,[schedule]:null,fieldSources:{...row.fieldSources}};delete copy.fieldSources[k];const next=selectReducerEndWall(copy,side,end,pipes,conflict);assert.equal(next[schedule],end.schedule);assert.equal(next[k],copy[k]);assert.equal(next[od],copy[od]);assert.equal(next.fieldSources[schedule].recordId,end.id);assert.equal(copy[schedule],null);assert.ok(!reducerEndCandidates({...copy,[k]:end.wallThicknessMm+.01},side,[end],conflict).length);assert.ok(!reducerEndCandidates({...copy,[od]:end.odMm+.01},side,[end],conflict).length);if(++exercised>=10)break;}if(exercised>=10)break;}assert.equal(exercised,10);
});

test('viewport rotation and branch translation derive explicit selected source pivot and displacement',()=>{const context={route:{id:'route'},segment:{id:'span'},nodes:[{id:'a',x:1,y:2,z:3},{id:'b',x:11,y:12,z:13}]};for(const axis of ['X','Y','Z'])for(const index of [0,1]){const a=context.nodes[index];assert.deepEqual(viewportNetworkRotationCommand(context,index,axis,-30),{type:'rotateNetwork',routeId:'route',pivot:{x:a.x,y:a.y,z:a.z},axis,angle:-30});assert.deepEqual(viewportBranchMoveCommand(context,index,{x:a.x+25,y:a.y-12,z:a.z+4}),{type:'moveBranch',routeId:'route',segmentId:'span',nodeId:a.id,dx:25,dy:-12,dz:4});}assert.throws(()=>viewportNetworkRotationCommand(context,0,'Q',0));assert.throws(()=>viewportNetworkRotationCommand(context,0,'Z',NaN));});

test('R27 previewed reroute commits identical node and segment IDs and retains source endpoint records',async()=>{
 const e=createRouteEngine();
 try{
  const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{size:'100',odMm:114.3,wallThicknessMm:6.02}),original=e.getRoutes().find(r=>r.id===id),before=e.getState().model;
  const points=[{x:250,y:125,z:30},{x:750,y:125,z:30}],cmd=createCommand(CommandTypes.ROUTE_REPLACE_SPAN,{routeId:id,segmentId:original.segments[0].id,points});
  const invalid=createCommand(CommandTypes.ROUTE_REPLACE_SPAN,{routeId:id,segmentId:original.segments[0].id,points:[{x:0,y:0,z:0}]});
  await assert.rejects(()=>e.previewSpanReplacement(invalid),/zero-length/);
  assert.equal(e.getState().model,before);
  const preview=await e.previewSpanReplacement(cmd),next=preview.routes[0];
  assert.equal(e.getState().model,before);
  assert.equal(next.segments.length,3);
  assert.equal(new Set(next.nodes.map(n=>n.id)).size,4);
  assert.deepEqual(next.nodes.find(n=>n.id===original.nodes[0].id),original.nodes[0]);
  assert.deepEqual(next.nodes.find(n=>n.id===original.nodes[1].id),original.nodes[1]);
  for(const point of points)assert.ok(next.nodes.some(n=>n.x===point.x&&n.y===point.y&&n.z===point.z));
  await e.executePrepared([cmd]);const actual=e.getRoutes().find(r=>r.id===id);
  assert.deepEqual(actual,next);assert.deepEqual(actual.spec,original.spec);
  await e.undoAsync();assert.deepEqual(e.getRoutes().find(r=>r.id===id),original);
  await e.redoAsync();assert.deepEqual(e.getRoutes().find(r=>r.id===id),actual);
 }finally{e.dispose();}
});

import {expandOrthogonalWaypoints} from '../editor/orthogonal-waypoints.js';
test('explicit orthogonal WCS orders preserve endpoints and entered waypoints in all six orders',()=>{
 const a={x:-100,y:20,z:30},b={x:900,y:-400,z:180},w={x:250,y:125,z:-40};
 for(const order of ['XYZ','XZY','YXZ','YZX','ZXY','ZYX']){
  const points=expandOrthogonalWaypoints(a,b,[w],order),chain=[a,...points,b];assert.ok(points.some(p=>JSON.stringify(p)===JSON.stringify(w)));assert.deepEqual(chain.at(-1),b);
  for(let i=1;i<chain.length;i++)assert.equal(['x','y','z'].filter(k=>chain[i][k]!==chain[i-1][k]).length,1);
  assert.equal(chain.slice(1).reduce((s,p,i)=>s+Math.hypot(p.x-chain[i].x,p.y-chain[i].y,p.z-chain[i].z),0),['x','y','z'].reduce((s,k)=>s+Math.abs(w[k]-a[k])+Math.abs(b[k]-w[k]),0));
 }
 assert.throws(()=>expandOrthogonalWaypoints(a,b,[w],'XXZ'));assert.throws(()=>expandOrthogonalWaypoints(a,b,[{...w,x:NaN}],'XYZ'));
});

import {catalogueRouteTakeouts} from '../core/engineering/catalogue-route-plan.js';
test('R27-F actual source elbow takeout prevents adjacent bends consuming the same straight pipe',()=>{
 const match=(q,r)=>q.component==='PIPE'&&q.size===r.size&&q.schedule&&q.odMm===r.odMm&&q.wallThicknessMm>0&&!(r.wallThicknessMm>0&&Math.abs(q.wallThicknessMm-r.wallThicknessMm)>1e-6);
 const elbow=rows.find(r=>r.component==='ELBOW'&&r.angle===90&&r.centerToEnd>0&&r.odMm>0&&rows.some(q=>match(q,r)));assert.ok(elbow);const pipe=rows.find(q=>match(q,elbow)),t=elbow.centerToEnd;
 for(const axis of ['x','y','z'])for(const middle of [t,2*t,3*t,4*t]){
  const axes=[axis,...['x','y','z'].filter(k=>k!==axis)],a=p(0,0,0),b={...a,[axes[0]]:4*t},c={...b,[axes[1]]:middle},d={...c,[axes[0]]:8*t},points=[a,b,c,d],original=structuredClone(points);
  const result=catalogueRouteTakeouts(pipe,points,{90:elbow}),plan=catalogueRouteCommands(pipe,points,{90:elbow});
  near(result.spans[1].required,2*t);near(result.spans[1].available,middle-2*t);assert.deepEqual(points,original);assert.equal(result.conflicts.size,middle<=2*t?2:0);
  for(const cmd of plan.commands.slice(1)){assert.equal(cmd.payload.bend.source?.id,middle<=2*t?undefined:elbow.id);if(middle<=2*t)assert.match(cmd.payload.bend.sourceWarning,/takeout/);}
 }
 assert.equal(catalogueRouteTakeouts(pipe,[p(0,0,0),p(4*t,0,0),p(4*t,4*t,0)],{}).chosen.size,0);
});

import {createProject,parseProject,serializeProject} from '../core/engineering/project-format.js';
test('R27-FB source physical reroute with exact tangencies, fixed endpoints and history',async()=>{
 const match=(q,r)=>q.component==='PIPE'&&q.size===r.size&&q.schedule&&q.odMm===r.odMm&&q.wallThicknessMm>0&&!(r.wallThicknessMm>0&&Math.abs(q.wallThicknessMm-r.wallThicknessMm)>1e-6);
 const row=rows.find(r=>r.component==='ELBOW'&&r.angle===90&&r.centerToEnd>r.odMm/2&&r.odMm>0&&rows.some(q=>match(q,r)));assert.ok(row);
 const pipe=rows.find(q=>match(q,row)),t=row.centerToEnd;
 for(const axis of ['x','y','z'])for(const sign of [-1,1]){
  const side=['x','y','z'].find(k=>k!==axis),a=p(0,0,0),b={...a,[axis]:12*t},c={...a,[axis]:4*t},d={...c,[side]:sign*4*t},g={...b,[side]:sign*4*t},e=createRouteEngine();
  try{
   const id=e.createPolyline([a,b],{size:pipe.size,schedule:pipe.schedule,odMm:pipe.odMm,wallThicknessMm:pipe.wallThicknessMm}),original=e.getRoutes()[0],before=e.getState().model;
   const cmd=createCommand(CommandTypes.ROUTE_REPLACE_SPAN,{routeId:id,segmentId:original.segments[0].id,points:[c,d,g],catalogueElbows:{90:row}});
   const preview=await e.previewSpanReplacement(cmd),next=preview.routes[0];assert.equal(e.getState().model,before);assert.equal(next.engineering.filter(x=>x.type==='ELBOW').length,3);
   for(const node of original.nodes)assert.deepEqual(next.nodes.find(n=>n.id===node.id),node);
   const index=new Map(next.nodes.map(n=>[n.id,n]));
   for(const fitting of next.engineering){assert.equal(fitting.payload.catalogueRecordId,row.id);near(dist(index.get(fitting.ports.runIn),index.get(fitting.ports.center)),t);near(dist(index.get(fitting.ports.runOut),index.get(fitting.ports.center)),t);}
   for(const span of next.segments)assert.ok(dist(index.get(span.from),index.get(span.to))>0);
   await e.executePrepared([cmd]);assert.deepEqual(e.getRoutes()[0],next);const edited=e.getState().model;
   const reopened=parseProject(serializeProject(createProject(e.getState()),{compact:true})).project;assert.deepEqual(reopened.model.routes,edited.routes);
   await e.undoAsync();assert.deepEqual(e.getRoutes()[0],original);await e.redoAsync();assert.deepEqual(e.getRoutes()[0],next);
  }finally{e.dispose();}
 }
});

import {screenRerouteClearance,compareRerouteOrders} from '../core/engineering/reroute-clearance.js';
test('R27-FC source pipe envelope clearance in three axes and four gap conditions',()=>{
 const row=rows.find(r=>r.component==='PIPE'&&r.odMm>0&&r.wallThicknessMm>0),D=row.odMm,spec={size:row.size,odMm:D,wallThicknessMm:row.wallThicknessMm};
 for(const axis of ['x','y','z'])for(const delta of [-D/2,0,D/4,D/2]){
  const side=['x','y','z'].find(k=>k!==axis),at=(n,m=0)=>({...p(0,0,0),[axis]:n,[side]:m}),a={id:'a',...at(0)},b={id:'b',...at(20*D)},s={id:'s',from:'a',to:'b',kind:'PIPE'},route={id:'r',nodes:[a,b],segments:[s],spec};
  const obstacle={id:'other',nodes:[{id:'x',...at(5*D,2*D+delta)},{id:'y',...at(15*D,2*D+delta)}],segments:[{id:'p',from:'x',to:'y',kind:'PIPE'}],spec},model={routes:[route,obstacle],components:[],connections:[]},context={route,segment:s,nodes:[a,b]},points=[at(3*D,D),at(17*D,D)],before=structuredClone(model);
  const result=screenRerouteClearance(model,context,points,D/4);
  if(delta<D/4-1e-6){assert.ok(result.hits.some(x=>x.routeId==='other'));near(result.hits.find(x=>x.routeId==='other').gapMm,delta);}else assert.equal(result.hits.length,0);
  assert.deepEqual(model,before);assert.equal(result.unknownPipe,false);
  const options=compareRerouteOrders(model,context,[at(5*D,D)],D/4);assert.equal(options.length,6);assert.ok(options.every(x=>x.points.length>0));
 }
});

import {analyzeDraftContacts} from '../core/engineering/draft-solid-contacts.js';
import {captureSolidContactSnapshot} from '../js/renderer/engineering-solid-snapshot.js';
import {buildMesh as physicalMesh} from '../domains/piping/geometry-builder.js';
test('R27-FD changed physical pipe solids are scoped against actual source dimensions',async()=>{
 const row=rows.find(r=>r.component==='PIPE'&&r.odMm>0&&r.wallThicknessMm>0&&r.wallThicknessMm<r.odMm/2),D=row.odMm;
 for(const axis of ['x','y','z'])for(const gap of [D/4,D/2,D,2*D]){
  const side=['x','y','z'].find(k=>k!==axis),at=(x,y)=>({...p(0,0,0),[axis]:x,[side]:y});
  const pipe=(id,y)=>({id,type:'PIPE',geometry:{ep1:at(0,y),ep2:at(10*D,y),odMm:D,wallThicknessMm:row.wallThicknessMm},attributes:{}});
  const components=[pipe('draft',0),pipe('near',D+gap),pipe('unrelated1',100*D),pipe('unrelated2',100*D+D/2)];
  const snapshot=await captureSolidContactSnapshot(components,{name:'piping',buildMesh:physicalMesh},null);
  const result=await analyzeDraftContacts(snapshot,['draft'],20*D/1000,{tolerance:1e-7,clearance:(gap+D/10)/1000,maxVolumePairs:0,maxEstimatePairs:0});
  assert.equal(result.changedSolids,1);assert.equal(result.rows.length,1);assert.equal(result.rows[0].otherId,'near');assert.equal(result.rows[0].entityId,'draft');assert.ok(Math.abs(result.rows[0].clearanceM*1000-gap)<D/10);assert.equal(result.partial,false);
 }
});

import {generateObstacleDetours} from '../core/engineering/obstacle-detour.js';
test('R28 source-backed obstacle doglegs preserve fixed endpoints, clearance and takeout across 30 cases',()=>{
 const elbow=rows.find(r=>r.component==='ELBOW'&&r.angle===90&&r.centerToEnd>0&&r.odMm>0&&rows.some(q=>q.component==='PIPE'&&q.size===r.size&&q.odMm===r.odMm&&q.wallThicknessMm>0&&(!(r.wallThicknessMm>0)||Math.abs(q.wallThicknessMm-r.wallThicknessMm)<1e-6)));
 assert.ok(elbow);const row=rows.find(q=>q.component==='PIPE'&&q.size===elbow.size&&q.odMm===elbow.odMm&&q.wallThicknessMm>0&&(!(elbow.wallThicknessMm>0)||Math.abs(q.wallThicknessMm-elbow.wallThicknessMm)<1e-6)),D=row.odMm,t=elbow.centerToEnd,L=20*(D+t),spec={size:row.size,odMm:D,wallThicknessMm:row.wallThicknessMm};
 for(const axis of ['x','y','z'])for(const sign of [-1,1])for(const clearance of [0,D/8,D/4,D/2,D]){
  const side=['x','y','z'].find(k=>k!==axis),at=(x,y=0)=>({...p(0,0,0),[axis]:sign*x,[side]:y}),a={id:'a',...at(0)},b={id:'b',...at(L)},s={id:'s',from:'a',to:'b',kind:'PIPE'},route={id:'r',nodes:[a,b],segments:[s],spec};
  const other={id:'obstacle',spec,nodes:[{id:'a',...at(.4*L)},{id:'b',...at(.6*L)}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}]},model={routes:[route,other],components:[],connections:[]},context={route,segment:s,nodes:[a,b]},before=structuredClone(model),request={clearanceMm:clearance,maxOffsetMm:10*(D+t),minStraightMm:D/2,elbows:{90:elbow}};
  const generated=generateObstacleDetours(model,context,request);assert.ok(generated.candidates.length>0,JSON.stringify(generated.warnings));const best=generated.candidates[0];assert.equal(best.knownPipeScreenClear,true,JSON.stringify(best));assert.equal(best.unresolvedCorners,0);assert.equal(best.points.length,4);assert.equal(best.hits.length,0);assert.equal(best.shortSpans.length,0);assert.deepEqual(model,before);
  const bounded=generateObstacleDetours(model,context,{...request,maxOffsetMm:D/100});assert.equal(bounded.candidates.length,0);
 }
});
