import * as THREE from 'three';
import {supportPlateProfile} from '../core/engineering/support-plate.js';
import {toThree,SCALE} from './pipe-geometry.js';
import {setUserData,themeColor} from '../js/vendor/buildDraftingScene.js';
export function buildSupportPlate(c,theme){
 const p=supportPlateProfile(c);if(!p)return null;
 // Scene X is model Y, scene Y is elevation, scene Z is model X.
 const geo=new THREE.BoxGeometry(p.width*SCALE,p.thickness*SCALE,p.length*SCALE);
 geo.userData.geometryBasis='explicit rectangular support plate';geo.userData.physicalSolid=true;
 const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:themeColor(theme,'generic')}));
 mesh.position.copy(toThree(p.center));const z=toThree(p.direction).normalize(),y=toThree(p.normal).normalize(),x=y.clone().cross(z).normalize();mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));setUserData(mesh,c);return mesh;
}
