// Native CAD display projection, not a second mutable document.
// Reuses the existing engineering page BVH and bounded buffer upload policy.
import * as THREE from 'three';
import {EngineeringPageRayIndex,hasIdentityWorld} from './engineering-page-ray-index.js';
import {upload} from './buffer-update-ranges.js';
import {resolveColor} from './cad-scene-builder.js';
import {changedSelection} from './engineering-selection-delta.js';
const CAPACITY=256;
const endpoints=p=>p.points?.length===2?p.points:[p.start,p.end];
const validPoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z??0);
function eligible(p){return p?.type==='line'&&p.id&&p.sourceEntityId&&p.style?.visible!==false&&!p.style?.lineTypePattern?.isDashed&&endpoints(p).every(validPoint)&&(!p.points||p.points.length===2);}
export function partitionCadLines(rows){
 const lines=[],other=[],seen=new Set(),duplicate=new Set();
 for(const p of rows||[]){if(!p?.id)continue;if(seen.has(p.id))duplicate.add(p.id);seen.add(p.id);}
 for(const p of rows||[])(eligible(p)&&!duplicate.has(p.id)?lines:other).push(p);
 return lines.length>CAPACITY?{lines,other}:{lines:[],other:rows||[]};
}
export function canBatchCadLines(rows){return partitionCadLines(rows).lines.length>0;}
const attribute=()=>new THREE.BufferAttribute(new Float32Array(CAPACITY*6),3).setUsage(THREE.DynamicDrawUsage);
const info=p=>({compId:p.sourceEntityId,sourceEntityId:p.sourceEntityId,primitiveId:p.id,type:p.type,layer:p.layer,style:p.style,length:p.length,start:p.start,end:p.end});
export class CadNativeLinePages {
 constructor(rows,theme){
  this.theme=theme;this.root=new THREE.Group();this.root.name='cad-scene-root';this.pages=new Set();this.available=new Set();this.entries=new Map();this.bySource=new Map();this.byMesh=new WeakMap();this.dirty=new Set();this.selected=new Set();this.hover=null;this.rayIndex=new EngineeringPageRayIndex();this.material=new THREE.LineBasicMaterial({vertexColors:true});this.colorScratch=new THREE.Color();
  for(const p of rows)this.add(p);this.flushBounds();
 }
 makePage(p){
  const open=this.available.values().next().value;if(open)return open;
  const origin=new THREE.Vector3(endpoints(p)[0].x,endpoints(p)[0].y,endpoints(p)[0].z??0);
  const g=new THREE.BufferGeometry();g.setAttribute('position',attribute());g.setAttribute('color',attribute());g.setDrawRange(0,0);
  const mesh=new THREE.LineSegments(g,this.material);mesh.position.copy(origin);mesh.updateMatrix();mesh.matrixAutoUpdate=false;mesh.userData.cadLinePage=true;this.root.add(mesh);
  const page={origin,mesh,items:[]};this.byMesh.set(mesh,page);this.pages.add(page);this.available.add(page);return page;
 }
 sourceAdd(e){const id=e.prim.sourceEntityId;let set=this.bySource.get(id);if(!set)this.bySource.set(id,set=new Set());set.add(e);}
 sourceRemove(e){const id=e.prim.sourceEntityId,set=this.bySource.get(id);set?.delete(e);if(!set?.size)this.bySource.delete(id);}
 color(e){const id=e.prim.sourceEntityId,c=this.colorScratch.setHex(this.selected.has(id)?0xf59e0b:this.hover===id?0x38bdf8:resolveColor(e.prim,this.theme)),a=e.page.mesh.geometry.getAttribute('color'),i=e.slot*2;a.setXYZ(i,c.r,c.g,c.b);a.setXYZ(i+1,c.r,c.g,c.b);upload(a,i*3,6);}
 write(e){
  const a=e.page.mesh.geometry.getAttribute('position'),i=e.slot*2,origin=e.page.origin;
  endpoints(e.prim).forEach((p,j)=>a.setXYZ(i+j,p.x-origin.x,p.y-origin.y,(p.z??0)-origin.z));upload(a,i*3,6);this.color(e);this.dirty.add(e.page);
 }
 ranges(page){page.mesh.geometry.setDrawRange(0,page.items.length*2);}
 add(p){const page=this.makePage(p),e={prim:p,comp:info(p),page,slot:page.items.length};page.items.push(e);this.entries.set(p.id,e);this.sourceAdd(e);if(page.items.length===CAPACITY)this.available.delete(page);this.ranges(page);this.write(e);}
 remove(id){
  const e=this.entries.get(id);if(!e)return;this.entries.delete(id);this.sourceRemove(e);const page=e.page,last=page.items.pop();
  if(last!==e){page.items[e.slot]=last;last.slot=e.slot;this.write(last);}
  if(!page.items.length){this.root.remove(page.mesh);page.mesh.geometry.dispose();this.pages.delete(page);this.available.delete(page);this.dirty.delete(page);this.rayIndex.delete(page);this.byMesh.delete(page.mesh);}
  else{this.available.add(page);this.ranges(page);this.dirty.add(page);}
 }
 reconcile(rows){
  const next=new Set();for(const p of rows){next.add(p.id);const e=this.entries.get(p.id);if(!e){this.add(p);continue;}if(e.prim===p)continue;
   if(e.prim.sourceEntityId!==p.sourceEntityId){this.sourceRemove(e);e.prim=p;this.sourceAdd(e);}else e.prim=p;e.comp=info(p);this.write(e);
  }
  for(const id of this.entries.keys())if(!next.has(id))this.remove(id);
  this.select([...this.selected]);if(this.hover&&!this.bySource.has(this.hover))this.hover=null;this.flushBounds();
 }
 flushBounds(){
  for(const p of this.dirty){const g=p.mesh.geometry,a=g.getAttribute('position'),box=new THREE.Box3(),v=new THREE.Vector3();for(let i=0;i<p.items.length*2;i++)box.expandByPoint(v.fromBufferAttribute(a,i));g.boundingBox=box;g.boundingSphere=box.getBoundingSphere(new THREE.Sphere());this.rayIndex.set(p,box.clone().translate(p.origin));}
  this.dirty.clear();
 }
 pickCandidates(raycaster){this.flushBounds();return hasIdentityWorld(this.root)?this.rayIndex.query(raycaster.ray,raycaster.params.Line.threshold).map(p=>p.mesh):[...this.pages].map(p=>p.mesh);}
 hit(intersection){const page=this.byMesh.get(intersection.object),i=intersection.index;if(!page||!Number.isInteger(i))return null;const e=page.items[Math.floor(i/2)];return e?{comp:e.comp,mesh:{cadBatchEntityId:e.prim.sourceEntityId,userData:e.comp}}:null;}
 select(ids){const previous=this.selected;this.selected=new Set(ids.filter(id=>this.bySource.has(id)));for(const id of changedSelection(previous,this.selected))for(const e of this.bySource.get(id)||[])this.color(e);return this.selected.size;}
 setHover(id){const old=this.hover;this.hover=this.bySource.has(id)?id:null;for(const key of new Set([old,this.hover]))for(const e of this.bySource.get(key)||[])this.color(e);return this.hover?1:0;}
 clear(){for(const p of this.pages){this.root.remove(p.mesh);p.mesh.geometry.dispose();}this.material.dispose();this.root.removeFromParent();this.rayIndex.clear();this.pages.clear();this.available.clear();this.entries.clear();this.bySource.clear();this.dirty.clear();this.selected.clear();this.hover=null;}
}
