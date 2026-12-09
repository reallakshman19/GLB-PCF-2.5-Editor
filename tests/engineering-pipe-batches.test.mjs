import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {EngineeringPipeBatches,pipeInstanceMatrix} from '../js/renderer/engineering-pipe-batches.js';
const pipe=(id,x,z=0,bore=150)=>({id,type:'PIPE',attributes:{SOURCE:'route-engine'},geometry:{ep1:{x,y:0,z},ep2:{x:x+1000,y:0,z},bore}});
test('chunked solid pipe batches preserve selection, partial matrix updates and export identities',()=>{
 const group=new THREE.Group(),b=new EngineeringPipeBatches(group,{capacity:4});
 try{
 const pipes=Array.from({length:9},(_,i)=>pipe('p'+i,i*1000));
 for(const c of pipes)assert.equal(b.add(c),true);
 assert.equal(group.children.length,3);assert.equal(b.size,9);
 const entry=b.entries.get('p1'),page=entry.page,slot=entry.slot;
 b.update(pipe('p1',1000,500));assert.equal(b.entries.get('p1').page,page);assert.equal(b.entries.get('p1').slot,slot);
 const matrix=new THREE.Matrix4();page.mesh.getMatrixAt(slot,matrix);
 assert.ok(matrix.elements.every((v,i)=>Math.abs(v-pipeInstanceMatrix(pipe('p1',1000,500),page.mesh.position).elements[i])<1e-6));
 assert.equal(b.hit({object:page.mesh,instanceId:slot}).comp.id,'p1');
 b.select(['p1']);const color=new THREE.Color();page.mesh.getColorAt(slot,color);assert.equal(color.getHex(),0xf59e0b);
 b.remove('p0');assert.equal(b.size,8);for(const [id,e] of b.entries)assert.equal(b.hit({object:e.page.mesh,instanceId:e.slot}).comp.id,id);
 b.setHeatmap('OD',pipes);b.flushBounds();assert.ok(page.mesh.boundingBox);
 const exp=b.exportGroup();assert.equal(exp.group.children.length,8);assert.ok(exp.group.children.some(c=>c.userData.compId==='p1'));assert.equal(group.children.length,3);exp.dispose();
 }finally{b.clear();}assert.equal(group.children.length,0);
});
test('LOD lowers radial detail at distant orthographic view and restores near geometry',()=>{
 const group=new THREE.Group(),b=new EngineeringPipeBatches(group,{overviewMode:0});
 try{b.add(pipe('p',0));const cam=new THREE.OrthographicCamera(-100,100,100,-100);b.updateLod(cam,600,200);assert.equal(group.children[0].geometry.parameters.radialSegments,4);cam.zoom=4;b.updateLod(cam,600,300);assert.equal(group.children[0].geometry.parameters.radialSegments,8);cam.zoom=100;b.updateLod(cam,600,400);assert.equal(group.children[0].geometry.parameters.radialSegments,16);}finally{b.clear();}
});

test('large batches use bounded scene objects and maintain raycast instance identity',()=>{
 const root=new THREE.Group(),b=new EngineeringPipeBatches(root);
 try{
 for(let i=0;i<10000;i++)b.add(pipe('p'+i,i*1000));
 b.flushBounds();root.updateMatrixWorld(true);
 assert.equal(b.size,10000);assert.equal(root.children.length,500);
 const ray=new THREE.Raycaster(new THREE.Vector3(0,1,0.5),new THREE.Vector3(0,-1,0));
 const hit=ray.intersectObjects(root.children,false).find(h=>b.hit(h)?.comp.id==='p0');assert.ok(hit);
 const allocated=[...b.pages].reduce((n,p)=>n+p.allocated,0);assert.equal(allocated,16000);
 console.log('R09_INSTANCE '+JSON.stringify({pipes:b.size,pages:root.children.length,capacity:b.capacity,allocated}));
 }finally{b.clear();}
});

