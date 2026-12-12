import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {EngineeringLineBatches} from '../js/renderer/engineering-line-batches.js';
import {buildDraft2dPipe} from '../domains/piping/draft2d-renderer.js';
import {buildLineStick} from '../domains/piping/line-diagram-symbols.js';
const pipe=(id,x,z=0)=>({id,type:'PIPE',attributes:{SOURCE:'route-engine'},geometry:{ep1:{x,y:0,z},ep2:{x:x+1000,y:0,z:z+100},bore:150}});
for(const profile of ['draft2d','stick'])test(profile+' batches preserve exact outline, dash distances, raycast and export',()=>{
 const group=new THREE.Group(),batch=new EngineeringLineBatches(group,profile,{capacity:8});
 try{
 const c=pipe('p0',0),old=profile==='draft2d'?buildDraft2dPipe(c,'NavisDark'):buildLineStick(c,'NavisDark');
 batch.add(c);for(let i=1;i<20;i++)batch.add(pipe('p'+i,i*1000));
 const e=batch.entries.get(c.id),page=e.page,edge=page.layers[0],pos=edge.mesh.geometry.getAttribute('position');
 const expected=profile==='draft2d'?[...old.children[0].geometry.attributes.position.array,...old.children[1].geometry.attributes.position.array,...old.children[3].geometry.attributes.position.array]:[...old.children[0].geometry.attributes.position.array];
 assert.deepEqual(Array.from(pos.array.slice(0,expected.length)),expected);
 if(profile==='draft2d'){const d=page.layers[1].mesh.geometry.getAttribute('lineDistance');assert.equal(d.getX(0),0);assert.ok(Math.abs(d.getX(1)-Math.sqrt(1.01))<1e-6);}
 batch.flushBounds();group.updateMatrixWorld(true);const ray=new THREE.Raycaster(new THREE.Vector3(0,1,.5),new THREE.Vector3(0,-1,0));ray.params.Line.threshold=.1;
 assert.ok(ray.intersectObjects(group.children,false).some(h=>batch.hit(h)?.comp.id===c.id));
 batch.select([c.id]);const colors=edge.mesh.geometry.getAttribute('color');const color=new THREE.Color().fromBufferAttribute(colors,0);assert.equal(color.getHex(),0xf59e0b);
 batch.update(pipe(c.id,40000));assert.ok(batch.selected.has(c.id));assert.notEqual(batch.entries.get(c.id).page,page);
 batch.remove('p1');assert.equal(batch.size,19);for(const [id,e] of batch.entries)assert.equal(batch.hit({object:e.page.layers[0].mesh,index:e.slot*e.page.layers[0].vertices}).comp.id,id);
 const out=batch.exportGroup();assert.equal(out.group.children.length,19);assert.ok(out.group.children.some(o=>o.userData.compId===c.id));out.dispose();
 old.traverse(n=>{n.geometry?.dispose();n.material?.dispose();});
 }finally{batch.clear();}assert.equal(group.children.length,0);
});

import {rankEngineeringLineHit} from '../js/renderer/engineering-line-pick.js';
test('plan picking prefers cursor proximity over depth for nearby pipe centerlines',()=>{
 const ray=new THREE.Ray(new THREE.Vector3(0,10,0),new THREE.Vector3(0,-1,0)),obj={isLine:true};
 const neighbor={object:obj,point:new THREE.Vector3(.2,1,0),distance:9};
 const target={object:obj,point:new THREE.Vector3(0,0,0),distance:10};
 assert.equal(rankEngineeringLineHit([neighbor,target],ray),target);
 const tie={...target,point:new THREE.Vector3(0,2,0),distance:8};
 assert.equal(rankEngineeringLineHit([target,tie],ray),tie);
 const solid={object:{isMesh:true},point:new THREE.Vector3(0,3,0),distance:7};
 assert.equal(rankEngineeringLineHit([solid,target],ray),solid);
});

