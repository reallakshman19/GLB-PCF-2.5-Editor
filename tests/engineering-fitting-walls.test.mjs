import test from 'node:test';
import assert from 'node:assert/strict';

import * as FittingThree from 'three';
import {buildReducerDraft,buildBendDraft,buildTeeDraft,buildFlangeDraft,buildValveDraft,configureFittingResolution} from '../js/vendor/buildDraftingScene.js';
import {toThree as fittingPoint} from '../geometry/pipe-geometry.js';
function wallVolume(geo){
 const pos=geo.attributes.position,idx=geo.index.array,edges=new Map();let signed=0;
 for(let k=0;k<idx.length;k+=3){
  const ids=[idx[k],idx[k+1],idx[k+2]],p=ids.map(i=>new FittingThree.Vector3().fromBufferAttribute(pos,i));
  signed+=p[0].dot(p[1].clone().cross(p[2]))/6;
  for(let j=0;j<3;j++){const a=ids[j],b=ids[(j+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(':');const edge=edges.get(key)||{count:0,orientation:0};edge.count++;edge.orientation+=a<b?1:-1;edges.set(key,edge);}
 }
 assert.ok([...edges.values()].every(v=>v.count===2&&v.orientation===0),'closed oriented shell');
 return signed;
}
test('physical reducer wall follows explicit ends and rejects a filled bore, reversed dimensions and missing wall',()=>{
 const g={ep1:{x:0,y:0,z:0},ep2:{x:1000,y:0,z:0},odMm:200,wallThicknessMm:10,reducerSmallOdMm:100,reducerSmallWallThicknessMm:5};
 const c={id:'reducer',type:'REDUCER',geometry:g},mesh=buildReducerDraft(c,'NavisDark');
 assert.equal(mesh.geometry.userData.physicalWall,true);
 const length=fittingPoint(g.ep1).distanceTo(fittingPoint(g.ep2)),scale=length/1000;
 const expected=Math.PI*length/3*((100**2+100*50+50**2)-(90**2+90*45+45**2))*scale**2;
 assert.ok(Math.abs(wallVolume(mesh.geometry)-expected)/expected<.02);
 const a=fittingPoint(g.ep1),b=fittingPoint(g.ep2),direction=b.clone().sub(a).normalize();
 mesh.updateMatrixWorld(true);assert.equal(new FittingThree.Raycaster(a.clone().addScaledVector(direction,-length),direction).intersectObject(mesh).length,0);
 const wrong=buildReducerDraft({...c,geometry:{...g,reducerSmallOdMm:250}},'NavisDark');assert.notEqual(wrong.geometry.userData.physicalWall,true);
 const unknown=buildReducerDraft({...c,geometry:{...g,reducerSmallWallThicknessMm:undefined}},'NavisDark');assert.notEqual(unknown.geometry.userData.physicalWall,true);
});
test('circular elbow physical wall encloses analytic material volume, not filled envelope',()=>{
 const g={ep1:{x:0,y:0,z:0},cp:{x:1000,y:0,z:0},ep2:{x:1000,y:0,z:1000},odMm:200,wallThicknessMm:10},c={id:'elbow',type:'ELBOW',geometry:g};
 const mesh=buildBendDraft(c,'NavisDark'),scale=fittingPoint(g.ep1).distanceTo(fittingPoint(g.cp))/1000;
 assert.equal(mesh.geometry.userData.physicalWall,true);
 const expected=Math.PI*(100**2-90**2)*Math.PI/2*1000*scale**3;
 assert.ok(Math.abs(wallVolume(mesh.geometry)-expected)/expected<.06);
 const bad=buildBendDraft({...c,geometry:{...g,ep2:{x:1000,y:0,z:600}}},'NavisDark');assert.notEqual(bad.geometry.userData.physicalWall,true);
});

test('configured geometry detail changes real tessellation without changing port dimensions',()=>{
 const c={id:'reducer',type:'REDUCER',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:1000,y:0,z:0},odMm:200,wallThicknessMm:10,reducerSmallOdMm:100,reducerSmallWallThicknessMm:5}};
 try{
  configureFittingResolution({reducerRadialSegments:12});const a=buildReducerDraft(c,'NavisDark').geometry;
  configureFittingResolution({reducerRadialSegments:48});const b=buildReducerDraft(c,'NavisDark').geometry;
  assert.equal(a.attributes.position.count,48);assert.equal(b.attributes.position.count,192);
  a.computeBoundingBox();b.computeBoundingBox();assert.deepEqual(a.boundingBox.min.toArray(),b.boundingBox.min.toArray());assert.deepEqual(a.boundingBox.max.toArray(),b.boundingBox.max.toArray());
  const broken=b.clone();broken.setIndex(Array.from(b.index.array).slice(3));assert.throws(()=>wallVolume(broken),/closed oriented shell/);
  // Positive control for the bore-intersection test: a truly filled cylinder
  // must be hit by the very same through-axis ray used on the reducer.
  const solid=new FittingThree.Mesh(new FittingThree.CylinderGeometry(.1,.1,1,48),new FittingThree.MeshBasicMaterial());solid.updateMatrixWorld(true);
  assert.ok(new FittingThree.Raycaster(new FittingThree.Vector3(0,-2,0),new FittingThree.Vector3(0,1,0)).intersectObject(solid).length>0);
 }finally{configureFittingResolution({});}
});

function teeAnalytic(R,r,length,height){
 // Independent midpoint quadrature of the exact overlap of two cylinders.
 let overlap=0;const step=2*r/20000;
 for(let i=0;i<20000;i++){const z=-r+(i+.5)*step;overlap+=2*Math.sqrt(r*r-z*z)*Math.sqrt(R*R-z*z)*step;}
 return Math.PI*R*R*length+Math.PI*r*r*height-overlap;
}
test('equal and reducing tee walls join three open ports and match cylinder-union material volume',()=>{
 for(const [branchOD,branchWall] of [[200,10],[100,5]]){
  const g={ep1:{x:-400,y:0,z:0},ep2:{x:400,y:0,z:0},bp:{x:0,y:300,z:0},odMm:200,wallThicknessMm:10,branchOdMm:branchOD,branchWallThicknessMm:branchWall};
  const c={id:'tee',type:'TEE',geometry:g};const mesh=buildTeeDraft(c,'NavisDark');
  assert.equal(mesh.geometry?.userData.physicalWall,true);
  const expected=(teeAnalytic(100,branchOD/2,800,300)-teeAnalytic(90,branchOD/2-branchWall,800,300))*1e-9;
  const volume=wallVolume(mesh.geometry);assert.ok(Math.abs(volume-expected)/expected<.06,`tee material volume ${volume} vs ${expected}`);
  mesh.updateMatrixWorld(true);const a=fittingPoint(g.ep1),b=fittingPoint(g.ep2),axis=b.clone().sub(a).normalize();
  assert.equal(new FittingThree.Raycaster(a.clone().addScaledVector(axis,-1),axis).intersectObject(mesh).length,0);
  // A ray entering the branch must reach the opposite run bore wall, not
  // a buried cap or a retained run wall at the junction.
  const top=fittingPoint(g.bp),direction=top.clone().negate().normalize(),hits=new FittingThree.Raycaster(top.clone().addScaledVector(direction,-.1),direction).intersectObject(mesh);
  assert.ok(hits.length>0);assert.ok(hits[0].point.dot(direction)>.08);
  const unsupported=buildTeeDraft({...c,geometry:{...g,branchWallThicknessMm:undefined}},'NavisDark');assert.notEqual(unsupported.geometry?.userData.physicalWall,true);
 }
});
test('dimensioned flange plate has open bore and exact face separation; missing bore is not a physical plate',()=>{
 const g={ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:30},origin:{x:0,y:0,z:15},flangeOdMm:250,flangeBoreMm:120,flangeThicknessMm:30};
 const c={id:'plate',type:'FLANGE',geometry:g},mesh=buildFlangeDraft(c,'NavisDark');assert.equal(mesh.geometry.userData.physicalWall,true);
 const expected=Math.PI*(125**2-60**2)*30*1e-9;
 assert.ok(Math.abs(wallVolume(mesh.geometry)-expected)/expected<.02);
 mesh.updateMatrixWorld(true);assert.equal(new FittingThree.Raycaster(new FittingThree.Vector3(0,-1,0),new FittingThree.Vector3(0,1,0)).intersectObject(mesh).length,0);
 for(const geometry of [{...g,flangeBoreMm:undefined},{...g,flangeThicknessMm:60}]){
  assert.notEqual(buildFlangeDraft({...c,geometry},'NavisDark').geometry?.userData.physicalWall,true);
 }
 assert.notEqual(buildFlangeDraft({...c,type:'BLIND-FLANGE'},'NavisDark').geometry?.userData.physicalWall,true);
});

