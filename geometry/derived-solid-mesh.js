import * as THREE from 'three';
import {derivedMeshRecord,derivedSolidVolume} from '../core/engineering/derived-solid.js';
import {wallGeometry} from './annular-fitting-geometry.js';
import {toThree} from './pipe-geometry.js';
import {setUserData,themeColor} from '../js/vendor/buildDraftingScene.js';
export function buildDerivedSolid(c,theme){
 const g=c.geometry||{},m=derivedMeshRecord(g.solidMesh);
 if(!m||!g.origin||![g.origin.x,g.origin.y,g.origin.z].every(Number.isFinite))return null;
 const positions=new Float32Array(m.positionsMm.length);
 for(let i=0;i<positions.length;i+=3){positions[i]=m.positionsMm[i+1]*.001;positions[i+1]=m.positionsMm[i+2]*.001;positions[i+2]=m.positionsMm[i]*.001;}
 const geometry=wallGeometry({positions,indices:Uint32Array.from(m.indices),basis:m.basis});
 const volume=derivedSolidVolume(m);geometry.userData.physicalWall=volume!==null;geometry.userData.physicalSolid=volume!==null;
 const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:themeColor(theme,'generic'),side:volume===null?THREE.DoubleSide:THREE.FrontSide}));
 mesh.position.copy(toThree(g.origin));setUserData(mesh,c);mesh.userData.derivedSolid=true;return mesh;
}
