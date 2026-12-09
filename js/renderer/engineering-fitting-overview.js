import * as THREE from 'three';
import {FittingDetailInstances} from './engineering-fitting-instances.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
import {insulationSolid} from './engineering-insulation-solid.js';
import {EngineeringPageRayIndex} from './engineering-page-ray-index.js';
import {FittingLodRevision} from './fitting-lod-revision.js';
import {upload} from './buffer-update-ranges.js';
// Render-only layer. The physical objects retain their geometry, world
// transforms, identities and original visibility for export and ray picking.
export const FITTING_DETAIL_LAYER=28;
const types=new Set(['ELBOW','BEND','TEE','EQUAL-TEE','REDUCING-TEE','FLANGE','BLIND-FLANGE','VALVE','CHECK-VALVE','CONTROL-VALVE','SAFETY-VALVE','REDUCER','CONCENTRIC-REDUCER','ECCENTRIC-REDUCER','SUPPORT']);
export class FittingOverview{
 constructor(scene){
  this.scene=scene;this.instances=new FittingDetailInstances(scene,FITTING_DETAIL_LAYER);this.entries=new Map();this.points=null;this.dirty=true;this.visibleCount=0;
  this.active=[];this.dirtySlots=new Set();this.capacity=0;this.lodRevision=new FittingLodRevision();this.lodDirty=new Set();this.pickIndex=new EngineeringPageRayIndex();this.pickRoots=new WeakSet();
  this.stats={boundsMs:0,bufferAllocations:0,pointWrites:0,passes:0,lodScanned:0,lodSkipped:0};
 }
 add(comp,mesh,symbol,policy={}){
  if(!types.has(comp.type)||!mesh&&!symbol)return;
  this.remove(comp.id);
  const started=performance.now(),roots=[mesh,symbol].filter(Boolean),box=new THREE.Box3();
  // Independent display-only jacket. Never insert into the metal/export
  // group; detached analysis and export rebuild exactly one physical jacket.
  let jacket=null;
  if(policy.showPipeInsulation===1&&Number(comp.attributes?.['INSULATION-THICKNESS'])>0){
   const solid=insulationSolid(comp,policy);
   if(solid){jacket=new THREE.Mesh(solid.geometry,new THREE.MeshStandardMaterial({color:0xb6bcc4,transparent:true,opacity:(policy.insulationOpacityPercent??RUNTIME_SETTINGS.insulationOpacityPercent.initial)/100,depthWrite:false}));jacket.matrixAutoUpdate=false;jacket.matrix.copy(solid.matrix);jacket.userData={engineeringFittingJacket:true,insulationOwnerId:comp.id};jacket.raycast=()=>{};this.scene.add(jacket);roots.push(jacket);}
  }
  for(const root of roots){root.updateWorldMatrix(true,false);box.expandByObject(root);}
  this.stats.boundsMs+=performance.now()-started;
  if(box.isEmpty()){this.disposeJacket(jacket);return;}
  const sphere=box.getBoundingSphere(new THREE.Sphere());
  if(!Number.isFinite(sphere.radius)||sphere.radius<=0){this.disposeJacket(jacket);return;}
  const color=new THREE.Color(0x8899aa);let found=false;
  for(const root of roots)root.traverse(node=>{const m=Array.isArray(node.material)?node.material[0]:node.material;if(!found&&m?.color){color.copy(m.color);found=true;}});
  const entry={roots,mesh,jacket,sphere,color,overview:false,slot:-1,originalMasks:new Map()};this.entries.set(comp.id,entry);this.pickIndex.set(entry,box);for(const root of roots)this.pickRoots.add(root);this.lodDirty.add(comp.id);this.dirty=true;
 }
 setOverview(entry,active){
  if(entry.overview===active)return false;
  if(active){
   for(const root of entry.roots)root.traverse(node=>{entry.originalMasks.set(node,node.layers.mask);node.layers.set(FITTING_DETAIL_LAYER);});
   entry.slot=this.active.length;this.active.push(entry);this.dirtySlots.add(entry.slot);
  }else{
   for(const [node,mask] of entry.originalMasks)node.layers.mask=mask;entry.originalMasks.clear();
   const slot=entry.slot,last=this.active.pop();
   if(last!==entry){this.active[slot]=last;last.slot=slot;this.dirtySlots.add(slot);}
   entry.slot=-1;
  }
  entry.overview=active;this.dirty=true;return true;
 }
 refreshColors(){for(const [id,e] of this.entries){this.lodDirty.add(id);let found=false;for(const root of e.roots)root.traverse(node=>{const m=Array.isArray(node.material)?node.material[0]:node.material;if(!found&&m?.color){if(!e.color.equals(m.color)){e.color.copy(m.color);if(e.overview){this.dirtySlots.add(e.slot);this.dirty=true;}}found=true;}});}}
 disposeJacket(jacket){if(jacket){this.scene.remove(jacket);jacket.geometry.dispose();jacket.material.dispose();}}
 remove(id){this.instances.remove(id);const e=this.entries.get(id);if(!e)return;this.setOverview(e,false);this.disposeJacket(e.jacket);this.pickIndex.delete(e);for(const root of e.roots)this.pickRoots.delete(root);this.entries.delete(id);this.lodDirty.delete(id);this.dirty=true;}
 pickCandidates(ray,padding=0){return new Set(this.pickIndex.query(ray,padding).flatMap(e=>e.roots));}
 update(camera,height,{threshold=2,enabled=true,isProtected=()=>false,protectedIds=null,policy={}}={}){
  if(!camera||!height)return;
  const ids=this.lodRevision.update(camera,height,{threshold,enabled,policy,protectedIds},this.lodDirty,this.entries),scale=Math.abs(camera.projectionMatrix.elements[5])*height/2,center=new THREE.Vector3();
  this.stats.passes++;this.instances.configure(policy);let scanned=0;
  for(const id of ids){const e=this.entries.get(id);if(!e)continue;scanned++;
   let small=false;
   if(enabled&&threshold>0&&!isProtected(id)&&e.roots.some(r=>r.visible)){
    center.copy(e.sphere.center).applyMatrix4(camera.matrixWorldInverse);
    const denominator=camera.isPerspectiveCamera?Math.max(0,-center.z-e.sphere.radius):1;
    small=denominator>0&&2*e.sphere.radius*scale/denominator<threshold;
   }
   if(small)this.instances.remove(id);
   this.setOverview(e,small);
   this.instances.update(id,e.mesh,enabled&&!small&&!isProtected(id)&&(policy.fittingDetailInstancing??RUNTIME_SETTINGS.fittingDetailInstancing.initial)===1);
  }
  this.stats.lodScanned+=scanned;if(!scanned)this.stats.lodSkipped++;this.lodDirty.clear();this.instances.flush();
  if(this.dirty)this.publishPoints();
 }
 disposePoints(){
  if(this.points){this.scene.remove(this.points);this.points.geometry.dispose();this.points.material.dispose();this.points=null;}
  this.capacity=0;
 }
 publishPoints(){
  const count=this.active.length;this.visibleCount=count;this.dirty=false;
  if(!count){this.disposePoints();this.dirtySlots.clear();return;}
  // Dense display-only point slots: retain buffers when visibility or an
  // occurrence changes. Unused slots are excluded by drawRange, not drawn.
  if(!this.points||count>this.capacity){
   this.disposePoints();this.capacity=2**Math.ceil(Math.log2(count));
   const geometry=new THREE.BufferGeometry();
   for(const key of ['position','color'])geometry.setAttribute(key,new THREE.BufferAttribute(new Float32Array(this.capacity*3),3).setUsage(THREE.DynamicDrawUsage));
   const material=new THREE.PointsMaterial({size:2.5,sizeAttenuation:false,vertexColors:true});
   const points=this.points=new THREE.Points(geometry,material);
   points.userData.engineeringFittingOverview=true;points.raycast=()=>{};points.frustumCulled=false;this.scene.add(points);
   this.stats.bufferAllocations++;
   this.dirtySlots.clear();for(let i=0;i<count;i++)this.dirtySlots.add(i);
  }
  const g=this.points.geometry,p=g.getAttribute('position'),c=g.getAttribute('color');
  for(const i of [...this.dirtySlots].sort((a,b)=>a-b)){
   if(i>=count)continue;const e=this.active[i];e.sphere.center.toArray(p.array,i*3);e.color.toArray(c.array,i*3);
   upload(p,i*3,3);upload(c,i*3,3);this.stats.pointWrites++;
  }
  g.setDrawRange(0,count);this.dirtySlots.clear();
 }
 clear(){this.instances.clear();for(const e of this.entries.values()){this.setOverview(e,false);this.disposeJacket(e.jacket);}this.entries.clear();this.active.length=0;this.dirtySlots.clear();this.disposePoints();this.visibleCount=0;this.dirty=true;this.lodDirty.clear();this.lodRevision.clear();this.pickIndex.clear();this.pickRoots=new WeakSet();}
}