test('integral hub flange is one closed shell with independent through bolt holes',()=>{
 const g={ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:80},flangeOdMm:300,flangeBoreMm:100,flangeThicknessMm:30,flangeHubBaseOdMm:160,flangeHubEndOdMm:120,flangeHubLengthMm:50,flangeBoltCircleMm:240,flangeBoltHoleMm:20,flangeBoltCount:8,flangeBoltClockDeg:0};
 const c={id:'hub',type:'FLANGE',geometry:g},mesh=buildFlangeDraft(c,'NavisDark');assert.match(mesh.geometry?.userData.geometryBasis||'',/integral tapered hub/);
 const expected=Math.PI*((150**2-50**2-8*10**2)*30+50*((80**2+80*60+60**2)/3-50**2))*1e-9;
 assert.ok(Math.abs(wallVolume(mesh.geometry)-expected)/expected<.025);
 mesh.updateMatrixWorld(true);const direction=new FittingThree.Vector3(0,1,0);
 for(const x of [0,.12])assert.equal(new FittingThree.Raycaster(new FittingThree.Vector3(x,-1,0),direction).intersectObject(mesh).length,0);
 assert.ok(new FittingThree.Raycaster(new FittingThree.Vector3(.10,-1,0),direction).intersectObject(mesh).length>0);
 assert.notEqual(buildFlangeDraft({...c,geometry:{...g,flangeBoltCircleMm:150}},'NavisDark').geometry?.userData.physicalWall,true);
});
test('explicit axisymmetric valve body profile has open bore and true face length, not invented trim',()=>{
 const g={ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},valveProfile:'AXISYMMETRIC',faceToFaceMm:300,valveBodyOdMm:200,valveEndOdMm:120,valveBoreMm:100,valveBodyLengthMm:100,valveEndLengthMm:40};
 const c={id:'valve',type:'VALVE',geometry:g},mesh=buildValveDraft(c,'NavisDark');assert.match(mesh.geometry?.userData.geometryBasis||'',/internal trim/);
 const expected=Math.PI*(100*100**2+80*60**2+120*(100**2+100*60+60**2)/3-300*50**2)*1e-9;
 assert.ok(Math.abs(wallVolume(mesh.geometry)-expected)/expected<.025);
 mesh.updateMatrixWorld(true);assert.equal(new FittingThree.Raycaster(new FittingThree.Vector3(0,0,-1),new FittingThree.Vector3(0,0,1)).intersectObject(mesh).length,0);
 assert.notEqual(buildValveDraft({...c,geometry:{...g,valveProfile:undefined}},'NavisDark').geometry?.userData.physicalWall,true);
 assert.notEqual(buildValveDraft({...c,geometry:{...g,faceToFaceMm:400}},'NavisDark').geometry?.userData.physicalWall,true);
});

test('eccentric reducer requires real perpendicular center offset and explicit parallel face axis',()=>{
 const g={ep1:{x:0,y:0,z:0},ep2:{x:200,y:0,z:50},odMm:200,wallThicknessMm:10,reducerSmallOdMm:100,reducerSmallWallThicknessMm:5,reducerAxis:{x:1,y:0,z:0}};
 const c={id:'eccentric',type:'ECCENTRIC-REDUCER',geometry:g},mesh=buildReducerDraft(c,'NavisDark');assert.equal(mesh.geometry?.userData.physicalWall,true);
 const expected=Math.PI*200/3*((100**2+100*50+50**2)-(90**2+90*45+45**2))*1e-9;
 assert.ok(Math.abs(wallVolume(mesh.geometry)-expected)/expected<.02);
 assert.notEqual(buildReducerDraft({...c,geometry:{...g,ep2:{x:200,y:0,z:0}}},'NavisDark').geometry?.userData.physicalWall,true);
});

import {buildSupportPlate} from '../geometry/support-plate-mesh.js';
import {componentQuantities} from '../core/engineering/engineering-quantities.js';
test('physical support plate requires all dimensions and explicit placement, and agrees with analytic quantities',()=>{
 const c={id:'plate-support',type:'SUPPORT',geometry:{origin:{x:100,y:200,z:300},supportProfile:'RECTANGULAR_PLATE',supportPlateLengthMm:300,supportPlateWidthMm:200,supportPlateThicknessMm:20,supportPlateOffsetMm:-150,supportPlateAzimuthDeg:90},attributes:{'MATERIAL-DENSITY-KG-M3':7850}};
 const mesh=buildSupportPlate(c,'NavisDark');assert.equal(mesh.geometry.userData.physicalSolid,true);assert.deepEqual(mesh.position.toArray(),fittingPoint({x:100,y:200,z:150}).toArray());
 mesh.updateMatrixWorld(true);const box=new FittingThree.Box3().setFromObject(mesh),size=box.getSize(new FittingThree.Vector3());assert.ok(Math.abs(size.x-.3)<1e-7&&Math.abs(size.y-.02)<1e-7&&Math.abs(size.z-.2)<1e-7);
 const q=componentQuantities(c);assert.equal(q.metalVolumeM3,.0012);assert.equal(q.dryMassKg,9.42);assert.equal(buildSupportPlate({...c,geometry:{...c.geometry,supportPlateAzimuthDeg:undefined}},'NavisDark'),null);
 assert.equal(componentQuantities({...c,geometry:{...c.geometry,supportPlateOffsetMm:undefined}}).metalVolumeM3,null);
});

