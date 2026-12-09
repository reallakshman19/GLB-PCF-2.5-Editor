import * as THREE from 'three';
import {supportSolidAssembly} from './support-solid-assembly.js';
import {supportPrism} from './support-polygon-prism.js';
import {supportAssembly} from './support-assembly-kernel.js';
import {wallGeometry} from './annular-fitting-geometry.js';
import {supportPlateProfile} from '../core/engineering/support-plate.js';
import {toThree,SCALE} from './pipe-geometry.js';
import {setUserData,themeColor} from '../js/vendor/buildDraftingScene.js';
export function buildSupportPlate(c,theme){
 if(['BOX_ASSEMBLY','POLYGON_PRISM','SOLID_ASSEMBLY'].includes(c.geometry?.supportProfile)){
  const buffers=c.geometry.supportProfile==='POLYGON_PRISM'?supportPrism(c,{mesh:true}):c.geometry.supportProfile==='SOLID_ASSEMBLY'?supportSolidAssembly(c,{mesh:true}):supportAssembly(c,{mesh:true}),geo=wallGeometry(buffers);if(!geo)return null;geo.userData.physicalSolid=geo.userData.physicalWall=buffers.closed;const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:themeColor(theme,'generic')}));mesh.position.copy(toThree(buffers.origin));setUserData(mesh,c);return mesh;
 }
 const p=supportPlateProfile(c);if(!p)return null;
 // Scene X is model Y, scene Y is elevation, scene Z is model X.
 const geo=new THREE.BoxGeometry(p.width*SCALE,p.thickness*SCALE,p.length*SCALE);
 geo.userData.geometryBasis='explicit rectangular support plate';geo.userData.physicalSolid=true;
 const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:themeColor(theme,'generic')}));
 mesh.position.copy(toThree(p.center));const z=toThree(p.direction).normalize(),y=toThree(p.normal).normalize(),x=y.clone().cross(z).normalize();mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));setUserData(mesh,c);return mesh;
}