import {EngineeringCameraRevision} from '../js/renderer/engineering-camera-revision.js';
test('camera revision tracks actual camera and projection, not controls change flags',()=>{
 const cam=new THREE.OrthographicCamera(-10,10,10,-10),r=new EngineeringCameraRevision();
 cam.position.set(0,100,0);cam.up.set(0,0,-1);cam.lookAt(0,0,0);
 assert.equal(r.changed(cam),true);r.capture(cam);assert.equal(r.changed(cam),false);
 cam.position.x+=1e-11;assert.equal(r.changed(cam),false);
 cam.position.x+=1;assert.equal(r.changed(cam),true);r.capture(cam);cam.zoom=2;cam.updateProjectionMatrix();assert.equal(r.changed(cam),true);
 r.capture(cam);assert.equal(r.changed(cam),false);assert.equal(r.changed(cam.clone()),true);
});

import {tangentBendCurve} from '../geometry/tangent-bend-curve.js';
import {pipeInstanceMatrix} from '../js/renderer/engineering-pipe-batches.js';
import {buildPipeDraft} from '../js/vendor/buildDraftingScene.js';
test('explicit OD controls individual and instanced pipe envelope; converted bend tangent arc is circular',()=>{
 const c=pipe('od',0);c.geometry.odMm=323.9;
 const mesh=buildPipeDraft(c,'NavisDark'),matrix=pipeInstanceMatrix(c),scale=new THREE.Vector3().setFromMatrixScale(matrix);
 assert.ok(Math.abs(mesh.geometry.parameters.radiusTop-.16195)<1e-10);assert.ok(Math.abs(scale.x-.16195)<1e-10);
 const a=new THREE.Vector3(-1,0,0),cp=new THREE.Vector3(),b=new THREE.Vector3(0,1,0),arc=tangentBendCurve(a,cp,b);
 assert.ok(arc);assert.ok(Math.abs(arc.radius-1)<1e-10);assert.ok(arc.getPoint(0).distanceTo(a)<1e-10);assert.ok(arc.getPoint(1).distanceTo(b)<1e-10);
 assert.ok(arc.getTangent(0).distanceTo(new THREE.Vector3(1,0,0))<1e-10);assert.ok(arc.getTangent(1).distanceTo(new THREE.Vector3(0,1,0))<1e-10);
 assert.equal(tangentBendCurve(a,cp,new THREE.Vector3(0,2,0)),null);mesh.geometry.dispose();mesh.material.dispose();
});

import {EngineeringPipeBatches} from '../js/renderer/engineering-pipe-batches.js';
test('IR physical page ray index preserves exact ray hits, tolerance, long crossings, migration and deletion',()=>{
 for(const profile of ['draft2d','stick','3d']){
  const group=new THREE.Group(),batch=profile==='3d'?new EngineeringPipeBatches(group,{capacity:8}):new EngineeringLineBatches(group,profile,{capacity:8});
  try{
   for(let i=0;i<400;i++)batch.add(pipe('b'+i,i*20000));
   const crossing=pipe('long',-1000000);crossing.geometry.ep2={x:1000000,y:0,z:0};batch.add(crossing);
   const compare=(x,z)=>{
    batch.flushBounds();group.updateMatrixWorld(true);const ray=new THREE.Raycaster(new THREE.Vector3(z,10,x),new THREE.Vector3(0,-1,0));ray.params.Line.threshold=.15;
    const actual=ray.intersectObjects(group.children,false).map(h=>batch.hit(h)?.comp.id).filter(Boolean).sort();
    const candidates=batch.pickCandidates(ray);assert.ok(candidates.size<group.children.length/5);
    const indexed=ray.intersectObjects(group.children.filter(o=>candidates.has(o)),false).map(h=>batch.hit(h)?.comp.id).filter(Boolean).sort();
    assert.deepEqual(indexed,actual);return actual;
   };
   assert.ok(compare(0.5,0).includes('b0'));assert.ok(compare(200,0).includes('long'));
   const oldBuilds=batch.rayIndex.stats.builds;batch.update(pipe('b1',20000,50));compare(20.5,0);assert.equal(batch.rayIndex.stats.builds,oldBuilds);assert.ok(batch.rayIndex.stats.refits>0);
   batch.remove('long');assert.ok(!compare(200,0).includes('long'));batch.update(pipe('b0',9000000));assert.ok(compare(9000.5,0).includes('b0'));
   group.position.x=10;assert.equal(batch.pickCandidates(new THREE.Raycaster()),null);
  }finally{batch.clear();}
 }
});