import {EngineeringPipeBatches} from '../js/renderer/engineering-pipe-batches.js';
test('explicit pipe insulation is a separate annular instanced display layer; no synthetic jacket for missing thickness',()=>{
 const group=new FittingThree.Group(),batch=new EngineeringPipeBatches(group,{showInsulation:true});
 const c={id:'insulated',type:'PIPE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:1000,y:0,z:0},odMm:200,wallThicknessMm:10},attributes:{SOURCE:'route-engine','INSULATION-THICKNESS':25}};
 try{assert.equal(batch.add(c),true);assert.equal(batch.insulation.size,1);const e=batch.insulation.entries.get(c.id);assert.equal(e.comp.geometry.odMm,250);assert.equal(e.comp.geometry.wallThicknessMm,25);
 const hit=batch.hit({object:e.page.mesh,instanceId:e.slot});assert.equal(hit.comp,c);batch.select([c.id]);assert.ok(batch.insulation.selected.has(c.id));
 const exported=batch.exportGroup();assert.equal(exported.group.children.length,1);exported.dispose();
 batch.update({...c,attributes:{SOURCE:'route-engine'}});assert.equal(batch.insulation.size,0);assert.equal(batch.size,1);batch.remove(c.id);assert.equal(batch.size,0);
 }finally{batch.clear();}
});

test('last pipe of each wall profile releases cached buffers while detached export owns its geometry',()=>{
 const group=new FittingThree.Group(),batch=new EngineeringPipeBatches(group,{showInsulation:true});
 const c={id:'p',type:'PIPE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:1000,y:0,z:0},odMm:200,wallThicknessMm:10},attributes:{SOURCE:'route-engine','INSULATION-THICKNESS':25}};
 try{batch.add(c);const source=batch.entries.get(c.id).page.shape.near;let disposed=0;source.addEventListener('dispose',()=>disposed++);
 const exported=batch.exportGroup(),exportedGeometry=exported.group.children[0].geometry;assert.notEqual(exportedGeometry,source);
 batch.remove(c.id);assert.equal(disposed,1);assert.equal(batch.shapes.size,0);assert.equal(batch.insulation.shapes.size,0);assert.ok(exportedGeometry.attributes.position.count>0);
 exported.dispose();batch.clear();batch.add(c);assert.equal(batch.insulationRoot.parent,group);assert.equal(batch.insulation.size,1);
 }finally{batch.clear();}
});

import {buildSolidGeometryPacket} from '../runtime/engineering/solid-geometry-packet.js';
test('B03 worker and production renderer share indexed elbow, tee and flange wall geometry',()=>{
 const fixtures=[
  [{id:'bend',type:'ELBOW',geometry:{ep1:{x:0,y:0,z:0},cp:{x:1000,y:0,z:0},ep2:{x:1000,y:0,z:1000},odMm:200,wallThicknessMm:10}},buildBendDraft],
  [{id:'tee',type:'TEE',geometry:{ep1:{x:-400,y:0,z:0},ep2:{x:400,y:0,z:0},bp:{x:0,y:300,z:0},odMm:200,wallThicknessMm:10,branchOdMm:100,branchWallThicknessMm:5}},buildTeeDraft],
  [{id:'plate',type:'FLANGE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:30},flangeOdMm:250,flangeBoreMm:120,flangeThicknessMm:30}},buildFlangeDraft]
 ];
 configureFittingResolution({});
 for(const [c,build] of fixtures){
  const mesh=build(c,'NavisDark'),record=buildSolidGeometryPacket([c],{}, {render:true}).records[0],g=record.geometries[0];
  assert.equal(record.fallback,undefined);assert.deepEqual(g.positions,mesh.geometry.attributes.position.array);assert.deepEqual(Array.from(g.indices),Array.from(mesh.geometry.index.array));assert.ok(wallVolume(mesh.geometry)>0);assert.ok(record.geometryBasis);mesh.geometry.dispose();mesh.material.dispose();
 }
 const unknown={...fixtures[0][0],geometry:{...fixtures[0][0].geometry,wallThicknessMm:undefined}};
 assert.equal(buildSolidGeometryPacket([unknown],{}, {render:true}).records[0].fallback,true);
});

import {buildInsulationExport,insulationSolid} from '../js/renderer/engineering-insulation-solid.js';
import {captureSolidContactSnapshot} from '../js/renderer/engineering-solid-snapshot.js';
import {analyzeMeshContacts} from '../core/engineering/mesh-surface-contact.js';
test('B05 authored pipe and bend insulation export independent of display and exclude own-host contact',async()=>{
 const p={id:'pipe',type:'PIPE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:1000,y:0,z:0},odMm:200,wallThicknessMm:10},attributes:{SOURCE:'route-engine','INSULATION-THICKNESS':25,'INSULATION-DENSITY-KG-M3':120}};
 const b={id:'bend',type:'ELBOW',geometry:{ep1:{x:2000,y:0,z:0},cp:{x:3000,y:0,z:0},ep2:{x:3000,y:0,z:1000},odMm:200,wallThicknessMm:10},attributes:{'INSULATION-THICKNESS':25}};
 const missing={...p,id:'unknown',geometry:{...p.geometry,odMm:null}};
 const out=buildInsulationExport([p,b,missing],{showPipeInsulation:0});
 try{
 assert.equal(out.group.children.length,2);assert.equal(out.group.children[0].userData.insulationOwnerId,'pipe');assert.equal(out.warnings.length,1);
 assert.ok(Math.abs(wallVolume(out.group.children[1].geometry)-componentQuantities(b).insulationVolumeM3)/componentQuantities(b).insulationVolumeM3<.06);
 const solid=insulationSolid(p,{}),scale=new FittingThree.Vector3().setFromMatrixScale(solid.matrix);
 assert.ok(Math.abs(scale.x-.125)<1e-9);solid.geometry.dispose();
 const snapshot=await captureSolidContactSnapshot([p],{name:'piping'},null,{policy:{analyzePhysicalInsulation:1}});
 assert.equal(snapshot.entities.length,2);assert.equal(snapshot.entities[1].ownerId,'pipe');
 const report=await analyzeMeshContacts(snapshot);assert.equal(report.rows.length,0);assert.equal(report.pairs,0);
 assert.equal((await captureSolidContactSnapshot([p],{name:'piping'},null,{policy:{analyzePhysicalInsulation:0}})).entities.length,1);
 }finally{out.dispose();}
});

 test('B06 schematic geometry remains visible in contact findings without invented material volume',async()=>{
 const a={id:'unknown',type:'VALVE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:200,y:0,z:0},bore:100}};
 const b={...a,id:'other'};
 const domain={name:'piping',buildMesh:()=>new FittingThree.Mesh(new FittingThree.BoxGeometry(.2,.2,.2),new FittingThree.MeshBasicMaterial())};
 const snapshot=await captureSolidContactSnapshot([a,b],domain,null);
 assert.equal(snapshot.entities.length,2);assert.equal(snapshot.entities[0].volumeEligible,false);
 const result=await analyzeMeshContacts(snapshot);assert.equal(result.rows.length,1);assert.equal(result.rows[0].code,'SCHEMATIC_ENVELOPE_CONTACT');assert.equal(result.rows[0].intersectionVolumeM3,null);assert.equal(result.rows[0].intersectionEstimate,undefined);assert.match(result.rows[0].volumeReason,/unresolved/);
 });

test('C03 detailed hub flange shares worker tessellation and retains bolt holes; inconsistent partial profile is not a plain plate',()=>{
 const c={id:'hub-worker',type:'FLANGE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:80},flangeOdMm:300,flangeBoreMm:100,flangeThicknessMm:30,flangeHubBaseOdMm:160,flangeHubEndOdMm:120,flangeHubLengthMm:50,flangeBoltCircleMm:240,flangeBoltHoleMm:20,flangeBoltCount:8,flangeBoltClockDeg:0}};
 const record=buildSolidGeometryPacket([c],{}, {render:true}).records[0],mesh=buildFlangeDraft(c,'NavisDark');
 assert.match(record.geometryBasis,/bolt holes/);assert.deepEqual(record.geometries[0].positions,mesh.geometry.attributes.position.array);assert.deepEqual(Array.from(record.geometries[0].indices),Array.from(mesh.geometry.index.array));assert.ok(wallVolume(mesh.geometry)>0);
 const bad={...c,geometry:{...c.geometry,ep2:{x:0,y:0,z:30},flangeBoltClockDeg:undefined}};
 assert.equal(buildSolidGeometryPacket([bad],{}, {render:true}).records[0].fallback,true);assert.notEqual(buildFlangeDraft(bad,'NavisDark').geometry?.userData.physicalWall,true);
});

test('C05 reducer and tee jackets share physical export and quantity basis; unsupported geometry stays unresolved',()=>{
 const attrs={'INSULATION-THICKNESS':25,'INSULATION-DENSITY-KG-M3':120};
 const r={id:'r',type:'REDUCER',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},odMm:200,reducerSmallOdMm:100},attributes:attrs};
 const e={...r,id:'ecc',type:'ECCENTRIC-REDUCER',geometry:{...r.geometry,ep2:{x:300,y:0,z:50},reducerAxis:{x:1,y:0,z:0}}};
 const t={id:'tee',type:'TEE',geometry:{ep1:{x:-400,y:0,z:0},ep2:{x:400,y:0,z:0},bp:{x:0,y:300,z:0},odMm:200,branchOdMm:100},attributes:attrs};
 const bad={...t,id:'bad',geometry:{...t.geometry,bp:{x:0,y:110,z:0}}};
 const out=buildInsulationExport([r,e,t,bad],{showPipeInsulation:0,reducerRadialSegments:96,teeRadialSegments:96});
 try{assert.equal(out.group.children.length,3);assert.equal(out.warnings.length,1);
 for(let i=0;i<3;i++){const q=componentQuantities([r,e,t][i]),v=wallVolume(out.group.children[i].geometry);assert.ok(q.insulationVolumeM3>0);assert.ok(Math.abs(v-q.insulationVolumeM3)/q.insulationVolumeM3<.03,String(v)+' vs '+q.insulationVolumeM3);assert.equal(q.insulationMassKg,q.insulationVolumeM3*120);}
 assert.equal(componentQuantities(bad).insulationVolumeM3,null);assert.equal(componentQuantities({...r,attributes:{'INSULATION-THICKNESS':0}}).insulationVolumeM3,0);
 }finally{out.dispose();}
});

import {setEngineeringProperty as editPhysicalProperty} from '../core/engineering/engineering-properties.js';
import {physicalGeometryFields as editedPhysicalFields} from '../core/engineering/physical-dimensions.js';
test('C03-R explicit valve axial section table shares physical body geometry with worker; no inferred missing dimensions',()=>{
 const c={id:'sectioned-valve',type:'VALVE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},faceToFaceMm:300,valveProfile:'SECTIONED',valveSections:'0,120,100;50,120,90;100,200,80;200,200,80;250,120,90;300,120,100'},attributes:{SUBTYPE:'GATE'}};
 const record=buildSolidGeometryPacket([c],{}, {render:true}).records[0],mesh=buildValveDraft(c,'NavisDark');
 assert.match(record.geometryBasis,/axial section table/);assert.deepEqual(record.geometries[0].positions,mesh.geometry.attributes.position.array);assert.ok(wallVolume(mesh.geometry)>0);
 for(const valveSections of ['0,120,100;200,200,80','0,100,120;300,200,80','0,120,100;0,200,80;300,200,80']){
  const bad={...c,geometry:{...c.geometry,valveSections}};assert.equal(buildSolidGeometryPacket([bad],{}, {render:true}).records[0].fallback,true);
 }
 const properties={valveBodyOdMm:180,custom:{valveBodyOdMm:170}};editPhysicalProperty(properties,'valveBodyOdMm',220);assert.equal(editedPhysicalFields(properties).valveBodyOdMm,220);assert.equal(properties.custom.valveBodyOdMm,undefined);
 editPhysicalProperty(properties,'valveProfile','SECTIONED');editPhysicalProperty(properties,'valveSections',c.geometry.valveSections);assert.equal(editedPhysicalFields(properties).valveSections,c.geometry.valveSections);
});

import {FittingOverview,FITTING_DETAIL_LAYER} from '../js/renderer/engineering-fitting-overview.js';
test('C07 fitting overview coalesces display only; exact geometry stays pickable and detail restores',()=>{
 const scene=new FittingThree.Scene(),view=new FittingOverview(scene),camera=new FittingThree.OrthographicCamera(-100,100,100,-100,.01,1000);
 camera.position.set(0,0,10);camera.lookAt(0,0,0);camera.updateProjectionMatrix();
 const mesh=new FittingThree.Mesh(new FittingThree.BoxGeometry(.2,.2,.2),new FittingThree.MeshBasicMaterial({color:0x123456}));scene.add(mesh);view.add({id:'fit',type:'VALVE'},mesh,null);
 view.update(camera,600,{threshold:2});assert.equal(view.visibleCount,1);assert.equal(mesh.layers.isEnabled(FITTING_DETAIL_LAYER),true);assert.equal(mesh.visible,true);assert.equal(view.points.geometry.attributes.position.count,1);
 const ray=new FittingThree.Raycaster(new FittingThree.Vector3(0,0,10),new FittingThree.Vector3(0,0,-1));ray.layers.enable(FITTING_DETAIL_LAYER);assert.ok(ray.intersectObject(mesh).length>0);assert.equal(ray.intersectObject(view.points).length,0);
 view.update(camera,600,{threshold:2,isProtected:id=>id==='fit'});assert.equal(view.visibleCount,0);assert.equal(mesh.layers.mask,1);assert.equal(view.points,null);
 view.update(camera,600,{threshold:2});camera.zoom=100;camera.updateProjectionMatrix();view.update(camera,600,{threshold:2});assert.equal(view.visibleCount,0);assert.equal(mesh.layers.mask,1);
 view.clear();mesh.geometry.dispose();mesh.material.dispose();
});

import {translatedFittingShape} from '../geometry/translated-fitting-shape.js';
import {FittingShapeCache,releaseFittingMeshGeometry} from '../js/renderer/fitting-shape-ownership.js';
test('PERF-01 translated physical fittings share exact local geometry and independent lifetime',()=>{
 const c={id:'a',type:'TEE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:800,y:0,z:0},bp:{x:400,y:300,z:0},odMm:200,wallThicknessMm:10,branchOdMm:100,branchWallThicknessMm:5}};
 const translated={...c,id:'b',geometry:{...c.geometry,...Object.fromEntries(['ep1','ep2','bp'].map(k=>[k,{x:c.geometry[k].x+500000,y:c.geometry[k].y+1200,z:c.geometry[k].z+3000}]))}};
 const a=translatedFittingShape(c,{}),b=translatedFittingShape(translated,{});assert.equal(a.key,b.key);assert.deepEqual(b.origin,{x:1.2,y:3,z:500});
 assert.notEqual(a.key,translatedFittingShape({...translated,geometry:{...translated.geometry,branchWallThicknessMm:6}},{}).key);
 assert.notEqual(a.key,translatedFittingShape(c,{teeRadialSegments:96}).key);
 const cache=new FittingShapeCache(),packet=buildSolidGeometryPacket([a.component],{}, {render:true}).records[0],geometry=cache.create(packet);assert.ok(geometry);let disposals=0;geometry.addEventListener('dispose',()=>disposals++);
 cache.put(a.key,geometry,1);const m1=cache.mesh(geometry,new FittingThree.MeshBasicMaterial(),a.origin),m2=cache.mesh(cache.get(b.key),new FittingThree.MeshBasicMaterial(),b.origin);
 assert.equal(m1.geometry,m2.geometry);assert.deepEqual(m2.position.toArray(),[1.2,3,500]);assert.ok(wallVolume(geometry)>0);
 cache.clear();assert.equal(disposals,0);assert.equal(releaseFittingMeshGeometry(m1),true);assert.equal(disposals,0);assert.equal(releaseFittingMeshGeometry(m2),true);assert.equal(disposals,1);m1.material.dispose();m2.material.dispose();
});

test('IR-F02 overview publication retains buffers and stable physical occurrence ownership through sparse changes',()=>{
 const scene=new FittingThree.Scene(),view=new FittingOverview(scene),camera=new FittingThree.OrthographicCamera(-100,100,100,-100,.01,1000);
 camera.position.set(0,0,10);camera.lookAt(0,0,0);camera.updateProjectionMatrix();
 const geometry=new FittingThree.BoxGeometry(.2,.2,.2),material=new FittingThree.MeshBasicMaterial({color:0x123456});
 const meshes=[0,1,2].map(x=>{const mesh=new FittingThree.Mesh(geometry,material);mesh.position.x=x;scene.add(mesh);view.add({id:'fit-'+x,type:'VALVE'},mesh,null);return mesh;});
 try{
  view.update(camera,600,{threshold:2});const points=view.points,buffer=points.geometry;
  assert.equal(view.visibleCount,3);assert.equal(buffer.drawRange.count,3);assert.equal(view.stats.bufferAllocations,1);
  const writes=view.stats.pointWrites;view.update(camera,600,{threshold:2});assert.equal(view.stats.pointWrites,writes);
  view.update(camera,600,{threshold:2,isProtected:id=>id==='fit-1'});assert.equal(view.points,points);assert.equal(view.points.geometry,buffer);assert.equal(buffer.drawRange.count,2);assert.equal(meshes[1].layers.mask,1);
  assert.deepEqual(Array.from(buffer.attributes.position.array.slice(0,6)),[0,0,0,2,0,0]);
  view.remove('fit-0');view.update(camera,600,{threshold:2,isProtected:id=>id==='fit-1'});
  assert.equal(view.points,points);assert.equal(buffer.drawRange.count,1);assert.deepEqual(Array.from(buffer.attributes.position.array.slice(0,3)),[2,0,0]);assert.equal(meshes[0].layers.mask,1);
  assert.equal(meshes[2].geometry,geometry);assert.equal(meshes[2].layers.isEnabled(FITTING_DETAIL_LAYER),true);
  view.update(camera,600,{threshold:2});assert.equal(view.points,points);assert.equal(buffer.drawRange.count,2);
 }finally{view.clear();geometry.dispose();material.dispose();}
 assert.equal(view.points,null);assert.ok(meshes.every(m=>m.layers.mask===1));
});


test('IR-F04 explicit flat flange bolts use physical closed plate without fabricated hub',()=>{
 const g={ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:30},flangeOdMm:300,flangeBoreMm:100,flangeThicknessMm:30,flangeBoltCircleMm:240,flangeBoltHoleMm:20,flangeBoltCount:8,flangeBoltClockDeg:0};
 const c={id:'flat-bolted',type:'FLANGE',geometry:g},mesh=buildFlangeDraft(c,'NavisDark');
 assert.match(mesh.geometry?.userData.geometryBasis||'',/flat annular flange plate with through bolt holes/);
 const expected=Math.PI*(150**2-50**2-8*10**2)*30*1e-9;
 assert.ok(Math.abs(wallVolume(mesh.geometry)-expected)/expected<.025);
 mesh.updateMatrixWorld(true);const direction=new FittingThree.Vector3(0,1,0);
 for(const x of [0,.12,-.12])assert.equal(new FittingThree.Raycaster(new FittingThree.Vector3(x,-1,0),direction).intersectObject(mesh).length,0);
 assert.ok(new FittingThree.Raycaster(new FittingThree.Vector3(.10,-1,0),direction).intersectObject(mesh).length>0);
 const packet=buildSolidGeometryPacket([c],{}, {render:true}).records[0];
 assert.deepEqual(Array.from(packet.geometries[0].positions),Array.from(mesh.geometry.attributes.position.array));
 assert.deepEqual(Array.from(packet.geometries[0].indices),Array.from(mesh.geometry.index.array));
 for(const bad of [{flangeBoltClockDeg:''},{flangeBoltCircleMm:110},{flangeBoltHoleMm:100},{flangeHubBaseOdMm:160},{ep2:{x:0,y:0,z:40}}]){
  const malformed={...c,geometry:{...g,...bad}};assert.equal(buildSolidGeometryPacket([malformed],{}, {render:true}).records[0].fallback,true);
  assert.notEqual(buildFlangeDraft(malformed,'NavisDark').geometry?.userData.physicalWall,true);
 }
});

import {FittingMaterialPool,releaseFittingMeshMaterial,writableFittingMaterial} from '../js/renderer/fitting-shape-ownership.js';
import {SceneSelectionHighlighter} from '../js/renderer/scene-selection-highlighter.js';
import {applyHeatmap,clearHeatmap} from '../js/ui/heatmap.js';
test('IR shared fitting base material detaches independently for selection and heatmap; final lease disposes once',()=>{
 const pool=new FittingMaterialPool(),geometry=new FittingThree.BoxGeometry(1,1,1),scene=new FittingThree.Scene(),hex=0x789abc;
 const meshes=['a','b','c'].map(id=>{const mesh=new FittingThree.Mesh(geometry,pool.material(hex));mesh.userData.compId=id;pool.retain(mesh,hex);scene.add(mesh);return mesh;});
 const [a,b,c]=meshes,shared=c.material;let disposed=0;shared.addEventListener('dispose',()=>disposed++);
 try{
  assert.equal(a.material,b.material);assert.equal(b.material,c.material);assert.equal(pool.stats().materialAllocations,1);
  const h=new SceneSelectionHighlighter();h.highlight(a);assert.notEqual(a.material,shared);assert.equal(b.material.emissive.getHex(),0);h.clear();assert.equal(a.material.emissive.getHex(),0);
  applyHeatmap(scene,'OD',[{id:'b',geometry:{odMm:100}},{id:'a',geometry:{odMm:200}}]);
  assert.notEqual(a.material.color.getHex(),b.material.color.getHex());assert.equal(c.material,shared);assert.equal(c.material.color.getHex(),hex);
  clearHeatmap(scene);assert.equal(a.material.color.getHex(),hex);assert.equal(b.material.color.getHex(),hex);
  assert.equal(disposed,0);assert.equal(pool.stats().materialDetachments,2);
  assert.equal(releaseFittingMeshMaterial(c),true);assert.equal(disposed,1);assert.equal(pool.stats().sharedMaterials,0);
  assert.equal(releaseFittingMeshMaterial(a),false);assert.equal(releaseFittingMeshMaterial(b),false);
 }finally{for(const mesh of meshes)if(mesh.material!==shared)mesh.material.dispose();geometry.dispose();}
});

test('IR exact fitting instance buffers retain independent physical meshes, selected details and shape cache byte ownership',()=>{
 const scene=new FittingThree.Scene(),view=new FittingOverview(scene),camera=new FittingThree.OrthographicCamera(-10,10,10,-10,.01,1000);camera.position.z=10;camera.lookAt(0,0,0);
 const comp={id:'shape',type:'REDUCER',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},odMm:200,wallThicknessMm:10,reducerSmallOdMm:100,reducerSmallWallThicknessMm:5}};
 const cache=new FittingShapeCache(),g=cache.create(buildSolidGeometryPacket([comp],{}, {render:true}).records[0]);assert.ok(g);let disposed=0;g.addEventListener('dispose',()=>disposed++);
 const bytes=cache.bytes(g);cache.put('physical',g,8,bytes);assert.equal(cache.cachedBytes,bytes);
 const meshes=Array.from({length:40},(_,i)=>{const mesh=cache.mesh(g,new FittingThree.MeshStandardMaterial({color:0x123456}),{x:i*.3,y:0,z:0});mesh.userData.engineeringGeometrySource='worker';mesh.userData.compId='fit'+i;scene.add(mesh);view.add({id:'fit'+i,type:'REDUCER'},mesh,null);return mesh;});
 const policy={fittingDetailInstancing:1,fittingInstanceCapacity:64,fittingInstanceCellMm:200000};
 try{
  view.update(camera,600,{threshold:0,policy});assert.equal(view.instances.entries.size,40);assert.equal(view.instances.pages.size,1);
  const page=[...view.instances.pages][0];assert.equal(page.mesh.geometry,g);assert.equal(page.mesh.count,40);assert.equal(meshes[0].layers.mask,1<<FITTING_DETAIL_LAYER);
  const matrix=new FittingThree.Matrix4();page.mesh.getMatrixAt(25,matrix);assert.ok(Math.abs(matrix.elements[12]-7.5)<1e-6);
  const writes=view.instances.stats.matrixWrites;view.update(camera,600,{threshold:0,policy});assert.equal(view.instances.stats.matrixWrites,writes);
  view.update(camera,600,{threshold:0,policy,isProtected:id=>id==='fit25'});assert.equal(meshes[25].layers.mask,1);assert.equal(page.mesh.count,39);
  meshes[1].material.color.setHex(0xff0000);view.update(camera,600,{threshold:0,policy,isProtected:id=>id==='fit25'});const e=view.instances.entries.get('fit1'),color=new FittingThree.Color();e.page.mesh.getColorAt(e.slot,color);assert.equal(color.getHex(),0xff0000);
  cache.trim(8,0);assert.equal(cache.cachedBytes,0);assert.equal(disposed,0);
  view.update(camera,600,{threshold:1000,policy});assert.equal(view.instances.entries.size,0);assert.equal(view.visibleCount,40);
  view.update(camera,600,{threshold:0,policy});assert.equal(view.visibleCount,0);assert.equal(view.instances.entries.size,40);
  view.update(camera,600,{threshold:0,policy:{...policy,fittingDetailInstancing:0}});assert.equal(view.instances.entries.size,0);assert.ok(meshes.every(m=>m.layers.mask===1));
 }finally{view.clear();cache.clear();for(const mesh of meshes){releaseFittingMeshGeometry(mesh);mesh.material.dispose();}}
 assert.equal(disposed,1);
});

test('C03R blind plate with optional authored bolts, and unbolted integral hub share physical geometry and retain holes',()=>{
 const blind={id:'blind',type:'BLIND-FLANGE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:30},flangeOdMm:300,flangeThicknessMm:30}};
 const bolts={flangeBoltCircleMm:240,flangeBoltHoleMm:20,flangeBoltCount:8,flangeBoltClockDeg:0};
 const hub={id:'hub-no-bolts',type:'FLANGE',geometry:{...blind.geometry,ep2:{x:0,y:0,z:80},flangeBoreMm:100,flangeHubBaseOdMm:160,flangeHubEndOdMm:120,flangeHubLengthMm:50}};
 const ray=(mesh,x)=>{mesh.updateMatrixWorld(true);return new FittingThree.Raycaster(new FittingThree.Vector3(x,-1,0),new FittingThree.Vector3(0,1,0)).intersectObject(mesh).length;};
 for(const [c,expected,center,bolt] of [
 [blind,Math.PI*150**2*30*1e-9,true,true],
 [{...blind,geometry:{...blind.geometry,...bolts}},Math.PI*(150**2-8*10**2)*30*1e-9,true,false],
 [hub,Math.PI*((150**2-50**2)*30+50*((80**2+80*60+60**2)/3-50**2))*1e-9,false,true]
 ]){
  const mesh=buildFlangeDraft(c,'NavisDark'),record=buildSolidGeometryPacket([c],{}, {render:true}).records[0];
  assert.equal(mesh.geometry.userData.physicalWall,true);assert.deepEqual(record.geometries[0].positions,mesh.geometry.attributes.position.array);assert.deepEqual(record.geometries[0].indices,mesh.geometry.index.array);
  assert.ok(Math.abs(wallVolume(mesh.geometry)-expected)/expected<.025);assert.equal(ray(mesh,0)>0,center);assert.equal(ray(mesh,.12)>0,bolt);mesh.geometry.dispose();mesh.material.dispose();
 }
 for(const g of [{flangeBoreMm:100},{flangeBoltCount:8},{flangeHubLengthMm:20},{ep2:{x:0,y:0,z:40}}]){
  const malformed={...blind,geometry:{...blind.geometry,...g}};assert.equal(buildSolidGeometryPacket([malformed],{}, {render:true}).records[0].fallback,true);
 }
 const translated={...blind,geometry:{...blind.geometry,ep1:{x:12345,y:12345,z:12345},ep2:{x:12345,y:12345,z:12375}}};
 assert.equal(translatedFittingShape(translated,{}).key,translatedFittingShape(blind,{}).key);
});

test('C04R explicit elliptical valve body and independent sleeve preserve clock, clearance and material topology',()=>{
 const c={id:'ellipse',type:'VALVE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},faceToFaceMm:300,valveProfile:'ELLIPTICAL_SECTIONED',valveSectionClockDeg:0,valveSections:'0,200,160,100,80;150,240,180,110,90;300,200,160,100,80'}};
 const trim='50,60,40;250,60,40',withTrim={...c,geometry:{...c.geometry,valveTrimSections:trim}};
 const mesh=buildValveDraft(c,'NavisDark'),complete=buildValveDraft(withTrim,'NavisDark'),packet=buildSolidGeometryPacket([withTrim],{}, {render:true}).records[0];
 assert.equal(complete.geometry.userData.physicalWall,true);assert.match(packet.geometryBasis,/separate authored through-bore internal sleeve/);assert.deepEqual(packet.geometries[0].positions,complete.geometry.attributes.position.array);assert.deepEqual(packet.geometries[0].indices,complete.geometry.index.array);
 const expected=Math.PI*(30**2-20**2)*200*1e-9;assert.ok(Math.abs(wallVolume(complete.geometry)-wallVolume(mesh.geometry)-expected)/expected<.02);
 const ray=(x,y)=>new FittingThree.Raycaster(new FittingThree.Vector3(x,y,-1),new FittingThree.Vector3(0,0,1));complete.updateMatrixWorld(true);assert.equal(ray(0,0).intersectObject(complete).length,0);assert.ok(ray(.025,0).intersectObject(complete).length>0);
 const rotated=buildValveDraft({...c,geometry:{...c.geometry,valveSectionClockDeg:90}},'NavisDark');mesh.geometry.computeBoundingBox();rotated.geometry.computeBoundingBox();assert.ok(Math.abs(mesh.geometry.boundingBox.max.x-rotated.geometry.boundingBox.max.y)<1e-6);assert.ok(Math.abs(mesh.geometry.boundingBox.max.y-rotated.geometry.boundingBox.max.x)<1e-6);
 for(const g of [{valveSectionClockDeg:undefined},{valveSections:'0,100,60,80,70;300,100,60,80,70'},{valveTrimSections:'50,85,40;250,85,40'},{valveTrimSections:'50,84,40;150,95,40;250,84,40'},{valveTrimSections:'50,60,70;250,60,40'}]){
  const malformed={...c,geometry:{...c.geometry,...g}};assert.equal(buildSolidGeometryPacket([malformed],{}, {render:true}).records[0].fallback,true);
 }
 const properties={};editPhysicalProperty(properties,'valveProfile','ELLIPTICAL_SECTIONED');editPhysicalProperty(properties,'valveSectionClockDeg',0);editPhysicalProperty(properties,'valveSections',c.geometry.valveSections);editPhysicalProperty(properties,'valveTrimSections',trim);assert.equal(editedPhysicalFields(properties).valveSectionClockDeg,0);assert.equal(editedPhysicalFields(properties).valveTrimSections,trim);assert.equal(editedPhysicalFields(properties).valveProfile,'ELLIPTICAL_SECTIONED');
 for(const m of [mesh,complete,rotated]){m.geometry.dispose();m.material.dispose();}
});

test('C03/C04 solid-contact snapshot uses all physical fitting types and preserves schematic fallback basis',async()=>{
 const blind={id:'blind-snapshot',type:'BLIND-FLANGE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:30},flangeOdMm:300,flangeThicknessMm:30},attributes:{}};
 const valve={id:'valve-snapshot',type:'CONTROL-VALVE',geometry:{ep1:{x:0,y:1000,z:0},ep2:{x:300,y:1000,z:0},faceToFaceMm:300,valveProfile:'ELLIPTICAL_SECTIONED',valveSectionClockDeg:45,valveSections:'0,200,160,100,80;300,200,160,100,80'},attributes:{}};
 const unknown={...valve,id:'unknown-valve',geometry:{...valve.geometry,valveSectionClockDeg:undefined}};
 const out=await captureSolidContactSnapshot([blind,valve,unknown],{name:'piping',buildMesh:c=>c.type.includes('FLANGE')?buildFlangeDraft(c,'NavisDark'):buildValveDraft(c,'NavisDark')},null);
 assert.equal(out.entities.length,3);assert.equal(out.entities.find(e=>e.id===blind.id).volumeEligible,true);assert.equal(out.entities.find(e=>e.id===valve.id).volumeEligible,true);assert.equal(out.entities.find(e=>e.id===unknown.id).volumeEligible,false);
});

import {fittingInsulationBuffers as radialJacket,fittingInsulationVolume as radialJacketVolume} from '../geometry/fitting-insulation-kernel.js';
import {wallGeometry as jacketGeometry} from '../geometry/annular-fitting-geometry.js';
test('C05 authored valve and flange radial jackets preserve metal, bore, bolt holes and independent quantities',()=>{
 const valves=[{id:'elliptic-jacket',type:'VALVE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},faceToFaceMm:300,valveProfile:'ELLIPTICAL_SECTIONED',valveSectionClockDeg:0,valveSections:'0,200,160,100,80;300,200,160,100,80',valveTrimSections:'50,60,40;250,60,40'},attributes:{'INSULATION-THICKNESS':20,'INSULATION-DENSITY-KG-M3':100}},{id:'axisym-jacket',type:'VALVE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},faceToFaceMm:300,valveProfile:'AXISYMMETRIC',valveBodyOdMm:200,valveEndOdMm:120,valveBoreMm:100,valveBodyLengthMm:100,valveEndLengthMm:40},attributes:{'INSULATION-THICKNESS':20}}];
 const flange={id:'flange-jacket',type:'BLIND-FLANGE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:30},flangeOdMm:300,flangeThicknessMm:30,flangeBoltCircleMm:240,flangeBoltHoleMm:20,flangeBoltCount:8,flangeBoltClockDeg:0},attributes:{'INSULATION-THICKNESS':20}};
 const policy={valveRadialSegments:96,flangeRadialSegments:96};
 for(const c of [...valves,flange]){
  const geo=jacketGeometry(radialJacket(c,policy)),volume=radialJacketVolume(c);assert.ok(geo&&volume>0);assert.ok(Math.abs(wallVolume(geo)-volume)/volume<.002);assert.equal(componentQuantities(c).insulationVolumeM3,volume);
  assert.equal(radialJacket({...c,attributes:{}},policy),null);geo.dispose();
 }
 assert.ok(Math.abs(radialJacketVolume(valves[0])-Math.PI*.02*(.1+.08+.02)*.3)<1e-12);
 assert.equal(radialJacket({...flange,geometry:{...flange.geometry,flangeHubLengthMm:50}},policy),null);
 assert.equal(radialJacket({...valves[0],geometry:{...valves[0].geometry,valveTrimSections:'50,95,40;250,95,40'}},policy),null);
});

import {rotationTransform as rigidRotation,rotateNetwork as rigidNetwork} from '../core/engineering/network-rigid-transform.js';
import {transformLegacyFitting as rotateLegacy} from '../core/engineering/legacy-fitting-ports.js';
test('C06 arbitrary-axis rotation preserves flange bolt pattern, elliptical body clock and physical support plane',()=>{
 const pivot={x:25,y:-50,z:100},rotation=rigidRotation(pivot,{x:1,y:2,z:3},67);
 const fixtures=[{id:'bolts',type:'BLIND-FLANGE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:30},flangeOdMm:300,flangeThicknessMm:30,flangeBoltCircleMm:240,flangeBoltHoleMm:20,flangeBoltCount:8,flangeBoltClockDeg:23},attributes:{}},{id:'elliptic',type:'VALVE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},faceToFaceMm:300,valveProfile:'ELLIPTICAL_SECTIONED',valveSectionClockDeg:25,valveSections:'0,200,160,100,80;300,240,180,100,80'},attributes:{}},{id:'plate',type:'SUPPORT',geometry:{origin:{x:100,y:200,z:300},supportProfile:'RECTANGULAR_PLATE',supportPlateLengthMm:300,supportPlateWidthMm:200,supportPlateThicknessMm:20,supportPlateOffsetMm:-150,supportPlateAzimuthDeg:35},attributes:{}}];
 const build=c=>c.type==='SUPPORT'?buildSupportPlate(c,'NavisDark'):c.type.includes('FLANGE')?buildFlangeDraft(c,'NavisDark'):buildValveDraft(c,'NavisDark');
 for(const c of fixtures){
  const moved=rotateLegacy(c,rotation.point,rotation.vector),a=build(c),b=build(moved);assert.ok(a&&b);a.updateMatrixWorld(true);b.updateMatrixWorld(true);
  const pos=a.geometry.attributes.position,next=b.geometry.attributes.position;assert.equal(pos.count,next.count);
  for(let i=0;i<pos.count;i++){const v=new FittingThree.Vector3().fromBufferAttribute(pos,i).applyMatrix4(a.matrixWorld),p=rotation.point({x:v.z*1000,y:v.x*1000,z:v.y*1000}),expected=fittingPoint(p),actual=new FittingThree.Vector3().fromBufferAttribute(next,i).applyMatrix4(b.matrixWorld);assert.ok(expected.distanceTo(actual)<2e-6,c.id+' vertex '+i+' '+expected.distanceTo(actual));}
  if(c.type!=='SUPPORT')assert.ok(Math.abs(wallVolume(a.geometry)-wallVolume(b.geometry))<1e-7);a.geometry.dispose();b.geometry.dispose();a.material.dispose();b.material.dispose();
 }
 const route={id:'r',spec:{},nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:300,y:0,z:0}],segments:[{id:'p',from:'a',to:'b'}],engineering:[{id:'s',type:'SUPPORT',anchor:{segmentId:'p',fraction:.5},payload:{supportProfile:'RECTANGULAR_PLATE',supportPlateLengthMm:300,supportPlateWidthMm:200,supportPlateThicknessMm:20,supportPlateOffsetMm:-150,supportPlateAzimuthDeg:35}}]};
 const moved=rigidNetwork({command:{pivot,axis:{x:1,y:2,z:3},angle:67},originals:[route],components:[],connections:[]}).routes[0];assert.deepEqual(moved.engineering[0].properties.supportPlateNormal,rotation.vector({x:0,y:0,z:1}));assert.equal(route.engineering[0].properties,undefined);
});

test('C05 live jacket ownership is independent of metal, follows LOD and exports once',()=>{
 const c={id:'visible-jacket',type:'VALVE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},faceToFaceMm:300,valveProfile:'ELLIPTICAL_SECTIONED',valveSectionClockDeg:0,valveSections:'0,200,160,100,80;300,200,160,100,80'},attributes:{'INSULATION-THICKNESS':20}};
 const scene=new FittingThree.Scene(),metal=new FittingThree.Group(),mesh=buildValveDraft(c,'NavisDark'),overview=new FittingOverview(scene);scene.add(metal);metal.add(mesh);
 const camera=new FittingThree.OrthographicCamera(-10,10,10,-10,.01,1000);camera.position.z=10;camera.lookAt(0,0,0);
 const policy={showPipeInsulation:1,insulationOpacityPercent:40,fittingDetailInstancing:0};
 try{
  overview.add(c,mesh,null,policy);const jacket=overview.entries.get(c.id).jacket;assert.ok(jacket);assert.equal(jacket.parent,scene);assert.equal(metal.children.length,1);assert.equal(jacket.material.opacity,.4);
  assert.equal(jacket.userData.insulationOwnerId,c.id);let disposed=0;jacket.geometry.addEventListener('dispose',()=>disposed++);
  overview.update(camera,600,{threshold:1000,policy});assert.equal(jacket.layers.mask,1<<FITTING_DETAIL_LAYER);overview.update(camera,600,{threshold:0,policy});assert.equal(jacket.layers.mask,1);
  const detached=buildInsulationExport([c],policy);assert.equal(detached.group.children.length,1);assert.notEqual(detached.group.children[0].geometry,jacket.geometry);detached.dispose();
  overview.remove(c.id);assert.equal(disposed,1);assert.equal(jacket.parent,null);assert.equal(mesh.parent,metal);
  overview.add(c,mesh,null,{...policy,showPipeInsulation:0});assert.equal(overview.entries.get(c.id).jacket,null);
 }finally{overview.clear();mesh.geometry.dispose();mesh.material.dispose();}
});

import {supportAssembly as physicalAssembly} from '../geometry/support-assembly-kernel.js';
test('C08 orthogonal support assembly unions overlapping parts, preserves restraint independence and rotates physical vertices',()=>{
 const c={id:'assembly',type:'SUPPORT',geometry:{origin:{x:100,y:200,z:300},supportProfile:'BOX_ASSEMBLY',supportPlateAzimuthDeg:0,supportAssemblySections:'0,0,-10,200,100,20;0,0,-50,40,40,100'},attributes:{'MATERIAL-DENSITY-KG-M3':7850},metadata:{restraints:[{kind:'REST',direction:'Z',frame:'GLOBAL'}]}};
 const expected=(200*100*20+40*40*100-40*40*20)*1e-9,b=physicalAssembly(c,{mesh:true}),mesh=buildSupportPlate(c,'NavisDark');
 assert.ok(Math.abs(b.metalVolumeM3-expected)<1e-12);assert.ok(Math.abs(wallVolume(mesh.geometry)-expected)<1e-8);assert.equal(componentQuantities(c).metalVolumeM3,b.metalVolumeM3);
 const rotated=rotateLegacy(c,rigidRotation(c.geometry.origin,{x:1,y:2,z:3},43).point,rigidRotation(c.geometry.origin,{x:1,y:2,z:3},43).vector);
 assert.equal(physicalAssembly(rotated).metalVolumeM3,b.metalVolumeM3);assert.deepEqual(rotated.metadata.restraints,c.metadata.restraints);
 const invalid={...c,geometry:{...c.geometry,supportAssemblySections:'0,0,0,100,0,20'}};assert.equal(physicalAssembly(invalid),null);assert.equal(componentQuantities(invalid).metalVolumeM3,null);assert.equal(buildSupportPlate(invalid,'NavisDark'),null);
 mesh.geometry.dispose();mesh.material.dispose();
});

test('C09 modeled flange, tee and tapered valve volumes agree with actual high-resolution physical meshes',()=>{
 const tee={type:'TEE',geometry:{ep1:{x:-200,y:0,z:0},ep2:{x:200,y:0,z:0},bp:{x:0,y:200,z:0},odMm:100,wallThicknessMm:5,branchOdMm:60,branchWallThicknessMm:5}};
 const hub={type:'FLANGE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:80},flangeOdMm:300,flangeThicknessMm:30,flangeBoreMm:100,flangeHubBaseOdMm:160,flangeHubEndOdMm:120,flangeHubLengthMm:50}};
 const valve={type:'VALVE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},faceToFaceMm:300,valveProfile:'ELLIPTICAL_SECTIONED',valveSectionClockDeg:20,valveSections:'0,200,160,100,80;150,240,180,110,90;300,200,160,100,80',valveTrimSections:'50,60,40;250,60,40'}};
 for(const c of [tee,hub,valve]){
  const packet=buildSolidGeometryPacket([{...c,id:c.type}],{teeRadialSegments:128,flangeRadialSegments:128,valveRadialSegments:128},{render:true}).records[0],g=packet.geometries[0];
  const mesh=jacketGeometry({positions:g.positions,indices:g.indices}),v=componentQuantities(c).metalVolumeM3;assert.ok(Math.abs(wallVolume(mesh)-v)/v<.02,c.type);mesh.dispose();
 }
});

test('C08 support precision and malformed-column falsifiers retain real edge-touch geometry without claiming closed manifold',()=>{
 const c={id:'support-local',type:'SUPPORT',geometry:{origin:{x:1e9,y:1e9,z:1e9},supportProfile:'BOX_ASSEMBLY',supportPlateAzimuthDeg:0,supportAssemblySections:'0,0,0,1,2,3'},attributes:{}};
 const mesh=buildSupportPlate(c,'NavisDark');assert.equal(mesh.position.x,1e6);assert.ok(Math.abs(wallVolume(mesh.geometry)-6e-9)<1e-12);assert.equal(mesh.geometry.userData.physicalSolid,true);mesh.geometry.dispose();mesh.material.dispose();
 assert.equal(physicalAssembly({...c,geometry:{...c.geometry,supportAssemblySections:'0,,0,0,1,2,3'}}),null);
 const edge={...c,geometry:{...c.geometry,supportAssemblySections:'0,0,0,10,10,10;10,10,0,10,10,10'}},actual=buildSupportPlate(edge,'NavisDark');
 assert.ok(actual);assert.equal(actual.geometry.userData.physicalSolid,false);assert.match(actual.geometry.userData.geometryBasis,/non-manifold/);assert.ok(Math.abs(componentQuantities(edge).metalVolumeM3-2e-6)<1e-12);actual.geometry.dispose();actual.material.dispose();
});

test('F02 fitting LOD revisits only dirty or protected occurrences when camera scale is unchanged',()=>{
 const scene=new FittingThree.Scene(),view=new FittingOverview(scene),cam=new FittingThree.OrthographicCamera(-100,100,100,-100,.01,1000);
 const make=id=>{const mesh=new FittingThree.Mesh(new FittingThree.BoxGeometry(.1,.1,.1),new FittingThree.MeshStandardMaterial());scene.add(mesh);view.add({id,type:'SUPPORT',attributes:{}},mesh,null);return mesh;};
 const a=make('a'),b=make('b'),c=make('c'),update=(ids=[])=>{const protectedIds=new Set(ids);view.update(cam,600,{threshold:2,protectedIds,isProtected:id=>protectedIds.has(id)});};
 try{
  update();assert.equal(view.stats.lodScanned,3);const start=view.stats.lodScanned;update();assert.equal(view.stats.lodScanned,start);
  cam.position.x=10;update();assert.equal(view.stats.lodScanned,start);
  update(['a']);assert.equal(view.stats.lodScanned,start+1);assert.equal(a.layers.mask,1);
  update(['b']);assert.equal(view.stats.lodScanned,start+3);assert.equal(a.layers.mask,1<<FITTING_DETAIL_LAYER);assert.equal(b.layers.mask,1);
  const d=make('d');update(['b']);assert.equal(view.stats.lodScanned,start+4);
  cam.zoom=100;cam.updateProjectionMatrix();update(['b']);assert.equal(view.stats.lodScanned,start+8);assert.equal(d.layers.mask,1);
 }finally{view.clear();scene.traverse(n=>{n.geometry?.dispose();n.material?.dispose();});}
});

test('F04 fitting spatial candidates retain exact hidden geometry ray hits and update on removal and replacement',()=>{
 const scene=new FittingThree.Scene(),view=new FittingOverview(scene),camera=new FittingThree.OrthographicCamera(-1000,1000,1000,-1000,.01,1000);
 const roots=[],make=(id,x)=>{const mesh=new FittingThree.Mesh(new FittingThree.BoxGeometry(.1,.1,.1),new FittingThree.MeshStandardMaterial());mesh.position.x=x;mesh.userData.compId=id;scene.add(mesh);view.add({id,type:'SUPPORT',attributes:{}},mesh,null);roots.push(mesh);return mesh;};
 try{
  for(let i=0;i<100;i++)make('p'+i,i*2);view.update(camera,600,{threshold:2});scene.updateMatrixWorld(true);
  const ray=new FittingThree.Raycaster(new FittingThree.Vector3(20,0,10),new FittingThree.Vector3(0,0,-1));ray.layers.enable(FITTING_DETAIL_LAYER);
  const hits=objects=>ray.intersectObjects(objects,true).map(h=>[h.object.userData.compId,h.distance]);
  const candidates=[...view.pickCandidates(ray.ray,.05)];assert.equal(candidates.length,1);assert.deepEqual(hits(candidates),hits(roots));assert.ok(hits(candidates).length);
  view.remove('p10');scene.remove(roots[10]);assert.equal(view.pickCandidates(ray.ray,.05).size,0);
  const replacement=make('p10',21);assert.equal(view.pickCandidates(ray.ray,.05).size,0);const changed=new FittingThree.Raycaster(new FittingThree.Vector3(21,0,10),new FittingThree.Vector3(0,0,-1));assert.ok(view.pickCandidates(changed.ray,.05).has(replacement));
  view.clear();assert.equal(view.pickIndex.leaves.size,0);
 }finally{view.clear();for(const root of roots){root.geometry.dispose();root.material.dispose();}}
});


test('G03E production capture carries authored pipe identities and explicit cross-route links',async()=>{
 const a={id:'p1',type:'PIPE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:1000,y:0,z:0},odMm:100,wallThicknessMm:5},attributes:{SOURCE:'route-engine',ROUTE_ID:'R',SEGMENT_ID:'p'}};
 const model={routes:[{id:'R',nodes:[{id:'a'},{id:'b'}],segments:[{id:'p',from:'a',to:'b'}]},{id:'S',nodes:[{id:'c'}],segments:[]}],connections:[{a:{routeId:'R',nodeId:'b'},b:{routeId:'S',nodeId:'c'}}]};
 const snapshot=await captureSolidContactSnapshot([a],{name:'piping'},null,{engineeringModel:model});
 assert.deepEqual(snapshot.entities[0].portNodeKeys,['["R","a"]','["R","b"]']);
 assert.deepEqual(snapshot.connectionPairs,[['["R","b"]','["S","c"]']]);
});

test('G03D oblique tee production renderer and worker share indexed wall geometry',()=>{
 const c={id:'oblique',type:'TEE',geometry:{ep1:{x:-400,y:0,z:0},ep2:{x:400,y:0,z:0},cp:{x:0,y:0,z:0},bp:{x:220,y:220,z:0},odMm:200,wallThicknessMm:10,branchOdMm:100,branchWallThicknessMm:5}};
 configureFittingResolution({teeRadialSegments:96});
 const mesh=buildTeeDraft(c,'NavisDark'),packet=buildSolidGeometryPacket([c],{teeRadialSegments:96},{render:true}).records[0];
 assert.equal(mesh.geometry?.userData.physicalWall,true);assert.deepEqual(mesh.geometry.attributes.position.array,packet.geometries[0].positions);assert.deepEqual(mesh.geometry.index.array,packet.geometries[0].indices);mesh.geometry.dispose();mesh.material.dispose();
});

test('G03E physical pipe-to-pipe wall contact uses production captured tessellation, not centerline envelope',async()=>{
 const a={id:'p-a',type:'PIPE',geometry:{ep1:{x:-500,y:0,z:0},ep2:{x:500,y:0,z:0},odMm:100,wallThicknessMm:5},attributes:{SOURCE:'route-engine'}};
 const b={id:'p-b',type:'PIPE',geometry:{ep1:{x:0,y:-500,z:0},ep2:{x:0,y:500,z:0},odMm:100,wallThicknessMm:5},attributes:{SOURCE:'route-engine'}};
 const snapshot=await captureSolidContactSnapshot([a,b],{name:'piping'},null,{policy:{solidContactPipeRadialSegments:32}});
 const result=await analyzeMeshContacts(snapshot,{includePipePairs:true,maxVolumePairs:0,maxEstimatePairs:0});
 assert.equal(result.rows.length,1);assert.equal(result.rows[0].code,'MESH_SURFACE_CONTACT');assert.equal(result.rows[0].type,'PIPE');assert.equal(result.rows[0].otherType,'PIPE');
});

import {SolidCaptureSession} from '../js/renderer/solid-capture-session.js';
test('G03E2 production capture reuses unchanged solids, detects mutation and policy change, preserves shared insulation identities',async()=>{
 const domain={name:'piping'},session=new SolidCaptureSession(),make=(id,y)=>({id,type:'PIPE',geometry:{ep1:{x:0,y,z:0},ep2:{x:1000,y,z:0},odMm:100,wallThicknessMm:5},attributes:{SOURCE:'route-engine','INSULATION-THICKNESS':10}});
 const a=make('a',0),b=make('b',200),policy={solidContactCaptureCacheMiB:64,solidContactPipeRadialSegments:16};
 let s=await session.capture([a,b],domain,null,{policy});assert.equal(s.captureStats.capturedComponents,2);const first=s.geometries[s.entities.find(e=>e.id==='a').parts[0].geometry];
 s=await session.capture([a,b],domain,null,{policy});assert.equal(s.captureStats.reusedComponents,2);assert.equal(s.geometries[s.entities.find(e=>e.id==='a').parts[0].geometry],first);
 b.geometry.ep2.y=250;s=await session.capture([a,b],domain,null,{policy});assert.equal(s.captureStats.capturedComponents,1);assert.equal(s.captureStats.reusedComponents,1);
 s=await session.capture([a,b],domain,null,{policy:{...policy,solidContactPipeRadialSegments:32}});assert.equal(s.captureStats.capturedComponents,2);assert.ok(s.entities.some(e=>e.id==='insulation:b'));
});

import {buildSupportPlate as buildPolygonSupport} from '../geometry/support-plate-mesh.js';
test('G03D2 actual support renderer uses closed concave authored prism and exact volume',()=>{
 const c={id:'L-support',type:'SUPPORT',geometry:{origin:{x:100,y:200,z:300},supportProfile:'POLYGON_PRISM',supportPrismVertices:'0,0;200,0;200,50;50,50;50,150;0,150',supportPlateThicknessMm:20,supportPlateOffsetMm:0,supportPlateAzimuthDeg:0},attributes:{}};
 const mesh=buildPolygonSupport(c,'NavisDark');try{assert.ok(mesh.geometry.userData.physicalSolid);assert.ok(Math.abs(wallVolume(mesh.geometry)-.0003)<1e-10);assert.equal(mesh.geometry.index.count,60);}finally{mesh.geometry.dispose();mesh.material.dispose();}
});

import {CanonicalSolidCapture} from '../js/renderer/canonical-solid-capture.js';
import {recordLocalRouteChange} from '../core/engineering/route-dependencies.js';
test('G03E4 CF03 canonical local immutable route edit captures only affected solids, unchanged scan does not materialize source',async()=>{
 const domain={name:'piping'},session=new CanonicalSolidCapture(),nodes=Array.from({length:101},(_,i)=>({id:'n'+i,x:i*1000,y:0,z:0})),segments=Array.from({length:100},(_,i)=>({id:'p'+i,from:nodes[i].id,to:nodes[i+1].id,kind:'PIPE'})),r={id:'r',nodes,segments,spec:{odMm:100,wallThicknessMm:5}},model={routes:[r],components:[],guides:[]},policy={solidContactPipeRadialSegments:16};
 let s=await session.capture(model,domain,{policy});assert.equal(s.captureStats.capturedComponents,100);assert.equal(s.canonicalDelta,false);
 s=await session.capture(model,domain,{policy});assert.equal(s.captureStats.scannedComponents,0);assert.equal(s.canonicalDelta,true);assert.equal(s.entities.length,0);
 const next={...r,nodes:r.nodes.slice()};next.nodes[50]={...next.nodes[50],x:50010};recordLocalRouteChange(r,next,{nodes:['n50']});
 s=await session.capture({...model,routes:[next]},domain,{policy});assert.equal(s.canonicalDelta,true);assert.equal(s.captureStats.capturedComponents,2);assert.equal(s.entities.length,2);assert.equal(s.removedEntityIds.length,0);
});
test('G03E4 GF01 canonical policy change and structural change trigger complete rebuild; unsafe namespace uses fallback',async()=>{
 const session=new CanonicalSolidCapture(),domain={name:'piping'},p={id:'p',type:'PIPE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:1000,y:0,z:0},odMm:100,wallThicknessMm:5},attributes:{SOURCE:'route-engine'}},model={routes:[],components:[p],guides:[]};
 await session.capture(model,domain,{policy:{solidContactPipeRadialSegments:16}});let s=await session.capture(model,domain,{policy:{solidContactPipeRadialSegments:32}});assert.equal(s.canonicalDelta,false);assert.equal(s.entities.length,1);
 s=await session.capture({...model,components:[]},domain,{policy:{solidContactPipeRadialSegments:32}});assert.deepEqual(s.removedEntityIds,['p']);
 assert.equal(await session.capture({...model,components:[{...p,id:'insulation:p'}]},domain,{policy:{solidContactPipeRadialSegments:32}}),null);
});

test('G03D4 heterogeneous support actual renderer and contact worker geometry agree in authored local frame',async()=>{
 const part=(id,x)=>({id,kind:'PRISM',outline:'0,0;100,0;100,100;0,100',depthMm:20,offsetMm:0,originMm:{x,y:0,z:0},normal:{x:0,y:0,z:1},direction:{x:1,y:0,z:0},material:'CS',densityKgM3:7850}),c={id:'mixed-render',type:'SUPPORT',geometry:{origin:{x:1000,y:2000,z:3000},supportProfile:'SOLID_ASSEMBLY',supportPlateAzimuthDeg:0,supportUnionMaxWork:20000000,supportUnionToleranceUm:.1,supportSolidParts:JSON.stringify([part('a',0),part('b',50)])},attributes:{}};
 const mesh=buildPolygonSupport(c,'NavisDark'),packet=buildSolidGeometryPacket([c],{}, {render:true}).records[0];
 try{assert.ok(mesh.geometry.userData.physicalSolid);assert.ok(Math.abs(wallVolume(mesh.geometry)-.0003)<1e-10);assert.deepEqual(mesh.geometry.attributes.position.array,packet.geometries[0].positions);assert.deepEqual(mesh.position.toArray(),packet.parts[0].matrix.slice(12,15));}finally{mesh.geometry.dispose();mesh.material.dispose();}
});

import {FittingShapeCache,FittingMaterialPool,retainFittingGeometry,releaseFittingGeometry,releaseFittingMeshGeometry,releaseFittingMeshMaterial} from '../js/renderer/fitting-shape-ownership.js';
test('IR25 actual shared Three geometry remains alive through cache eviction and closes on final lease',()=>{
 const c={id:'lease-elbow',type:'ELBOW',geometry:{ep1:{x:0,y:0,z:0},cp:{x:1000,y:0,z:0},ep2:{x:1000,y:0,z:1000},odMm:200,wallThicknessMm:10},attributes:{}};
 const record=buildSolidGeometryPacket([c],{}, {render:true}).records[0],cache=new FittingShapeCache(),pool=new FittingMaterialPool(),g=cache.create(record);assert.ok(g);
 let disposed=0;g.addEventListener('dispose',()=>disposed++);retainFittingGeometry(g);cache.put('source-shape',g,1);
 const a=cache.mesh(g,pool.material(0x333333),{x:0,y:0,z:0});pool.retain(a,0x333333);
 const b=cache.mesh(g,pool.material(0x333333),{x:1,y:0,z:0});pool.retain(b,0x333333);
 releaseFittingGeometry(g);const bytes=cache.bytes(g);assert.ok(bytes>0);assert.equal(cache.stats().liveMeshes,2);assert.equal(cache.stats().liveUniqueShapes,1);assert.equal(cache.stats().liveShapeBytes,bytes);
 cache.clear();assert.equal(disposed,0);assert.equal(cache.stats().cachedBytes,0);
 releaseFittingMeshGeometry(a);releaseFittingMeshMaterial(a);assert.equal(disposed,0);assert.equal(pool.stats().sharedMaterials,1);
 releaseFittingMeshGeometry(b);releaseFittingMeshMaterial(b);assert.equal(disposed,1);assert.equal(cache.stats().liveMeshes,0);assert.equal(cache.stats().liveUniqueShapes,0);assert.equal(cache.stats().liveShapeBytes,0);assert.equal(pool.stats().sharedMaterials,0);
});
