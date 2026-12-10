import * as THREE from 'three';
import {EngineeringPageRayIndex,hasIdentityWorld} from './engineering-page-ray-index.js';
// Render-only broad phase for stable authored draft roots. Unmanaged roots,
// nonidentity parent transforms and the disabled setting retain full raycast.
export class DraftPickIndex{
 constructor(){this.index=new EngineeringPageRayIndex();this.roots=new Set();}
 add(root){if(!root)return;root.updateWorldMatrix(true,true);const box=new THREE.Box3().setFromObject(root);if(box.isEmpty()||!['x','y','z'].every(k=>Number.isFinite(box.min[k])&&Number.isFinite(box.max[k])))return;this.roots.add(root);this.index.set(root,box);}
 remove(root){if(this.roots.delete(root))this.index.delete(root);}
 clear(){this.roots.clear();this.index.clear();}
 candidates(ray,padding,meshGroup,symbolGroup){if(!this.roots.size||!hasIdentityWorld(meshGroup)||!hasIdentityWorld(symbolGroup))return null;return new Set(this.index.query(ray,padding));}
}
