import * as THREE from 'three';
import {upload} from './buffer-update-ranges.js';
import {retainFittingGeometry,releaseFittingGeometry} from './fitting-shape-ownership.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';

// Detailed rendering uses the actual worker wall geometry, not an envelope.
// Original occurrence meshes retain exact raycast, identity and export. They
// are moved to the existing physical-picking layer while instanced.
export class FittingDetailInstances{
 constructor(scene,detailLayer){
  this.scene=scene;this.detailLayer=detailLayer;this.pages=new Set();this.entries=new Map();this.available=new Map();this.dirty=new Set();this.capacity=0;this.cellSize=0;
  this.material=null;this.stats={allocations:0,matrixWrites:0,colorWrites:0};
  this.matrix=new THREE.Matrix4();this.position=new THREE.Vector3();
 }
 configure(policy={}){
  const capacity=policy.fittingInstanceCapacity??RUNTIME_SETTINGS.fittingInstanceCapacity.initial,cellSize=(policy.fittingInstanceCellMm??RUNTIME_SETTINGS.fittingInstanceCellMm.initial)/1000;
  if(capacity!==this.capacity||cellSize!==this.cellSize){this.clear();this.capacity=capacity;this.cellSize=cellSize;}
 }
 key(mesh){
  this.position.setFromMatrixPosition(mesh.matrixWorld);
  return mesh.geometry.uuid+'|'+this.position.toArray().map(v=>Math.floor(v/this.cellSize)).join(',');
 }
 availablePage(page){
  if(!this.available.has(page.key))this.available.set(page.key,new Set());this.available.get(page.key).add(page);
 }
 full(page){const set=this.available.get(page.key);set?.delete(page);if(!set?.size)this.available.delete(page.key);}
 makeMesh(geometry,capacity,origin){
  this.material||=new THREE.MeshStandardMaterial({color:0xffffff});
  const mesh=new THREE.InstancedMesh(geometry,this.material,capacity);mesh.count=0;mesh.position.copy(origin);mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.userData.engineeringFittingInstances=true;mesh.raycast=()=>{};this.scene.add(mesh);this.stats.allocations++;return mesh;
 }
 page(source,key){
  const available=this.available.get(key)?.values().next().value;if(available)return available;
  const origin=new THREE.Vector3(...key.split('|')[1].split(',').map(v=>Number(v)*this.cellSize)),allocated=Math.min(16,this.capacity);
  retainFittingGeometry(source.geometry);const mesh=this.makeMesh(source.geometry,allocated,origin),page={key,mesh,allocated,items:[]};
  this.pages.add(page);this.availablePage(page);return page;
 }
 grow(page){
  const old=page.mesh,allocated=Math.min(this.capacity,page.allocated*2),mesh=this.makeMesh(old.geometry,allocated,old.position);mesh.count=old.count;
  mesh.instanceMatrix.array.set(old.instanceMatrix.array.subarray(0,old.count*16));mesh.instanceMatrix.needsUpdate=true;
  if(old.instanceColor){mesh.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(allocated*3),3);mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);mesh.instanceColor.array.set(old.instanceColor.array.subarray(0,old.count*3));mesh.instanceColor.needsUpdate=true;}
  this.scene.remove(old);old.dispose();page.mesh=mesh;page.allocated=allocated;this.dirty.add(page);
 }
 write(entry,force=false){
  const {page,source,slot}=entry,mesh=page.mesh;
  this.matrix.copy(source.matrixWorld);this.matrix.elements[12]-=mesh.position.x;this.matrix.elements[13]-=mesh.position.y;this.matrix.elements[14]-=mesh.position.z;
  if(force||!entry.matrix?.equals(this.matrix)){entry.matrix ||=new THREE.Matrix4();entry.matrix.copy(this.matrix);mesh.setMatrixAt(slot,this.matrix);upload(mesh.instanceMatrix,slot*16,16);this.dirty.add(page);this.stats.matrixWrites++;}
  const color=source.material.color;
  if(force||!entry.color?.equals(color)){entry.color ||=new THREE.Color();entry.color.copy(color);mesh.setColorAt(slot,color);mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);upload(mesh.instanceColor,slot*3,3);this.stats.colorWrites++;}
 }
 update(id,source,eligible){
  const old=this.entries.get(id);
  // Only production worker-owned, simple standard materials are admitted
  // to this display optimization; all other physical roots render normally.
  const m=source?.material;
  if(!eligible||!source?.isMesh||source.userData.engineeringGeometrySource!=='worker'||!source.geometry?.userData?.physicalWall||!source.visible||source.children.length||!m?.isMeshStandardMaterial||m.transparent||m.opacity!==1||m.map||m.alphaMap||m.emissive.getHex()!==0||(!old&&source.layers.mask!==1)){this.remove(id);return;}
  source.updateWorldMatrix(true,false);const key=this.key(source);
  if(old&&old.source===source&&old.page.key===key){this.write(old);return;}
  this.remove(id);const page=this.page(source,key),slot=page.items.length;if(slot===page.allocated)this.grow(page);
  const entry={id,source,page,slot,mask:source.layers.mask};page.items.push(entry);page.mesh.count=page.items.length;this.entries.set(id,entry);
  if(page.items.length===this.capacity)this.full(page);
  this.write(entry,true);source.layers.set(this.detailLayer);
 }
 remove(id){
  const entry=this.entries.get(id);if(!entry)return;
  const {page,slot,source,mask}=entry,last=page.items.pop();source.layers.mask=mask;this.entries.delete(id);
  if(last!==entry){page.items[slot]=last;last.slot=slot;this.write(last,true);}
  page.mesh.count=page.items.length;
  if(!page.items.length){this.full(page);this.pages.delete(page);this.dirty.delete(page);this.scene.remove(page.mesh);page.mesh.dispose();releaseFittingGeometry(page.mesh.geometry);}
  else{this.availablePage(page);this.dirty.add(page);}
 }
 flush(){for(const page of this.dirty){page.mesh.computeBoundingBox();page.mesh.computeBoundingSphere();}this.dirty.clear();}
 clear(){for(const id of [...this.entries.keys()])this.remove(id);this.material?.dispose();this.material=null;}
}