import {DraftPickIndex} from '../js/renderer/engineering-draft-pick-index.js';
test('IR20 draft fitting broad phase exact hit parity, removal and transformed fallback',()=>{
 const mesh=new THREE.Group(),symbol=new THREE.Group(),index=new DraftPickIndex(),roots=[];
 for(let i=0;i<1000;i++){const g=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(i*2,0,0),new THREE.Vector3(i*2+1,0,0)]),r=new THREE.Line(g,new THREE.LineBasicMaterial());(i%2?mesh:symbol).add(r);roots.push(r);index.add(r);}
 const ray=new THREE.Raycaster(new THREE.Vector3(.5,10,0),new THREE.Vector3(0,-1,0));ray.params.Line.threshold=.1;
 const compare=()=>{const all=[...mesh.children,...symbol.children],c=index.candidates(ray.ray,.1,mesh,symbol);assert.ok(c.size<10);assert.deepEqual(ray.intersectObjects(all.filter(r=>!index.roots.has(r)||c.has(r))).map(x=>x.object),ray.intersectObjects(all).map(x=>x.object));};
 compare();index.remove(roots[0]);roots[0].parent.remove(roots[0]);compare();mesh.position.x=1;assert.equal(index.candidates(ray.ray,.1,mesh,symbol),null);for(const r of roots){r.geometry.dispose();r.material.dispose();}
});

for(const coordinate of [0,1e6,1e9,-1e9])test('R18 camera revision suppresses numerical noise but retains local pan at '+coordinate,()=>{
 const cam=new THREE.OrthographicCamera(-10,10,10,-10),r=new EngineeringCameraRevision();cam.position.set(coordinate,100,0);cam.lookAt(coordinate,0,0);r.capture(cam);assert.equal(r.changed(cam),false);cam.position.x+=1e-11;assert.equal(r.changed(cam),false);cam.position.x+=.001;assert.equal(r.changed(cam),true);r.capture(cam);assert.equal(r.changed(cam),false);cam.zoom=2;cam.updateProjectionMatrix();assert.equal(r.changed(cam),true);
});

import {pickNativeCadPlane,projectPreciseCadPoint,setPreciseCadRay} from '../js/renderer/cad-camera-fit.js';
for(const coordinate of [0,1e6,1e9,-1e9])for(const mode of ['ortho','perspective'])test('R20 exact WCS construction plane '+mode+' '+coordinate,()=>{
 const camera=mode==='ortho'?new THREE.OrthographicCamera(-100,100,100,-100,.1,1000):new THREE.PerspectiveCamera(50,1,.1,1000);
 const point=new THREE.Vector3(coordinate+5,coordinate-3,25);camera.position.set(coordinate,coordinate,225);camera.lookAt(coordinate,coordinate,25);camera.updateMatrixWorld(true);const ndc=point.clone().project(camera),hit=pickNativeCadPlane(THREE,camera,ndc.x,ndc.y,25);
 assert.ok(hit);assert.ok(Math.hypot(hit.x-point.x,hit.y-point.y,hit.z-point.z)<1e-5);assert.equal(pickNativeCadPlane(THREE,camera,NaN,0,25),null);camera.position.set(coordinate+200,coordinate,25);camera.lookAt(coordinate,coordinate,25);assert.equal(pickNativeCadPlane(THREE,camera,0,0,25),null);
});

