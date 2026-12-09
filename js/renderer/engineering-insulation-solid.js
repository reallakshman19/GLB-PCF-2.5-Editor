import * as THREE from 'three';
import {insulationComponent} from './engineering-insulation.js';
import {pipeInstanceMatrix} from './engineering-pipe-batches.js';
import {unitPipeGeometry,pipeShapeKey} from '../../geometry/hollow-pipe-geometry.js';
import {fittingInsulationBuffers,hasFittingInsulationKernel} from '../../geometry/fitting-insulation-kernel.js';
import {bendBuffers} from '../../geometry/annular-wall-kernel.js';
import {wallGeometry} from '../../geometry/annular-fitting-geometry.js';
import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
// Shared detached physical jacket geometry, independent of display LOD.
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
export function insulationSolid(c,policy,pipeCache=null){
 if(hasFittingInsulationKernel(c)){const geometry=wallGeometry(fittingInsulationBuffers(c,normalizeRuntimeSettings(policy)));return geometry?{geometry,matrix:new THREE.Matrix4(),shared:false}:null;}
 const jacket=insulationComponent(c);if(!jacket)return null;
 if(c.type==='PIPE'){
  const {ep1:a,ep2:b}=jacket.geometry;
  if(!finite(a)||!finite(b)||!(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)>0))return null;
  const key=pipeShapeKey(jacket);let geometry=pipeCache?.get(key);
  if(!geometry){geometry=unitPipeGeometry(jacket,normalizeRuntimeSettings(policy).pipeInsulationRadialSegments);pipeCache?.set(key,geometry);}
  return {geometry,matrix:pipeInstanceMatrix(jacket),shared:!!pipeCache};
 }
 const geometry=wallGeometry(bendBuffers(jacket,normalizeRuntimeSettings(policy)));
 return geometry?{geometry,matrix:new THREE.Matrix4(),shared:false}:null;
}
export function insulationRecordId(c,used){
 let id='insulation:'+c.id;while(used.has(id))id='insulation:'+id;used.add(id);return id;
}
export function buildInsulationExport(components,policy){
 const group=new THREE.Group(),used=new Set(components.map(c=>c.id)),geometries=new Set(),cache=new Map(),warnings=[];
 const material=new THREE.MeshStandardMaterial({color:0xb6bcc4});
 for(const c of components){
  const raw=c.attributes?.['INSULATION-THICKNESS'];
  if(!(Number(raw)>0))continue;
  const solid=insulationSolid(c,policy,cache);
  if(!solid){warnings.push(c.id+': authored insulation geometry unresolved or unsupported; original specification retained');continue;}
  const {geometry,matrix}=solid;geometries.add(geometry);
  const mesh=new THREE.Mesh(geometry,material),id=insulationRecordId(c,used);
  mesh.name=id;mesh.userData={compId:id,componentType:'INSULATION',insulationOwnerId:c.id,geometryBasis:geometry.userData.geometryBasis||'authored OD and insulation thickness',thicknessMm:Number(raw)};
  mesh.matrixAutoUpdate=false;mesh.matrix.copy(matrix);group.add(mesh);
 }
 return {group,warnings,dispose(){for(const g of geometries)g.dispose();material.dispose();}};
}
