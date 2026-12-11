import * as THREE from 'three';
// Cache and each live mesh hold independent leases. Releasing one occurrence
// cannot destroy a shared GPU buffer still used by other physical objects.
const refs=new WeakMap(),leases=new WeakMap();
function retain(g){refs.set(g,(refs.get(g)||0)+1);}
export function retainFittingGeometry(g){retain(g);}
export function releaseFittingGeometry(g){release(g);}
function release(g){const n=refs.get(g)||0;if(n<=1){refs.delete(g);g.dispose();}else refs.set(g,n-1);}
export function releaseFittingMeshGeometry(node){
 const geometry=leases.get(node);if(!geometry)return false;
 leases.delete(node);geometry.owner.releaseMesh(geometry.geometry);release(geometry.geometry);return true;
}
export class FittingShapeCache{
 constructor(){this.shapes=new Map();this.hits=0;this.misses=0;this.evictions=0;this.cachedBytes=0;this.liveMeshes=0;this.liveUniqueShapes=0;this.liveShapeBytes=0;this.meshCounts=new WeakMap();this.geometryBytes=new WeakMap();}
 get(key){const g=this.shapes.get(key);if(g){this.shapes.delete(key);this.shapes.set(key,g);this.hits++;}return g;}
 create(record){
  const g=record?.geometries?.[0];if(!(g?.positions instanceof Float32Array&&g.indices instanceof Uint32Array&&g.normals instanceof Float32Array&&record.parts?.length===1))return null;
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(g.positions,3));geometry.setAttribute('normal',new THREE.BufferAttribute(g.normals,3));geometry.setIndex(new THREE.BufferAttribute(g.indices,1));geometry.boundingBox=new THREE.Box3(new THREE.Vector3(...g.bounds.slice(0,3)),new THREE.Vector3(...g.bounds.slice(3)));geometry.userData.physicalWall=record.volumeEligible!==false;geometry.userData.physicalSolid=record.volumeEligible!==false;
  if(record.geometryBasis)geometry.userData.geometryBasis=record.geometryBasis;return geometry;
 }
 bytes(g){if(this.geometryBytes.has(g))return this.geometryBytes.get(g);const buffers=new Set();for(const a of [...Object.values(g.attributes),g.index])if(a?.array?.buffer)buffers.add(a.array.buffer);const size=[...buffers].reduce((n,b)=>n+b.byteLength,0);this.geometryBytes.set(g,size);return size;}
 evict(key){const g=this.shapes.get(key);if(!g)return;this.cachedBytes-=this.bytes(g);this.shapes.delete(key);release(g);this.evictions++;}
 put(key,geometry,limit,maxBytes=Infinity){if(!key||!geometry||limit<1)return;const size=this.bytes(geometry);if(size>maxBytes)return;const old=this.shapes.get(key);if(old===geometry)return;if(old)this.evict(key);this.trim(limit-1,maxBytes-size);retain(geometry);this.shapes.set(key,geometry);this.cachedBytes+=size;}
 trim(limit,maxBytes=Infinity){while(this.shapes.size&&(this.shapes.size>limit||this.cachedBytes>maxBytes))this.evict(this.shapes.keys().next().value);}
 mesh(geometry,material,origin){const mesh=new THREE.Mesh(geometry,material);retain(geometry);const n=this.meshCounts.get(geometry)||0;if(!n){this.liveUniqueShapes++;this.liveShapeBytes+=this.bytes(geometry);}this.meshCounts.set(geometry,n+1);this.liveMeshes++;leases.set(mesh,{geometry,owner:this});if(origin)mesh.position.set(origin.x,origin.y,origin.z);return mesh;}
 releaseMesh(g){const n=this.meshCounts.get(g)||0;if(!n)return;this.liveMeshes--;if(n===1){this.meshCounts.delete(g);this.liveUniqueShapes--;this.liveShapeBytes-=this.bytes(g);}else this.meshCounts.set(g,n-1);}
 clear(){for(const g of this.shapes.values())release(g);this.shapes.clear();this.cachedBytes=0;}
 stats(){return {cachedBytes:this.cachedBytes,cachedShapes:this.shapes.size,cacheHits:this.hits,cacheMisses:this.misses,cacheEvictions:this.evictions,liveMeshes:this.liveMeshes,liveUniqueShapes:this.liveUniqueShapes,liveShapeBytes:this.liveShapeBytes};}
}

 // Shared immutable base materials are owned by live occurrences. Color or
 // highlight changes detach only the edited occurrence, never its neighbors.
 const materialLeases=new WeakMap();
 export class FittingMaterialPool{
  constructor(){this.entries=new Map();this.allocations=0;this.detached=0;}
  material(hex){
   let entry=this.entries.get(hex);if(!entry){entry={hex,material:new THREE.MeshStandardMaterial({color:hex}),users:0};this.entries.set(hex,entry);this.allocations++;}
   return entry.material;
  }
  retain(mesh,hex){const entry=this.entries.get(hex);if(!entry||entry.material!==mesh.material)throw Error('Fitting material ownership mismatch');entry.users++;materialLeases.set(mesh,{pool:this,entry});}
  release(entry){if(--entry.users===0){this.entries.delete(entry.hex);entry.material.dispose();}}
  stats(){return {sharedMaterials:this.entries.size,materialAllocations:this.allocations,materialDetachments:this.detached};}
 }
 export function releaseFittingMeshMaterial(mesh){
  const lease=materialLeases.get(mesh);if(!lease)return false;
  materialLeases.delete(mesh);lease.pool.release(lease.entry);
  return mesh.material===lease.entry.material;
 }
 export function writableFittingMaterial(mesh){
  const lease=materialLeases.get(mesh);if(!lease)return mesh.material;
  if(mesh.material===lease.entry.material){mesh.material=lease.entry.material.clone();lease.pool.detached++;}
  releaseFittingMeshMaterial(mesh);return mesh.material;
 }