for(const coordinate of [1e9,-1e9])test('R21 tilted perspective native local ray parity '+coordinate,()=>{const c=new THREE.PerspectiveCamera(53,1.7,.1,1000),center=new THREE.Vector3(coordinate,coordinate,25),p=center.clone().add(new THREE.Vector3(5,-3,0));c.position.copy(center).add(new THREE.Vector3(50,-75,200));c.lookAt(center);c.updateMatrixWorld(true);const ndc=projectPreciseCadPoint(THREE,c,p),hit=pickNativeCadPlane(THREE,c,ndc.x,ndc.y,25),ray=setPreciseCadRay(THREE,new THREE.Raycaster(),c,ndc.x,ndc.y);assert.ok(hit);assert.ok(Math.hypot(hit.x-p.x,hit.y-p.y,hit.z-p.z)<1e-5,JSON.stringify({hit,expected:p}));assert.ok(ray.ray.distanceToPoint(p)<1e-5);});

import {partitionNativePublication} from '../js/renderer/native-cad-scene-publication.js';
test('R22 classification reuse only within identical primitive collection and revision',()=>{const rows=Array.from({length:300},(_,i)=>({id:'p'+i,sourceEntityId:'e'+i,type:'line',start:{x:i,y:0,z:0},end:{x:i+1,y:0,z:0}})),model={primitives:rows,sourceDocument:{documentId:'real-native-projection',revision:1}};const a=partitionNativePublication(model);assert.equal(a.lines.length,300);assert.equal(partitionNativePublication(model),a);assert.notEqual(partitionNativePublication({...model,sourceDocument:{...model.sourceDocument,revision:2}}),a);assert.notEqual(partitionNativePublication({...model,primitives:rows.slice()}),a);const dependent={...model,primitives:[...rows,{...rows[0],id:'u',unbounded:true}]};assert.notEqual(partitionNativePublication(dependent),partitionNativePublication(dependent));});

import {CadGridBuilder} from '../js/renderer/cad-grid-builder.js';
test('R23 distant native grid stores relative Float32 coordinates',()=>{for(const coordinate of [0,1e9,-1e9]){const grid=new CadGridBuilder(THREE);grid.update(new THREE.Box3(new THREE.Vector3(coordinate,coordinate,0),new THREE.Vector3(coordinate+100,coordinate+100,0)),'DraftLight',true);assert.ok(grid.group.children.length);for(const mesh of grid.group.children){const a=mesh.geometry.getAttribute('position');assert.ok(Math.abs(mesh.position.x-coordinate)<500);for(let i=0;i<a.count;i++){assert.ok(Math.abs(a.getX(i))<500);assert.ok(Math.abs(a.getY(i))<500);}assert.ok(a.count>0);}grid.destroy();}});

import {nativeCadSceneBounds} from '../js/renderer/native-cad-scene-publication.js';
import {CadNativeLinePages as R26Pages} from '../js/renderer/cad-native-line-pages.js';
test('R26 indexed CAD page bounds equal direct scene after local edit and shrink',()=>{
 const rows=Array.from({length:300},(_,i)=>({id:'p'+i,sourceEntityId:'e'+i,type:'line',start:{x:i,y:0,z:0},end:{x:i+1,y:0,z:0}})),pages=new R26Pages(rows,'DraftLight'),mesh=new THREE.Group(),symbol=new THREE.Group();mesh.add(pages.root);
 try{const r={_cadLinePages:pages,_meshGroup:mesh,_symbolGroup:symbol},check=()=>{const expected=new THREE.Box3().expandByObject(mesh);assert.ok(nativeCadSceneBounds(r).equals(expected));};check();
 const changed={...rows[0],start:{x:-10,y:0,z:0},end:{x:1,y:0,z:0}};assert.ok(pages.reconcileAffected({primitivesByEntityId:new Map([['e0',[changed]]])},['e0']));check();assert.equal(nativeCadSceneBounds(r).min.x,-10);
 assert.ok(pages.reconcileAffected({primitivesByEntityId:new Map([['e0',[rows[0]]]])},['e0']));check();assert.equal(nativeCadSceneBounds(r).min.x,0);assert.ok(pages.rayIndex.stats.refits>0);pages.root.position.x=5;assert.equal(nativeCadSceneBounds(r),null);
 }finally{pages.clear();}
});