test('dense cell grows capacity and moved pipe migrates to a new cell without losing selection',()=>{
 const root=new THREE.Group(),b=new EngineeringPipeBatches(root);
 try{
 for(let i=0;i<70;i++)b.add(pipe('p'+i,i*100));
 assert.equal(root.children.length,1);assert.equal(b.entries.get('p0').page.allocated,128);
 b.select(['p0']);b.update(pipe('p0',30000));assert.equal(root.children.length,2);assert.ok(b.selected.has('p0'));
 assert.equal(b.hit({object:b.entries.get('p0').page.mesh,instanceId:0}).comp.id,'p0');
 }finally{b.clear();}
});

import {unitPipeGeometry} from '../geometry/hollow-pipe-geometry.js';
import {normalizeMasterRow,toVisibleRow} from '../data/masterdb-normalize.js';
test('explicit pipe wall survives catalog roundtrip and shared physical geometry',()=>{
 const row=normalizeMasterRow({id:'r',Component:'PIPE',Size:'150',OdMm:168.3,WallThicknessMm:7.11});
 assert.equal(normalizeMasterRow(toVisibleRow(row)).wallThicknessMm,7.11);
 const p=pipe('hollow',0);Object.assign(p.geometry,{odMm:168.3,wallThicknessMm:7.11});
 const g=unitPipeGeometry(p),a=g.getAttribute('position'),inner=1-2*7.11/168.3;
 try{
  assert.equal(g.userData.physicalWall,true);
  for(let i=0;i<a.count;i++)assert.ok(Math.abs(Math.hypot(a.getX(i),a.getZ(i))-1)<1e-6||Math.abs(Math.hypot(a.getX(i),a.getZ(i))-inner)<1e-6);
  const mesh=new THREE.Mesh(g,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));mesh.updateMatrixWorld(true);
  const ray=new THREE.Raycaster(new THREE.Vector3(0,2,0),new THREE.Vector3(0,-1,0));assert.equal(ray.intersectObject(mesh).length,0);mesh.material.dispose();
  const group=new THREE.Group(),b=new EngineeringPipeBatches(group);
  try{b.add(p);b.add(pipe('unknown',0));assert.equal(b.pages.size,2);const exp=b.exportGroup();assert.ok(exp.group.children.find(x=>x.userData.compId==='hollow').geometry.userData.physicalWall);exp.dispose();
   b.update({...p,geometry:{...p.geometry,wallThicknessMm:10}});assert.equal(b.size,2);assert.equal(b.pages.size,2);
  }finally{b.clear();}
 }finally{g.dispose();}
});

test('unchanged camera recalculates detail only for edited pages; scale changes refresh all',()=>{
 const group=new THREE.Group(),b=new EngineeringPipeBatches(group,{capacity:4});
 try{for(let i=0;i<100;i++)b.add(pipe('p'+i,i*1000));const cam=new THREE.OrthographicCamera(-100,100,100,-100);
 b.updateLod(cam,600);const pages=b.pages.size,initial=b.lodWork.pages;assert.equal(initial,pages);
 b.updateLod(cam,600);assert.equal(b.lodWork.pages,initial);
 b.update(pipe('p1',1000,500));b.updateLod(cam,600);assert.equal(b.lodWork.pages,initial+1);
 cam.position.x+=100;b.updateLod(cam,600);assert.equal(b.lodWork.pages,initial+1);
 cam.zoom=100;b.updateLod(cam,600);assert.equal(b.lodWork.pages,initial+1+pages);
 }finally{b.clear();}
});

import {heatmapValue,buildHeatmapRange as irRange} from '../geometry/component-heatmap.js';
test('IR OD heatmap separates nominal bore from actual diameter',()=>{
 const a={geometry:{bore:150,odMm:168.3}},b={geometry:{bore:150,odMm:177.8}},unknown={geometry:{bore:150}};
 assert.deepEqual(irRange([a,b,unknown],'OD'),{min:168.3,max:177.8});assert.equal(heatmapValue(unknown,'OD'),null);assert.equal(heatmapValue(unknown,'bore'),150);
});


