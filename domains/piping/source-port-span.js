import * as THREE from 'three';
import {toThree} from '../../geometry/pipe-geometry.js';
import {setUserData} from '../../js/vendor/buildDraftingScene.js';
// No manufactured dimensions: finite source faces define a line, not a solid.
export function sourcePortSpan(comp){
 const a=comp?.geometry?.ep1,b=comp?.geometry?.ep2,finite=p=>p&&['x','y','z'].every(k=>Number.isFinite(p[k]));
 if(!finite(a)||!finite(b))return null;
 const lengthMm=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);
 return lengthMm>0?{a,b,lengthMm}:null;
}
export function buildSourcePortSpan(comp){
 const span=sourcePortSpan(comp);if(!span)return null;
 const a=toThree(span.a),b=toThree(span.b),group=new THREE.Group();
 // Exact endpoints and chord only. Pixel markers denote ports, never body size.
 const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([a,b]),new THREE.LineDashedMaterial({color:0xf59e0b,dashSize:a.distanceTo(b)/12,gapSize:a.distanceTo(b)/24}));
 line.computeLineDistances();const ports=new THREE.Points(new THREE.BufferGeometry().setFromPoints([a,b]),new THREE.PointsMaterial({color:0xf59e0b,size:6,sizeAttenuation:false}));
 group.add(line,ports);setUserData(group,comp);group.userData.geometryBasis='SOURCE_PORT_SPAN_ONLY';group.userData.sourceLengthMm=span.lengthMm;group.userData.geometryWarning='Physical instrument body unavailable; only source ports and axial span shown';return group;
}