import {stationFromRay} from '../js/ui/three-edit-station-pick.js';
test('R26 graphical station is spatial, clamps endpoints and rejects axial ambiguity',()=>{
 const a={x:0,y:0,z:0},b={x:6000,y:0,z:0};
 for(const station of [0,1234.5,2500,6000]){const ray=new THREE.Ray(new THREE.Vector3(0,5,station*.001),new THREE.Vector3(0,-1,0));assert.ok(Math.abs(stationFromRay(THREE,ray,a,b)-station)<1e-8);}
 assert.equal(stationFromRay(THREE,new THREE.Ray(new THREE.Vector3(0,5,-1),new THREE.Vector3(0,-1,0)),a,b),0);
 assert.equal(stationFromRay(THREE,new THREE.Ray(new THREE.Vector3(0,0,-1),new THREE.Vector3(0,0,1)),a,b),null);
 assert.equal(stationFromRay(THREE,new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(1,0,0)),a,a),null);
});

test('R26 configurable larger native GPU pages preserve exact selection, sparse write and bounds',()=>{const rows=Array.from({length:2048},(_,i)=>({id:'p'+i,sourceEntityId:'e'+i,type:'line',start:{x:i*2,y:0,z:0},end:{x:i*2+1,y:0,z:0}})),pages=new R26Pages(rows,'DraftLight',1024);try{assert.equal(pages.pages.size,2);assert.equal(pages.entries.size,2048);for(const page of pages.pages){assert.equal(page.mesh.geometry.getAttribute('position').version,1);assert.equal(page.mesh.geometry.getAttribute('color').version,1);assert.equal(page.mesh.geometry.drawRange.count,2048);}assert.equal(pages.select(['e1023']),1);const e=pages.entries.get('p1023');assert.equal(e.slot,1023);const changed={...rows[1023],start:{x:2046,y:0,z:5},end:{x:2047,y:0,z:5}};assert.ok(pages.reconcileAffected({primitivesByEntityId:new Map([['e1023',[changed]]])},['e1023']));assert.equal(pages.publicationStats.lastTouched,1);assert.equal(pages.bounds().max.z,5);assert.equal(pages.hit({object:e.page.mesh,index:e.slot*2}).comp.sourceEntityId,'e1023');assert.ok(pages.reconcileAffected({primitivesByEntityId:new Map([['e1023',[rows[1023]]]])},['e1023']));assert.equal(pages.bounds().max.z,0);}finally{pages.clear();}});

import {measureRenderedProfile} from '../js/ui/physical-profile-witness.js';
import {buildSupportPlate as buildWitnessPlate} from '../geometry/support-plate-mesh.js';
test('R26 rendered support dimensions preserve explicit and legacy rotated frames',()=>{
 for(const frame of [{supportPlateAzimuthDeg:37},{supportPlateNormal:{x:1,y:0,z:0},supportPlateLengthDirection:{x:0,y:1,z:0}}]){
  const c={id:'witness-plate',type:'SUPPORT',attributes:{},geometry:{origin:{x:500000,y:-400000,z:300000},supportProfile:'RECTANGULAR_PLATE',supportPlateLengthMm:210,supportPlateWidthMm:107,supportPlateThicknessMm:13,supportPlateOffsetMm:8,...frame}},mesh=buildWitnessPlate(c,'DraftLight');assert.ok(mesh);try{const actual=measureRenderedProfile(THREE,mesh,c);assert.ok(actual.vertices>0);for(const [k,v] of Object.entries({lengthMm:210,widthMm:107,thicknessMm:13}))assert.ok(Math.abs(actual[k]-v)<1e-4,k+' '+actual[k]);}finally{mesh.geometry.dispose();mesh.material.dispose();}
 }
});
