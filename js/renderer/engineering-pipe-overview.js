import * as THREE from 'three';
import {toThree} from '../../geometry/pipe-geometry.js';
import {upload} from './buffer-update-ranges.js';
const attribute=n=>new THREE.BufferAttribute(new Float32Array(n*6),3).setUsage(THREE.DynamicDrawUsage);
export function writeOverviewPosition(page,entry){
 const line=page.overviewLine;if(!line)return;
 const a=toThree(entry.comp.geometry.ep1).sub(page.mesh.position),b=toThree(entry.comp.geometry.ep2).sub(page.mesh.position),position=line.geometry.attributes.position,k=entry.slot*2;
 position.setXYZ(k,a.x,a.y,a.z);position.setXYZ(k+1,b.x,b.y,b.z);upload(position,k*3,6);
}
export function writeOverviewColor(page,slot,color){
 const attr=page.overviewLine?.geometry.attributes.color;if(!attr)return;
 attr.setXYZ(slot*2,color.r,color.g,color.b);attr.setXYZ(slot*2+1,color.r,color.g,color.b);upload(attr,slot*6,6);
}
export function syncOverviewBounds(page){
 const g=page.overviewLine?.geometry;if(!g)return;
 g.setDrawRange(0,page.items.length*2);
 g.boundingBox=page.mesh.boundingBox?.clone()||null;g.boundingSphere=page.mesh.boundingSphere?.clone()||null;
}
export function ensureOverviewLine(page,group,material){
 if(page.overviewLine)return page.overviewLine;
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',attribute(page.allocated));geometry.setAttribute('color',attribute(page.allocated));
 const line=page.overviewLine=new THREE.LineSegments(geometry,material);
 line.position.copy(page.mesh.position);line.userData.engineeringPipeOverview=true;
 // The physical instanced mesh remains the sole picking authority, even
 // while hidden. The overview contributes no false schematic intersections.
 line.raycast=()=>{};group.add(line);
 const color=new THREE.Color();
 for(const entry of page.items){writeOverviewPosition(page,entry);page.mesh.getColorAt(entry.slot,color);writeOverviewColor(page,entry.slot,color);}
 syncOverviewBounds(page);return line;
}
export function disposeOverviewLine(page,group){
 if(!page.overviewLine)return;
 group.remove(page.overviewLine);page.overviewLine.geometry.dispose();page.overviewLine=null;
}