test('IR subpixel overview reduces rendered triangles but retains physical picking and full-detail export',()=>{
 const root=new THREE.Group(),b=new EngineeringPipeBatches(root,{overviewMode:0});
 try{
 const c=pipe('wall',0);Object.assign(c.geometry,{odMm:100,wallThicknessMm:5});b.add(c);
 const page=b.entries.get(c.id).page,cam=new THREE.OrthographicCamera(-100,100,100,-100);b.updateLod(cam,600);
 const view=page.mesh.geometry;assert.equal(view.userData.renderOnlyOverview,true);
 assert.ok(view.index.count<page.shape.far.index.count);assert.equal(view.index.count/3,8);
 root.updateMatrixWorld(true);
 const ray=new THREE.Raycaster(new THREE.Vector3(0,1,.5),new THREE.Vector3(0,-1,0));
 const hit=ray.intersectObject(page.mesh).find(h=>b.hit(h)?.comp.id==='wall');assert.ok(hit,'physical pipe must remain pickable in overview');assert.equal(page.mesh.geometry,view);
 const exp=b.exportGroup();assert.equal(exp.group.children[0].geometry.userData.physicalWall,true);assert.equal(exp.group.children[0].geometry.index.count,16*8*3);assert.equal(exp.group.children[0].geometry.index.count,page.shape.near.index.count);exp.dispose();
 cam.zoom=100;b.updateLod(cam,600);assert.equal(page.mesh.geometry,page.shape.near);
 }finally{b.clear();}
});

test('A04 subpixel centerline is render-only and follows physical edit, removal and selection',()=>{
 const root=new THREE.Group(),b=new EngineeringPipeBatches(root,{overviewMode:1,capacity:32});
 try{
 const c=pipe('line',0);Object.assign(c.geometry,{odMm:100,wallThicknessMm:5});b.add(c);
 b.add(pipe('second',1000));const page=b.entries.get(c.id).page,cam=new THREE.OrthographicCamera(-100,100,100,-100);
 b.updateLod(cam,600);assert.equal(page.mesh.visible,false);const entry=b.entries.get(c.id),line=entry.overviewChunk.line;assert.equal(line.visible,true);
 assert.equal(line.geometry.drawRange.count,4);root.updateMatrixWorld(true);
 const ray=new THREE.Raycaster(new THREE.Vector3(0,1,.5),new THREE.Vector3(0,-1,0));
 assert.ok(ray.intersectObjects(root.children).some(h=>b.hit(h)?.comp.id==='line'));
 const out=b.exportGroup();assert.equal(out.group.children.length,2);assert.ok(out.group.children.find(x=>x.userData.compId==='line').geometry.userData.physicalWall);out.dispose();
 const moved={...c,geometry:{...c.geometry,ep2:{x:1000,y:0,z:50}}};b.update(moved);b.select(['line']);b.updateLod(cam,600);
 const attrs=line.geometry.attributes,k=entry.overviewSlot*2;assert.ok(Math.abs(attrs.position.getY(k+1)-.05)<1e-6);assert.equal(new THREE.Color().fromBufferAttribute(attrs.color,k).getHex(),0xf59e0b);
 cam.zoom=100;b.updateLod(cam,600);assert.equal(page.mesh.visible,true);assert.equal(entry.overviewChunk,undefined);assert.ok(!root.children.includes(line));
 b.remove('line');assert.ok(!root.children.includes(line));assert.equal(b.size,1);
 }finally{b.clear();}assert.equal(root.children.length,0);
});
import {upload as markBufferRange} from '../js/renderer/buffer-update-ranges.js';
test('A04 contiguous GPU buffer writes merge while sparse edits retain separate ranges',()=>{
 const attr=new THREE.BufferAttribute(new Float32Array(120),3);
 for(let i=0;i<10;i++)markBufferRange(attr,i*3,3);
 assert.deepEqual(attr.updateRanges,[{start:0,count:30}]);
 markBufferRange(attr,90,3);assert.deepEqual(attr.updateRanges,[{start:0,count:30},{start:90,count:3}]);
});

