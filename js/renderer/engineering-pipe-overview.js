import * as THREE from 'three';
import {toThree} from '../../geometry/pipe-geometry.js';
import {compactOverviewRuns} from './compact-pipe-overview.js';
import {upload} from './buffer-update-ranges.js';
// Render-only dense slots shared across physical pages, with local origins.
// Physical pages remain the sole picking and detailed export authority.
const attribute=n=>new THREE.BufferAttribute(new Float32Array(n*6),3).setUsage(THREE.DynamicDrawUsage);
export class PipeOverviewChunks{
 constructor(group,{capacity,cellSize,compact=false}){
  this.group=group;this.capacity=capacity;this.cellSize=cellSize;this.compact=compact;this.chunks=new Set();this.available=new Map();this.dirty=new Set();this.material=null;this.scratch=new THREE.Color();
  this.stats={allocations:0,positionWrites:0,colorWrites:0,boundsUpdates:0,sourceSegments:0,renderedSegments:0,allocatedBytes:0,compactRebuilds:0,scanned:0};
 }
 key(entry){return entry.page.mesh.position.toArray().map(v=>Math.floor(v/this.cellSize)).join(',');}
 markAvailable(chunk){if(!this.available.has(chunk.key))this.available.set(chunk.key,new Set());this.available.get(chunk.key).add(chunk);}
 markFull(chunk){const items=this.available.get(chunk.key);items?.delete(chunk);if(!items?.size)this.available.delete(chunk.key);}
 geometry(capacity,prior){
  const g=new THREE.BufferGeometry();
  for(const key of ['position','color']){const attr=attribute(capacity);if(prior)attr.array.set(prior.attributes[key].array);g.setAttribute(key,attr);}
  this.stats.allocations++;return g;
 }
 chunk(entry){
  const key=this.key(entry);let chunk=this.available.get(key)?.values().next().value;if(chunk)return chunk;
  this.material ||= new THREE.LineBasicMaterial({vertexColors:true});
  const allocated=Math.min(32,this.capacity),line=new THREE.LineSegments(this.geometry(allocated),this.material);
  line.position.set(...key.split(',').map(v=>Number(v)*this.cellSize));line.updateMatrix();line.matrixAutoUpdate=false;line.userData.engineeringPipeOverview=true;line.raycast=()=>{};
  chunk={key,line,allocated,items:[],published:{source:0,rendered:0,bytes:0}};this.group.add(line);this.chunks.add(chunk);this.markAvailable(chunk);return chunk;
 }
 add(entry){
  if(entry.overviewChunk)return;
  const chunk=this.chunk(entry),slot=chunk.items.length;
  if(!this.compact&&slot===chunk.allocated){const old=chunk.line.geometry;chunk.allocated=Math.min(this.capacity,chunk.allocated*2);chunk.line.geometry=this.geometry(chunk.allocated,old);old.dispose();}
  entry.overviewChunk=chunk;entry.overviewSlot=slot;chunk.items.push(entry);if(chunk.items.length===this.capacity)this.markFull(chunk);
  this.writePosition(entry);entry.page.mesh.getColorAt(entry.slot,this.scratch);this.writeColor(entry,this.scratch);
 }
 writePosition(entry){
  const chunk=entry.overviewChunk;if(!chunk)return;if(this.compact){this.dirty.add(chunk);return;}
  const a=toThree(entry.comp.geometry.ep1).sub(chunk.line.position),b=toThree(entry.comp.geometry.ep2).sub(chunk.line.position),attr=chunk.line.geometry.attributes.position,k=entry.overviewSlot*2;
  attr.setXYZ(k,a.x,a.y,a.z);attr.setXYZ(k+1,b.x,b.y,b.z);upload(attr,k*3,6);this.dirty.add(chunk);this.stats.positionWrites++;
 }
 writeColor(entry,color){
  const chunk=entry.overviewChunk;if(!chunk)return;if(this.compact){this.dirty.add(chunk);return;}const attr=chunk.line.geometry.attributes.color,k=entry.overviewSlot*2;
  attr.setXYZ(k,color.r,color.g,color.b);attr.setXYZ(k+1,color.r,color.g,color.b);upload(attr,k*3,6);this.stats.colorWrites++;
 }
 remove(entry){
  const chunk=entry.overviewChunk;if(!chunk)return;const slot=entry.overviewSlot,last=chunk.items.pop();delete entry.overviewChunk;delete entry.overviewSlot;
  if(last!==entry){chunk.items[slot]=last;last.overviewSlot=slot;this.writePosition(last);last.page.mesh.getColorAt(last.slot,this.scratch);this.writeColor(last,this.scratch);}
  if(!chunk.items.length){this.group.remove(chunk.line);chunk.line.geometry.dispose();this.chunks.delete(chunk);this.dirty.delete(chunk);this.markFull(chunk);this.stats.sourceSegments-=chunk.published.source;this.stats.renderedSegments-=chunk.published.rendered;this.stats.allocatedBytes-=chunk.published.bytes;}
  else{this.markAvailable(chunk);this.dirty.add(chunk);}
 }
 setPage(page,active){
  if(!!page.overviewActive===active)return;page.overviewActive=active;
  for(const entry of page.items)active?this.add(entry):this.remove(entry);
 }
 setCompact(enabled){
  enabled=!!enabled;if(this.compact===enabled)return;this.compact=enabled;
  for(const chunk of this.chunks){const old=chunk.line.geometry;chunk.allocated=Math.min(this.capacity,Math.max(1,2**Math.ceil(Math.log2(enabled?1:chunk.items.length))));chunk.line.geometry=this.geometry(chunk.allocated);old.dispose();this.dirty.add(chunk);
   if(!enabled)for(const e of chunk.items){this.writePosition(e);e.page.mesh.getColorAt(e.slot,this.scratch);this.writeColor(e,this.scratch);}}
  this.flush();
 }
 rebuildCompact(chunk){
  const runs=compactOverviewRuns(chunk.items,chunk.line.position),required=Math.min(this.capacity,Math.max(1,2**Math.ceil(Math.log2(Math.max(1,runs.count)))));
  if(runs.count>chunk.allocated||required<chunk.allocated/4){const old=chunk.line.geometry;chunk.allocated=required;chunk.line.geometry=this.geometry(required);old.dispose();}
  const g=chunk.line.geometry;for(const [key,data] of [['position',runs.positions],['color',runs.colors]]){const attr=g.attributes[key];attr.array.set(data);upload(attr,0,data.length);}
  this.stats.compactRebuilds++;this.stats.scanned+=chunk.items.length;return runs.count*2;
 }
 flush(){
  // Bounds use only live slots, not spare capacity, once per dirty chunk.
  const v=new THREE.Vector3();
  for(const chunk of this.dirty){
   const count=this.compact?this.rebuildCompact(chunk):chunk.items.length*2,g=chunk.line.geometry,a=g.attributes.position;
   g.setDrawRange(0,count);const box=g.boundingBox||new THREE.Box3();box.makeEmpty();
   for(let k=0;k<count;k++)box.expandByPoint(v.fromBufferAttribute(a,k));
   g.boundingBox=box;g.boundingSphere=box.getBoundingSphere(g.boundingSphere||new THREE.Sphere());this.stats.boundsUpdates++;
   const next={source:chunk.items.length,rendered:count/2,bytes:chunk.allocated*48};this.stats.sourceSegments+=next.source-chunk.published.source;this.stats.renderedSegments+=next.rendered-chunk.published.rendered;this.stats.allocatedBytes+=next.bytes-chunk.published.bytes;chunk.published=next;
  }
  this.dirty.clear();
 }
 clear(){
  for(const chunk of this.chunks){for(const entry of chunk.items){delete entry.overviewChunk;delete entry.overviewSlot;}this.group.remove(chunk.line);chunk.line.geometry.dispose();}
  this.chunks.clear();this.available.clear();this.dirty.clear();this.stats.sourceSegments=this.stats.renderedSegments=this.stats.allocatedBytes=0;this.material?.dispose();this.material=null;
 }
}
