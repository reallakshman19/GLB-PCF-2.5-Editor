import {changedSelection} from './engineering-selection-delta.js';
import {EngineeringPageRayIndex,hasIdentityWorld} from './engineering-page-ray-index.js';
import {upload} from './buffer-update-ranges.js';
import * as THREE from 'three';
import {toThree} from '../../geometry/pipe-geometry.js';
import {canBatchPipe} from './engineering-pipe-batches.js';
import {draftPipeGeometry,draftPipePalette,buildDraft2dPipe} from '../../domains/piping/draft2d-renderer.js';
import {stickPipePalette,buildLineStick} from '../../domains/piping/line-diagram-symbols.js';

const makeAttribute=(n,size)=>new THREE.BufferAttribute(new Float32Array(n*size),size).setUsage(THREE.DynamicDrawUsage);
export class EngineeringLineBatches{
 constructor(group,profile,{capacity=256,cellSize=20,theme='NavisDark'}={}){
  this.group=group;this.rayIndex=new EngineeringPageRayIndex();this.profile=profile;this.capacity=capacity;this.cellSize=cellSize;this.theme=theme;this.pages=new Set();this.available=new Map();this.entries=new Map();this.byMesh=new WeakMap();this.selected=new Set();this.hover=null;this.dirty=new Set();this.field='none';this.scratchColor=new THREE.Color();
 }
 get size(){return this.entries.size;}
 key(c){const p=toThree(c.geometry.ep1);return [p.x,p.y,p.z].map(v=>Math.floor(v/this.cellSize)).join(',');}
 resources(){
  if(this.edgeMaterial)return;
  this.edgeMaterial=new THREE.LineBasicMaterial({vertexColors:true,depthTest:true,depthWrite:false});
  if(this.profile==='draft2d')this.dashMaterial=new THREE.LineDashedMaterial({vertexColors:true,depthTest:true,depthWrite:false,dashSize:.12,gapSize:.06});
 }
 markAvailable(p){if(!this.available.has(p.key))this.available.set(p.key,new Set());this.available.get(p.key).add(p);}
 markFull(p){const set=this.available.get(p.key);set?.delete(p);if(!set?.size)this.available.delete(p.key);}
 createLayer(p,vertices,material,dashed=false){
  const g=new THREE.BufferGeometry();g.setAttribute('position',makeAttribute(p.allocated*vertices,3));g.setAttribute('color',makeAttribute(p.allocated*vertices,3));
  if(dashed)g.setAttribute('lineDistance',makeAttribute(p.allocated*vertices,1));
  g.setDrawRange(0,0);const mesh=new THREE.LineSegments(g,material);mesh.position.copy(p.origin);mesh.updateMatrix();mesh.matrixAutoUpdate=false;
  mesh.userData.engineeringPipeBatch=true;this.group.add(mesh);const layer={mesh,vertices,dashed};
  this.byMesh.set(mesh,{page:p,layer});return layer;
 }
 makePage(c){
  const key=this.key(c),old=this.available.get(key)?.values().next().value;if(old)return old;
  this.resources();const p={key,origin:new THREE.Vector3(...key.split(',').map(v=>Number(v)*this.cellSize)),items:[],allocated:Math.min(16,this.capacity),layers:[]};
  p.layers.push(this.createLayer(p,this.profile==='draft2d'?8:2,this.edgeMaterial));
  if(this.dashMaterial)p.layers.push(this.createLayer(p,2,this.dashMaterial,true));
  this.pages.add(p);this.markAvailable(p);return p;
 }
 grow(p){
  const old=p.layers;p.allocated=Math.min(this.capacity,p.allocated*2);
  p.layers=old.map(layer=>{
   const next=this.createLayer(p,layer.vertices,layer.mesh.material,layer.dashed);
   for(const name of Object.keys(layer.mesh.geometry.attributes)){const a=layer.mesh.geometry.getAttribute(name),b=next.mesh.geometry.getAttribute(name);b.array.set(a.array.subarray(0,p.items.length*layer.vertices*a.itemSize));b.needsUpdate=true;}
   this.byMesh.delete(layer.mesh);this.group.remove(layer.mesh);layer.mesh.geometry.dispose();return next;
  });
  this.dirty.add(p);
 }
 setRanges(p){for(const l of p.layers)l.mesh.geometry.setDrawRange(0,p.items.length*l.vertices);}
 write(e){
  const {comp,page:p,slot}=e,a=toThree(comp.geometry.ep1),b=toThree(comp.geometry.ep2);
  let rows=[[a,b]];
  if(this.profile==='draft2d'){const {a1,a2,b1,b2}=draftPipeGeometry(comp,a,b).edges;rows=[[a1,a2,b1,b2,a1,b1,a2,b2],[a,b]];}
  for(let i=0;i<p.layers.length;i++){
   const l=p.layers[i],g=l.mesh.geometry,attr=g.getAttribute('position'),offset=slot*l.vertices;
   rows[i].forEach((v,j)=>attr.setXYZ(offset+j,v.x-p.origin.x,v.y-p.origin.y,v.z-p.origin.z));upload(attr,offset*3,l.vertices*3);
   if(l.dashed){const d=g.getAttribute('lineDistance');d.setX(offset,0);d.setX(offset+1,a.distanceTo(b));upload(d,offset,2);}
  }
  this.color(e);this.dirty.add(p);
 }
 color(e){
  const {comp,page:p,slot}=e,pal=this.profile==='draft2d'?draftPipePalette(this.theme):stickPipePalette(this.theme);
  const selected=this.selected.has(comp.id)?0xf59e0b:this.hover===comp.id?0x38bdf8:null;
  for(const l of p.layers){const color=this.scratchColor.setHex(selected??(l.dashed?pal.centerline:pal.pipeEdge??pal.pipe)),a=l.mesh.geometry.getAttribute('color'),offset=slot*l.vertices;for(let j=0;j<l.vertices;j++)a.setXYZ(offset+j,color.r,color.g,color.b);upload(a,offset*3,l.vertices*3);}
 }
 add(comp){
  if(!canBatchPipe(comp))return false;if(this.entries.has(comp.id))return this.update(comp);
  const p=this.makePage(comp),slot=p.items.length;if(slot===p.allocated)this.grow(p);
  const e={comp,page:p,slot,handle:null};p.items.push(e);this.entries.set(comp.id,e);
  if(p.items.length===this.capacity)this.markFull(p);
  this.setRanges(p);this.write(e);return true;
 }
 update(comp){
  const e=this.entries.get(comp.id);if(!e||!canBatchPipe(comp))return false;
  if(e.page.key!==this.key(comp)){const selected=this.selected.has(comp.id),hover=this.hover===comp.id;this.remove(comp.id);this.add(comp);if(selected)this.selected.add(comp.id);if(hover)this.hover=comp.id;this.color(this.entries.get(comp.id));return true;}
  e.comp=comp;this.write(e);return true;
 }
 remove(id){
  const e=this.entries.get(id);if(!e)return false;
  const p=e.page,last=p.items.pop();this.entries.delete(id);this.selected.delete(id);if(this.hover===id)this.hover=null;
  if(last!==e){p.items[e.slot]=last;last.slot=e.slot;this.write(last);}
  if(!p.items.length){for(const l of p.layers){this.byMesh.delete(l.mesh);this.group.remove(l.mesh);l.mesh.geometry.dispose();}this.pages.delete(p);this.rayIndex.delete(p);this.markFull(p);this.dirty.delete(p);}
  else{this.markAvailable(p);this.setRanges(p);this.dirty.add(p);}
  return true;
 }
 flushBounds(){
  // BufferGeometry.computeBoundingBox would include unused capacity. Limit
  // bounding geometry to active vertices, then conservatively bound raycasts.
  for(const p of this.dirty){const bounds=new THREE.Box3();for(const l of p.layers){
   const g=l.mesh.geometry,a=g.getAttribute('position'),box=new THREE.Box3(),v=new THREE.Vector3();
   for(let i=0;i<p.items.length*l.vertices;i++)box.expandByPoint(v.fromBufferAttribute(a,i));
   g.boundingBox=box;g.boundingSphere=box.getBoundingSphere(new THREE.Sphere());bounds.union(box);
  }this.rayIndex.set(p,bounds.translate(p.origin));}
  this.dirty.clear();
 }
 pickCandidates(raycaster){if(!hasIdentityWorld(this.group))return null;this.flushBounds();return new Set(this.rayIndex.query(raycaster.ray,raycaster.params.Line.threshold).flatMap(page=>page.layers.map(l=>l.mesh)));}
 updateLod(){this.flushBounds();}
 hit(intersection){
  const hit=this.byMesh.get(intersection.object);if(!hit||!Number.isInteger(intersection.index))return null;
  const slot=Math.floor(intersection.index/hit.layer.vertices),e=hit.page.items[slot];return e?{comp:e.comp,mesh:e.handle||=({engineeringInstanceId:e.comp.id,userData:{compId:e.comp.id}})}:null;
 }
 select(ids=[]){const previous=this.selected;this.selected=new Set(ids.filter(id=>this.entries.has(id)));for(const id of changedSelection(previous,this.selected)){const e=this.entries.get(id);if(e)this.color(e);}return this.selected.size;}
 setHover(id){const old=this.hover;this.hover=this.entries.has(id)?id:null;if(old===this.hover)return this.hover?1:0;for(const key of new Set([old,this.hover])){const e=this.entries.get(key);if(e)this.color(e);}return this.hover?1:0;}
 // Existing 2D lines were not colored by the mesh-only heatmap.
 setHeatmap(field){this.field=field||'none';}
 exportGroup(){
  const group=new THREE.Group(),owned=[];
  for(const c of this.group.children)if(!this.byMesh.has(c))group.add(c.clone(true));
  for(const e of this.entries.values()){const obj=this.profile==='draft2d'?buildDraft2dPipe(e.comp,this.theme):buildLineStick(e.comp,this.theme);group.add(obj);owned.push(obj);}
  return {group,dispose:()=>{for(const root of owned)root.traverse(n=>{n.geometry?.dispose?.();n.material?.dispose?.();});}};
 }
 clear(){
  for(const p of this.pages)for(const l of p.layers){this.group.remove(l.mesh);l.mesh.geometry.dispose();}
  this.rayIndex.clear();this.pages.clear();this.available.clear();this.entries.clear();this.selected.clear();this.hover=null;this.byMesh=new WeakMap();this.dirty.clear();this.edgeMaterial?.dispose();this.dashMaterial?.dispose();this.edgeMaterial=this.dashMaterial=null;
 }
}