test('IR grouped centerlines share buffers across wall shapes and physical pages; local deltas preserve identity and bounds',()=>{
 const root=new THREE.Group(),b=new EngineeringPipeBatches(root,{capacity:4,cellSize:20,overviewCapacity:64,overviewCellSize:200});
 try{
  for(let i=0;i<36;i++){const c=pipe('g'+i,1000000+i*1000,0,i%2?100:150);c.geometry.odMm=i%2?114.3:168.3;c.geometry.wallThicknessMm=i%2?6:8;b.add(c);}
  const cam=new THREE.OrthographicCamera(-1000,1000,1000,-1000);b.updateLod(cam,600);
  assert.ok(b.pages.size>4);assert.equal(b.overview.chunks.size,1);
  const chunk=[...b.overview.chunks][0],g=chunk.line.geometry;assert.equal(g.drawRange.count,72);assert.equal(chunk.allocated,64);assert.ok(g.boundingBox.min.z>=0&&g.boundingBox.max.z<=36.001);
  const writes=b.overview.stats.positionWrites;b.updateLod(cam,600);assert.equal(b.overview.stats.positionWrites,writes);
  const entry=b.entries.get('g0');b.select(['g0']);assert.equal(new THREE.Color().fromBufferAttribute(g.attributes.color,entry.overviewSlot*2).getHex(),0xf59e0b);
  b.remove('g1');b.updateLod(cam,600);assert.equal(g.drawRange.count,70);assert.ok(b.overview.stats.positionWrites<=writes+2);
  for(const e of b.entries.values()){
   const pos=new THREE.Vector3().fromBufferAttribute(g.attributes.position,e.overviewSlot*2).add(chunk.line.position);
   assert.ok(Math.abs(pos.z-e.comp.geometry.ep1.x/1000)<1e-5);assert.equal(b.hit({object:e.page.mesh,instanceId:e.slot}).comp.id,e.comp.id);
  }
  const exported=b.exportGroup();assert.equal(exported.group.children.length,35);assert.ok(exported.group.children.every(m=>m.geometry.userData.physicalWall));exported.dispose();
  cam.zoom=1000;b.updateLod(cam,600);assert.equal(b.overview.chunks.size,0);assert.ok([...b.pages].every(p=>p.mesh.visible));
  cam.zoom=1;b.updateLod(cam,600);assert.equal(b.overview.chunks.size,1);
  b.update({...entry.comp,geometry:{...entry.comp.geometry,ep1:{x:1500000,y:0,z:0},ep2:{x:1501000,y:0,z:0}}});b.updateLod(cam,600);
  assert.equal(b.overview.chunks.size,2);assert.ok(b.selected.has('g0'));
 }finally{b.clear();}assert.equal(root.children.length,0);
});

test('F01 exact compact overview merges collinear spans without losing bends, gaps, colors or physical identities',()=>{
 const root=new THREE.Group(),b=new EngineeringPipeBatches(root,{capacity:64,overviewCompact:true,overviewCapacity:128,cellSize:200});
 const cam=new THREE.OrthographicCamera(-1000,1000,1000,-1000);
 const rows=Array.from({length:64},(_,i)=>{const c=pipe('c'+i,i*1000);c.attributes.ROUTE_ID='r';return c;});
 try{
  rows.forEach(c=>b.add(c));b.updateLod(cam,600);
  const chunk=[...b.overview.chunks][0];assert.equal(chunk.line.geometry.drawRange.count,2);assert.equal(b.overview.stats.sourceSegments,64);assert.equal(b.overview.stats.renderedSegments,1);assert.ok(b.overview.stats.allocatedBytes<64*48);
  b.select(['c30']);b.updateLod(cam,600);assert.equal(chunk.line.geometry.drawRange.count,6);assert.equal(new THREE.Color().fromBufferAttribute(chunk.line.geometry.attributes.color,2).getHex(),0xf59e0b);
  b.select([]);b.updateLod(cam,600);assert.equal(chunk.line.geometry.drawRange.count,2);
  const moved={...rows[30],geometry:{...rows[30].geometry,ep2:{x:31000,y:0,z:100}}};b.update(moved);b.updateLod(cam,600);assert.equal(chunk.line.geometry.drawRange.count,6);assert.ok(chunk.line.geometry.boundingBox.max.y>=.099999);
  b.update(rows[30]);b.remove('c30');b.updateLod(cam,600);assert.ok(chunk.line.geometry.drawRange.count>=4);
  for(const e of b.entries.values())assert.equal(b.hit({object:e.page.mesh,instanceId:e.slot}).comp.id,e.comp.id);
  const exp=b.exportGroup();assert.equal(exp.group.children.length,63);exp.dispose();
  cam.zoom=1000;b.updateLod(cam,600);assert.equal(b.overview.chunks.size,0);assert.ok([...b.pages].every(p=>p.mesh.visible));
 }finally{b.clear();}
});

