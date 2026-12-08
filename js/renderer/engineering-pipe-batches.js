import {EngineeringPageRayIndex,hasIdentityWorld} from './engineering-page-ray-index.js';
import {upload} from './buffer-update-ranges.js';
import {PipeOverviewChunks} from './engineering-pipe-overview.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
import {insulationComponent} from './engineering-insulation.js';
import {pipeShapeKey,unitPipeGeometry} from '../../geometry/hollow-pipe-geometry.js';
import {componentOutsideDiameter} from '../../core/engineering/physical-dimensions.js';
import * as THREE from 'three';
import {toThree,SCALE} from '../../geometry/pipe-geometry.js';
import {setUserData,themeColor,minBore} from '../vendor/buildDraftingScene.js';
import {buildHeatmapRange,componentHeatmapColor} from '../../geometry/component-heatmap.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const radius=c=>(componentOutsideDiameter(c)??minBore(c.geometry.bore))*SCALE/2;
export function canBatchPipe(c){
 return c?.type==='PIPE'&&c.attributes?.SOURCE==='route-engine'&&finite(c.geometry?.ep1)&&finite(c.geometry?.ep2)&&Math.hypot(c.geometry.ep2.x-c.geometry.ep1.x,c.geometry.ep2.y-c.geometry.ep1.y,c.geometry.ep2.z-c.geometry.ep1.z)>=1;
}
export function pipeInstanceMatrix(c,origin=new THREE.Vector3()){
 const a=toThree(c.geometry.ep1),b=toThree(c.geometry.ep2),dir=b.clone().sub(a),length=dir.length(),r=radius(c);
 return new THREE.Matrix4().compose(a.addScaledVector(dir,.5).sub(origin),new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize()),new THREE.Vector3(r,length,r));
}

