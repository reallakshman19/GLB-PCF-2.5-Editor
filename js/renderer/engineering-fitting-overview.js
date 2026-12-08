import * as THREE from 'three';
// Render-only layer. The physical objects retain their geometry, world
// transforms, identities and original visibility for export and ray picking.
export const FITTING_DETAIL_LAYER=28;
const types=new Set(['ELBOW','BEND','TEE','EQUAL-TEE','REDUCING-TEE','FLANGE','BLIND-FLANGE','VALVE','CHECK-VALVE','CONTROL-VALVE','SAFETY-VALVE','REDUCER','CONCENTRIC-REDUCER','ECCENTRIC-REDUCER','SUPPORT']);
export class FittingOverview{
 constructor(scene){
  this.scene=scene;this.entries=new Map();this.points=null;this.dirty=true;this.visibleCount=0;
 }
 add(comp,mesh,symbol){
  if(!types.has(comp.type)||!mesh&&!symbol)return;
  this.remove(comp.id);
  const roots=[mesh,symbol].filter(Boolean),box=new THREE.Box3();
  for(const root of roots){root.updateMatrixWorld(true);box.union(new THREE.Box3().setFromObject(root));}
  if(box.isEmpty())return;
  const sphere=box.getBoundingSphere(new THREE.Sphere());
  if(!Number.isFinite(sphere.radius)||sphere.radius<=0)return;
  const color=new THREE.Color(0x8899aa);let found=false;
  for(const root of roots)root.traverse(node=>{const m=Array.isArray(node.material)?node.material[0]:node.material;if(!found&&m?.color){color.copy(m.color);found=true;}});
  this.entries.set(comp.id,{roots,sphere,color,overview:false,originalMasks:new Map()});this.dirty=true;
 }
 setOverview(entry,active){
  if(entry.overview===active)return false;
  if(active){for(const root of entry.roots)root.traverse(node=>{entry.originalMasks.set(node,node.layers.mask);node.layers.set(FITTING_DETAIL_LAYER);});}
  else{for(const [node,mask] of entry.originalMasks)node.layers.mask=mask;entry.originalMasks.clear();}
  entry.overview=active;return true;
 }
 remove(id){const e=this.entries.get(id);if(!e)return;this.setOverview(e,false);this.entries.delete(id);this.dirty=true;}
 update(camera,height,{threshold=2,enabled=true,isProtected=()=>false}={}){
  if(!camera||!height)return;
  camera.updateMatrixWorld(true);const scale=Math.abs(camera.projectionMatrix.elements[5])*height/2,center=new THREE.Vector3();
  let changed=this.dirty,count=0;
  for(const [id,e] of this.entries){
   let small=false;
   if(enabled&&threshold>0&&!isProtected(id)&&e.roots.some(r=>r.visible)){
    center.copy(e.sphere.center).applyMatrix4(camera.matrixWorldInverse);
    const denominator=camera.isPerspectiveCamera?Math.max(0,-center.z-e.sphere.radius):1;
    small=denominator>0&&2*e.sphere.radius*scale/denominator<threshold;
   }
   changed=this.setOverview(e,small)||changed;if(small)count++;
  }
  if(!changed)return;this.dirty=false;this.visibleCount=count;
  if(this.points){this.scene.remove(this.points);this.points.geometry.dispose();this.points.material.dispose();this.points=null;}
  if(!count)return;
  const positions=new Float32Array(count*3),colors=new Float32Array(count*3);let i=0;
  for(const e of this.entries.values())if(e.overview){e.sphere.center.toArray(positions,i);e.color.toArray(colors,i);i+=3;}
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  const material=new THREE.PointsMaterial({size:2.5,sizeAttenuation:false,vertexColors:true});
  const points=this.points=new THREE.Points(geometry,material);points.userData.engineeringFittingOverview=true;points.raycast=()=>{};this.scene.add(points);
 }
 clear(){for(const e of this.entries.values())this.setOverview(e,false);this.entries.clear();if(this.points){this.scene.remove(this.points);this.points.geometry.dispose();this.points.material.dispose();this.points=null;}this.visibleCount=0;this.dirty=true;}
}