test('F03 live overview policy changes retain complete physical records and exact rendered color boundaries',()=>{
 const root=new THREE.Group(),b=new EngineeringPipeBatches(root,{capacity:64,overviewCompact:true,overviewCapacity:64,cellSize:200}),cam=new THREE.OrthographicCamera(-1000,1000,1000,-1000);
 try{for(let i=0;i<40;i++){const c=pipe('f'+i,i*1000);c.attributes.ROUTE_ID='R';b.add(c);}b.updateLod(cam,600);
  assert.equal(b.entries.get('f3').handle,null);const entry=b.entries.get('f3'),first=b.hit({object:entry.page.mesh,instanceId:entry.slot});assert.equal(b.hit({object:entry.page.mesh,instanceId:entry.slot}).mesh,first.mesh);
  b.overview.setCompact(false);assert.equal(b.overview.stats.renderedSegments,40);assert.equal(b.overview.stats.allocatedBytes,64*48);b.select(['f3']);b.updateLod(cam,600);
  b.overview.setCompact(true);assert.equal(b.overview.stats.renderedSegments,3);assert.equal(b.overview.stats.sourceSegments,40);assert.equal(b.entries.size,40);assert.ok(b.overview.stats.allocatedBytes<64*48);
 }finally{b.clear();}
});

test('F03 packed affine page bounds enclose actual rotated tessellation and preserve ray hits at plant coordinates',()=>{
 const root=new THREE.Group(),b=new EngineeringPipeBatches(root,{capacity:32,cellSize:200,overviewCompact:true}),cam=new THREE.OrthographicCamera(-1000,1000,1000,-1000);
 try{
  const a=pipe('diagonal',1e9);a.geometry.ep2={x:1e9+15000,y:3000,z:-7000};a.geometry.odMm=168.3;a.geometry.wallThicknessMm=7.1;
  const c=pipe('straight',1e9+20000);c.geometry.odMm=168.3;c.geometry.wallThicknessMm=7.1;b.add(a);b.add(c);b.updateLod(cam,600);root.updateMatrixWorld(true);
  const page=b.entries.get('diagonal').page,computed=page.mesh.boundingBox.clone(),sphere=page.mesh.boundingSphere.clone(),display=page.mesh.geometry;
  page.mesh.geometry=page.shape.near;page.mesh.computeBoundingBox();const baseline=page.mesh.boundingBox.clone();page.mesh.geometry=display;page.mesh.boundingBox=computed;page.mesh.boundingSphere=sphere;
  assert.ok(computed.containsBox(baseline));assert.ok(computed.min.distanceTo(baseline.min)<1e-8&&computed.max.distanceTo(baseline.max)<1e-8);
  const mat=new THREE.Matrix4(),v=new THREE.Vector3(),attr=page.shape.near.attributes.position;
  for(let i=0;i<page.items.length;i++){page.mesh.getMatrixAt(i,mat);for(let j=0;j<attr.count;j++){v.fromBufferAttribute(attr,j).applyMatrix4(mat);assert.ok(computed.containsPoint(v));assert.ok(sphere.distanceToPoint(v)<=1e-8);}}
  const ray=new THREE.Raycaster(new THREE.Vector3(0,1,1000020.5),new THREE.Vector3(0,-1,0));assert.ok([...b.pickCandidates(ray)].some(mesh=>ray.intersectObject(mesh).some(h=>b.hit(h)?.comp.id==='straight')));
 }finally{b.clear();}
});