export class EngineeringPipeBatches{
 constructor(group,{capacity=512,cellSize=20,theme='NavisDark',showInsulation=false,insulationOpacity=.35,jacket=false,overviewThresholdPx=1,farThresholdPx=3,overviewRadialSegments=4,overviewMode=1,overviewCompact=false,overviewCapacity=RUNTIME_SETTINGS.pipeOverviewCapacity.initial,overviewCellSize=RUNTIME_SETTINGS.pipeOverviewCellMm.initial/1000}={}){
  this.group=group;this.rayIndex=new EngineeringPageRayIndex();this.capacity=capacity;this.cellSize=cellSize;this.theme=theme;this.pages=new Set();this.available=new Map();this.entries=new Map();this.byMesh=new WeakMap();this.selected=new Set();this.hover=null;this.field='none';this.range=null;this.lastLod=0;this.dirty=new Set();this.lodDirty=new Set();this.lodSignature=null;this.lodWork={passes:0,pages:0};this.shapes=new Map();this.jacket=jacket;this.insulationOpacity=insulationOpacity;this.overviewThresholdPx=overviewThresholdPx;this.farThresholdPx=Math.max(farThresholdPx,overviewThresholdPx);this.overviewRadialSegments=overviewRadialSegments;this.overviewMode=overviewMode;this.scratchColor=new THREE.Color();this.overview=new PipeOverviewChunks(group,{capacity:overviewCapacity,cellSize:overviewCellSize,compact:overviewCompact});
  if(showInsulation&&!jacket){this.insulationRoot=new THREE.Group();this.insulationRoot.userData.engineeringInsulationLayer=true;group.add(this.insulationRoot);this.insulation=new EngineeringPipeBatches(this.insulationRoot,{capacity,cellSize,theme,jacket:true,insulationOpacity,overviewThresholdPx,farThresholdPx,overviewRadialSegments,overviewMode:0});}
 }
 get size(){return this.entries.size;}
 resources(c){
  if(!this.material)this.material=new THREE.MeshStandardMaterial({color:0xffffff,...(this.jacket?{transparent:true,opacity:this.insulationOpacity,depthWrite:false}:{})});
  const key=pipeShapeKey(c);let shape=this.shapes.get(key);
  if(!shape){shape={key,users:0,near:unitPipeGeometry(c,16),far:unitPipeGeometry(c,8),overview:null};this.shapes.set(key,shape);}return shape;
 }
 // Subpixel exterior projection is intentionally a render-only LOD, not
 // an engineering wall, solid, contact mesh or export representation.
 overviewGeometry(shape){
  if(!shape.overview){shape.overview=new THREE.CylinderGeometry(1,1,1,this.overviewRadialSegments,1,true);shape.overview.userData.renderOnlyOverview=true;}
  return shape.overview;
 }
 configureRaycast(mesh,shape){
  mesh.raycast=function(raycaster,hits){
   const display=this.geometry;
   try{this.geometry=shape.near;THREE.InstancedMesh.prototype.raycast.call(this,raycaster,hits);}
   finally{this.geometry=display;}
  };
 }
 pageKey(c){const p=toThree(c.geometry.ep1);return [p.x,p.y,p.z].map(v=>Math.floor(v/this.cellSize)).join(',')+'|'+pipeShapeKey(c);}
 page(c){
  // Spatially local origins retain precision for plant-scale coordinates.
  const key=this.pageKey(c),grid=this.cellSize;
  let page=this.available.get(key)?.values().next().value;
  if(page)return page;
  const shape=this.resources(c);
  const allocated=Math.min(32,this.capacity),mesh=new THREE.InstancedMesh(shape.near,this.material,allocated);
  mesh.count=0;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.position.set(...key.split('|')[0].split(',').map(v=>Number(v)*grid));mesh.updateMatrix();mesh.matrixAutoUpdate=false;mesh.userData.engineeringPipeBatch=true;this.configureRaycast(mesh,shape);
  shape.users++;page={key,mesh,shape,items:[],maxRadius:0,allocated};this.group.add(mesh);this.pages.add(page);this.markAvailable(page);this.byMesh.set(mesh,page);
  return page;
 }
 grow(page){
  const old=page.mesh,capacity=Math.min(this.capacity,page.allocated*2);
  if(capacity<=page.allocated)throw Error('Instance page is full');
  const mesh=new THREE.InstancedMesh(old.geometry,this.material,capacity);mesh.count=old.count;mesh.position.copy(old.position);mesh.updateMatrix();mesh.matrixAutoUpdate=false;mesh.userData.engineeringPipeBatch=true;this.configureRaycast(mesh,page.shape);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.instanceMatrix.array.set(old.instanceMatrix.array.subarray(0,old.count*16));mesh.instanceMatrix.needsUpdate=true;
  if(old.instanceColor){mesh.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3);mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);mesh.instanceColor.array.set(old.instanceColor.array.subarray(0,old.count*3));mesh.instanceColor.needsUpdate=true;}
  this.byMesh.delete(old);this.group.remove(old);old.dispose?.();page.mesh=mesh;page.allocated=capacity;this.byMesh.set(mesh,page);this.group.add(mesh);this.dirty.add(page);this.lodDirty.add(page);
 }
 markAvailable(page){if(!this.available.has(page.key))this.available.set(page.key,new Set());this.available.get(page.key).add(page);}
 markFull(page){const pages=this.available.get(page.key);pages?.delete(page);if(!pages?.size)this.available.delete(page.key);}
 baseColor(c){if(this.jacket)return themeColor(this.theme,'generic');return this.field==='none'?themeColor(this.theme,'pipe'):componentHeatmapColor(c,this.field,this.range);}
 color(entry){
  const {page,slot,comp}=entry,hex=this.selected.has(comp.id)?0xf59e0b:this.hover===comp.id?0x38bdf8:this.baseColor(comp);
  const color=this.scratchColor.setHex(hex);page.mesh.setColorAt(slot,color);page.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);upload(page.mesh.instanceColor,slot*3,3);this.overview.writeColor(entry,color);
 }
 write(entry){
  const {page,slot,comp}=entry;
  page.mesh.setMatrixAt(slot,pipeInstanceMatrix(comp,page.mesh.position));upload(page.mesh.instanceMatrix,slot*16,16);
  page.maxRadius=Math.max(page.maxRadius,radius(comp));page.mesh.boundingBox=null;page.mesh.boundingSphere=null;this.dirty.add(page);this.lodDirty.add(page);this.color(entry);this.overview.writePosition(entry);
 }
 syncInsulation(comp){if(!this.insulation)return;const shell=insulationComponent(comp);if(shell){if(!this.insulationRoot.parent)this.group.add(this.insulationRoot);this.insulation.add(shell);if(this.selected.has(comp.id))this.insulation.select([...this.selected]);if(this.hover===comp.id)this.insulation.setHover(comp.id);}else this.insulation.remove(comp.id);}
 add(comp){
  if(!canBatchPipe(comp))return false;
  if(this.entries.has(comp.id))return this.update(comp);
  const page=this.page(comp),slot=page.items.length;if(slot===page.allocated)this.grow(page);const entry={comp,page,slot,handle:null};
  page.items.push(entry);page.mesh.count=page.items.length;this.entries.set(comp.id,entry);
  if(page.items.length===this.capacity)this.markFull(page);
  this.write(entry);if(page.overviewActive)this.overview.add(entry);this.syncInsulation(comp);return true;
 }
 update(comp){
  const entry=this.entries.get(comp.id);if(!entry||!canBatchPipe(comp))return false;
  if(entry.page.key!==this.pageKey(comp)){
   const selected=this.selected.has(comp.id),hover=this.hover===comp.id;this.remove(comp.id);this.add(comp);
   if(selected)this.selected.add(comp.id);if(hover)this.hover=comp.id;this.color(this.entries.get(comp.id));if(this.insulation){this.insulation.select([...this.selected]);this.insulation.setHover(this.hover);}return true;
  }
  entry.comp=comp;this.write(entry);this.syncInsulation(comp);return true;
 }
 remove(id){
  const entry=this.entries.get(id);if(!entry)return false;
  const {page,slot}=entry;this.overview.remove(entry);const last=page.items.pop();
  this.insulation?.remove(id);this.entries.delete(id);this.selected.delete(id);if(this.hover===id)this.hover=null;
  if(last!==entry){page.items[slot]=last;last.slot=slot;this.write(last);}
  page.mesh.count=page.items.length;
  if(!page.items.length){this.group.remove(page.mesh);page.mesh.dispose?.();this.pages.delete(page);this.rayIndex.delete(page);this.markFull(page);this.dirty.delete(page);this.lodDirty.delete(page);this.byMesh.delete(page.mesh);if(--page.shape.users===0){page.shape.near.dispose();page.shape.far.dispose();page.shape.overview?.dispose();this.shapes.delete(page.shape.key);}}
  else{this.markAvailable(page);page.mesh.boundingBox=null;page.mesh.boundingSphere=null;this.dirty.add(page);this.lodDirty.add(page);}
  return true;
 }
 hit(intersection){
  const page=this.byMesh.get(intersection.object),entry=page?.items[intersection.instanceId];
  if(entry)return {comp:entry.comp,mesh:entry.handle||=( {engineeringInstanceId:entry.comp.id,userData:{compId:entry.comp.id}} )};const jacket=this.insulation?.hit(intersection),original=jacket&&this.entries.get(jacket.comp.id);return original?{comp:original.comp,mesh:original.handle||=( {engineeringInstanceId:original.comp.id,userData:{compId:original.comp.id}} )}:null;
 }
 select(ids=[]){
  const old=this.selected;this.selected=new Set(ids.filter(id=>this.entries.has(id)));
  for(const id of new Set([...old,...this.selected])){const e=this.entries.get(id);if(e)this.color(e);}
  this.insulation?.select(ids);return this.selected.size;
 }
 setHover(id){const old=this.hover;this.hover=this.entries.has(id)?id:null;for(const key of new Set([old,this.hover])){const e=this.entries.get(key);if(e)this.color(e);}this.insulation?.setHover(id);return this.hover?1:0;}
 setHeatmap(field,components){this.field=field||'none';this.range=this.field==='none'?null:buildHeatmapRange(components||[],this.field);for(const e of this.entries.values())this.color(e);}
 flushBounds(){this.insulation?.flushBounds();for(const page of this.dirty){
  const display=page.mesh.geometry;
  try{page.mesh.geometry=page.shape.near;page.mesh.computeBoundingSphere();page.mesh.computeBoundingBox();}
  finally{page.mesh.geometry=display;}
  page.maxRadius=0;for(const e of page.items)page.maxRadius=Math.max(page.maxRadius,radius(e.comp));this.rayIndex.set(page,page.mesh.boundingBox.clone().translate(page.mesh.position));
 }this.dirty.clear();this.overview.flush();}
 pickCandidates(raycaster){if(!hasIdentityWorld(this.group))return null;this.flushBounds();return new Set(this.rayIndex.query(raycaster.ray).map(page=>page.mesh));}
 updateLod(camera,height,now=performance.now(),force=false){
  this.insulation?.updateLod(camera,height,now,force);this.flushBounds();if(!camera)return;
  // Orthographic detail depends on projected scale, not pan or orbit. A
  // perspective view depends on distance from each page; rotation alone
  // does not alter that distance. New/edited pages always receive current LOD.
  const signature=camera.isOrthographicCamera?['ortho',camera.top,camera.bottom,camera.zoom,height]:['perspective',camera.fov,camera.zoom,camera.position.x,camera.position.y,camera.position.z,height];
  const changed=force||!this.lodSignature||signature.some((v,i)=>v!==this.lodSignature[i]);
  const pages=changed?this.pages:this.lodDirty;if(!pages.size)return;
  this.lodSignature=signature;this.lastLod=now;this.lodWork.passes++;this.lodWork.pages+=pages.size;
  for(const page of pages){
   const sphere=page.mesh.boundingSphere,center=sphere.center.clone().add(page.mesh.position);
   const span=camera.isOrthographicCamera?(camera.top-camera.bottom)/Math.max(camera.zoom,1e-6):2*Math.max(0.001,camera.position.distanceTo(center)-sphere.radius)*Math.tan((camera.getEffectiveFOV?.()??camera.fov)*Math.PI/360);
   const pixels=2*page.maxRadius*height/Math.max(span,1e-6);
   const overview=this.overviewThresholdPx>0&&pixels<this.overviewThresholdPx;
   if(overview&&this.overviewMode===1&&!this.jacket){
    this.overview.setPage(page,true);page.mesh.visible=false;
   }else{
    this.overview.setPage(page,false);
    page.mesh.visible=true;page.mesh.geometry=overview?this.overviewGeometry(page.shape):pixels<this.farThresholdPx?page.shape.far:page.shape.near;
   }
  }
  this.lodDirty.clear();this.overview.flush();
 }
 // Export normal individual objects with IDs and full-detail geometry.
 // Detached export objects never replace the live instance scene.
 exportGroup(){
  const group=new THREE.Group();
  for(const child of this.group.children)if(child!==this.insulationRoot&&!child.userData?.engineeringPipeOverview&&!this.byMesh.has(child))group.add(child.clone(true));
  const materials=new Map(),geometries=new Map();
  for(const {comp,page} of this.entries.values()){
   const hex=this.baseColor(comp);let material=materials.get(hex);
   if(!material){material=new THREE.MeshStandardMaterial({color:hex});materials.set(hex,material);}
   let geometry=geometries.get(page.shape);if(!geometry){geometry=page.shape.near.clone();geometries.set(page.shape,geometry);}
   const mesh=new THREE.Mesh(geometry,material);mesh.matrixAutoUpdate=false;mesh.matrix.copy(pipeInstanceMatrix(comp));setUserData(mesh,comp);group.add(mesh);
  }
  return {group,dispose:()=>{for(const m of materials.values())m.dispose();for(const g of geometries.values())g.dispose();}};
 }
 clear(){
  this.insulation?.clear();if(this.insulationRoot)this.group.remove(this.insulationRoot);
  this.overview.clear();for(const p of this.pages){this.group.remove(p.mesh);p.mesh.dispose?.();}
  this.rayIndex.clear();this.pages.clear();this.available.clear();this.entries.clear();this.selected.clear();this.hover=null;this.byMesh=new WeakMap();this.dirty.clear();this.lodDirty.clear();this.lodSignature=null;for(const shape of this.shapes.values()){shape.near.dispose();shape.far.dispose();shape.overview?.dispose();}this.shapes.clear();this.material?.dispose();this.material=null;
 }
}
