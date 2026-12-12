// Native CAD display projection, not a second mutable document.
// Reuses the existing engineering page BVH and bounded buffer upload policy.
import * as THREE from 'three';
import {EngineeringPageRayIndex,hasIdentityWorld} from './engineering-page-ray-index.js';
import {upload} from './buffer-update-ranges.js';
import {resolveColor} from './cad-scene-builder.js';
import {changedSelection} from './engineering-selection-delta.js';
const CAPACITY=256;
const points=p=>Array.isArray(p.points)&&p.points.length>=2?p.points:[p.start,p.end];
const vertices=p=>(points(p).length-1)*2;
// Bound Float32 local-coordinate error relative to the shortest nonzero span.
export function fitsCadPage(p,origin){const pts=points(p);let shortest=Infinity;for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i],d=Math.hypot(b.x-a.x,b.y-a.y,(b.z??0)-(a.z??0));if(d>0)shortest=Math.min(shortest,d);}const tolerance=Math.max(1e-8,(Number.isFinite(shortest)?shortest:1)*1e-6);for(const q of pts){const x=q.x-origin.x,y=q.y-origin.y,z=(q.z??0)-origin.z;if(Math.abs(Math.fround(x)-x)>tolerance||Math.abs(Math.fround(y)-y)>tolerance||Math.abs(Math.fround(z)-z)>tolerance||![x,y,z].every(Number.isFinite))return false;}return true;}
const curveTypes=new Set(['arc','circle','ellipse','spline','polyline','lwpolyline']);
const validPoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z??0);
function eligible(p){return p&&(p.type==='line'||curveTypes.has(p.type))&&p.id&&p.sourceEntityId&&p.style?.visible!==false&&!p.style?.lineTypePattern?.isDashed&&!p.unbounded&&!p.strokeTriangles?.length&&points(p).length>=2&&points(p).length<=513&&points(p).every(validPoint);}
export function partitionCadLines(rows){
 const lines=[],other=[],seen=new Set(),duplicate=new Set();
 for(const p of rows||[]){if(!p?.id)continue;if(seen.has(p.id))duplicate.add(p.id);seen.add(p.id);}
 const counts=new Map(),admitted=new Map();for(const p of rows||[])if(eligible(p)&&!duplicate.has(p.id)&&fitsCadPage(p,{...points(p)[0],z:points(p)[0].z??0})){const n=vertices(p);admitted.set(p,n);counts.set(n,(counts.get(n)||0)+1);}
 // Use the actual vertex budget: dense curves reach useful page occupancy
 // with fewer entities than short lines. Preserve singleton exact path.
 for(const p of rows||[]){const n=admitted.get(p),count=counts.get(n)||0,limit=Math.min(CAPACITY,Math.max(2,Math.floor(8192/n)));(count>1&&count>=limit?lines:other).push(p);}
 return {lines,other};
}
export function canBatchCadLines(rows){return partitionCadLines(rows).lines.length>0;}
const attribute=(n)=>new THREE.BufferAttribute(new Float32Array(n*3),3).setUsage(THREE.DynamicDrawUsage);
const info=p=>({compId:p.sourceEntityId,sourceEntityId:p.sourceEntityId,primitiveId:p.id,type:p.type,layer:p.layer,style:p.style,length:p.length,radius:p.radius,position:p.position,start:p.start,end:p.end});
export class CadNativeLinePages {
 constructor(rows,theme,capacity=CAPACITY){
  this.capacity=capacity;
  this.theme=theme;this.root=new THREE.Group();this.root.name='cad-scene-root';this.pages=new Set();this.available=new Set();this.availableByVertices=new Map();this.entries=new Map();this.bySource=new Map();this.byMesh=new WeakMap();this.dirty=new Set();this.selected=new Set();this.hover=null;this.rayIndex=new EngineeringPageRayIndex();this.material=new THREE.LineBasicMaterial({vertexColors:true});this.colorScratch=new THREE.Color();
  this.publicationStats={full:1,sparse:0,lastTouched:rows.length};
  // Newly allocated GPU buffers upload once in full on first use. Do not
  // create thousands of redundant update versions/ranges during construction.
  this.initializing=true;for(const p of rows)this.add(p);this.initializing=false;
  for(const page of this.pages){this.ranges(page);page.mesh.geometry.getAttribute('position').needsUpdate=true;page.mesh.geometry.getAttribute('color').needsUpdate=true;}
  this.flushBounds();
 }
 markAvailable(page,available){let group=this.availableByVertices.get(page.vertices);if(available){if(!group)this.availableByVertices.set(page.vertices,group=new Set());group.add(page);this.available.add(page);}else{group?.delete(page);if(group?.size===0)this.availableByVertices.delete(page.vertices);this.available.delete(page);}}
 makePage(p){
  const n=vertices(p);for(const page of this.availableByVertices.get(n)||[])if(fitsCadPage(p,page.origin))return page;
  const first=points(p)[0],origin=new THREE.Vector3(first.x,first.y,first.z??0),capacity=Math.max(1,Math.min(this.capacity,Math.floor(8192/n)));
  const g=new THREE.BufferGeometry();g.setAttribute('position',attribute(capacity*n));g.setAttribute('color',attribute(capacity*n));g.setDrawRange(0,0);
  const mesh=new THREE.LineSegments(g,this.material);mesh.position.copy(origin);mesh.updateMatrix();mesh.matrixAutoUpdate=false;mesh.userData.cadLinePage=true;this.root.add(mesh);
  const page={origin,mesh,items:[],vertices:n,capacity};this.byMesh.set(mesh,page);this.pages.add(page);this.markAvailable(page,true);return page;
 }
 sourceAdd(e){const id=e.prim.sourceEntityId;let set=this.bySource.get(id);if(!set)this.bySource.set(id,set=new Set());set.add(e);}
 sourceRemove(e){const id=e.prim.sourceEntityId,set=this.bySource.get(id);set?.delete(e);if(!set?.size)this.bySource.delete(id);}
 color(e){const id=e.prim.sourceEntityId,c=this.colorScratch.setHex(this.selected.has(id)?0xf59e0b:this.hover===id?0x38bdf8:resolveColor(e.prim,this.theme)),a=e.page.mesh.geometry.getAttribute('color'),i=e.slot*e.page.vertices;for(let j=0;j<e.page.vertices;j++)a.setXYZ(i+j,c.r,c.g,c.b);if(!this.initializing)upload(a,i*3,e.page.vertices*3);}
 write(e){
  const a=e.page.mesh.geometry.getAttribute('position'),i=e.slot*e.page.vertices,origin=e.page.origin,pts=points(e.prim);
  for(let j=0;j<pts.length-1;j++)for(let k=0;k<2;k++){const p=pts[j+k];a.setXYZ(i+j*2+k,p.x-origin.x,p.y-origin.y,(p.z??0)-origin.z);}if(!this.initializing)upload(a,i*3,e.page.vertices*3);this.color(e);this.dirty.add(e.page);
 }
 ranges(page){page.mesh.geometry.setDrawRange(0,page.items.length*page.vertices);}
 add(p){const page=this.makePage(p),e={prim:p,comp:info(p),page,slot:page.items.length};page.items.push(e);this.entries.set(p.id,e);this.sourceAdd(e);if(page.items.length===page.capacity)this.markAvailable(page,false);if(!this.initializing)this.ranges(page);this.write(e);}
 remove(id){
  const e=this.entries.get(id);if(!e)return;this.entries.delete(id);this.sourceRemove(e);const page=e.page,last=page.items.pop();
  if(last!==e){page.items[e.slot]=last;last.slot=e.slot;this.write(last);}
  if(!page.items.length){this.root.remove(page.mesh);page.mesh.geometry.dispose();this.pages.delete(page);this.markAvailable(page,false);this.dirty.delete(page);this.rayIndex.delete(page);this.byMesh.delete(page.mesh);}
  else{this.markAvailable(page,true);this.ranges(page);this.dirty.add(page);}
 }
 reconcile(rows){
  this.publicationStats.full++;this.publicationStats.lastTouched=rows.length;
  const selected=[...this.selected],next=new Set();for(const p of rows){next.add(p.id);const e=this.entries.get(p.id);if(!e){this.add(p);continue;}if(e.prim===p)continue;if(e.page.vertices!==vertices(p)||!fitsCadPage(p,e.page.origin)){this.remove(p.id);this.add(p);continue;}
   if(e.prim.sourceEntityId!==p.sourceEntityId){this.sourceRemove(e);e.prim=p;this.sourceAdd(e);}else e.prim=p;e.comp=info(p);this.write(e);
  }
  for(const id of this.entries.keys())if(!next.has(id))this.remove(id);
  this.select(selected);if(this.hover&&!this.bySource.has(this.hover))this.hover=null;this.flushBounds();
 }
 // Only stable, already-batched primitive identities may use the sparse path.
 // Any structural/style/vertex-count transition goes through the normal partition.
 reconcileAffected(model,ids){
  const index=model?.primitivesByEntityId;if(!(index instanceof Map)||!ids?.length)return false;
  const changes=[];for(const id of new Set(ids)){const prior=this.bySource.get(id),next=index.get(id)||[];if(!prior?.size||prior.size!==next.length||new Set(next.map(p=>p.id)).size!==next.length)return false;
   for(const p of next){const e=this.entries.get(p.id);if(!e||e.prim.sourceEntityId!==id||!eligible(p)||vertices(p)!==e.page.vertices||!fitsCadPage(p,e.page.origin))return false;changes.push([e,p]);}}
  for(const [e,p] of changes){if(e.prim===p)continue;e.prim=p;e.comp=info(p);this.write(e);}
  this.flushBounds();this.publicationStats.sparse++;this.publicationStats.lastTouched=changes.length;return true;
 }
 flushBounds(){
  for(const p of this.dirty){const g=p.mesh.geometry,a=g.getAttribute('position').array,box=new THREE.Box3(),lo=box.min,hi=box.max,end=p.items.length*p.vertices*3;for(let i=0;i<end;i+=3){const x=a[i],y=a[i+1],z=a[i+2];if(x<lo.x)lo.x=x;if(y<lo.y)lo.y=y;if(z<lo.z)lo.z=z;if(x>hi.x)hi.x=x;if(y>hi.y)hi.y=y;if(z>hi.z)hi.z=z;}g.boundingBox=box;g.boundingSphere=box.getBoundingSphere(new THREE.Sphere());this.rayIndex.set(p,box.clone().translate(p.origin));}
  this.dirty.clear();
 }
 bounds(){this.flushBounds();return hasIdentityWorld(this.root)?this.rayIndex.bounds():null;}
 pickCandidates(raycaster){this.flushBounds();return hasIdentityWorld(this.root)?this.rayIndex.query(raycaster.ray,raycaster.params.Line.threshold).map(p=>p.mesh):[...this.pages].map(p=>p.mesh);}
 hit(intersection){const page=this.byMesh.get(intersection.object),i=intersection.index;if(!page||!Number.isInteger(i))return null;const e=page.items[Math.floor(i/page.vertices)];return e?{comp:e.comp,mesh:{cadBatchEntityId:e.prim.sourceEntityId,userData:e.comp}}:null;}
 select(ids){const previous=this.selected;this.selected=new Set(ids.filter(id=>this.bySource.has(id)));for(const id of changedSelection(previous,this.selected))for(const e of this.bySource.get(id)||[])this.color(e);return this.selected.size;}
 setHover(id){const old=this.hover;this.hover=this.bySource.has(id)?id:null;if(old===this.hover)return this.hover?1:0;for(const key of new Set([old,this.hover]))for(const e of this.bySource.get(key)||[])this.color(e);return this.hover?1:0;}
 clear(){for(const p of this.pages){this.root.remove(p.mesh);p.mesh.geometry.dispose();}this.material.dispose();this.root.removeFromParent();this.rayIndex.clear();this.pages.clear();this.available.clear();this.availableByVertices.clear();this.entries.clear();this.bySource.clear();this.dirty.clear();this.selected.clear();this.hover=null;}
}
