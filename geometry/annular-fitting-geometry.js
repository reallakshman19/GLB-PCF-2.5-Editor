import * as THREE from 'three';
import {annularSweepBuffers,taperedWallBuffers} from './annular-wall-kernel.js';
export function wallGeometry(buffers){if(!buffers)return null;const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(buffers.positions,3));geo.setIndex(new THREE.BufferAttribute(buffers.indices,1));geo.computeVertexNormals();geo.userData.physicalWall=true;if(buffers.basis)geo.userData.geometryBasis=buffers.basis;return geo;}
export function annularSweep(rings,n){return wallGeometry(annularSweepBuffers(rings,n));}
export function taperedWall(a,b,outerA,innerA,outerB,innerB,n,axis=null){return wallGeometry(taperedWallBuffers(a,b,outerA,innerA,outerB,innerB,n,axis));}
export function circularBendWall(curve,outer,inner,tubeSegments,radialSegments){
 if(!(curve?.radius>outer&&outer>inner&&inner>0))return null;
 const frames=curve.computeFrenetFrames(tubeSegments,false),rings=[];
 for(let i=0;i<=tubeSegments;i++)rings.push({center:curve.getPointAt(i/tubeSegments),u:frames.normals[i],v:frames.binormals[i],outer,inner});
 return annularSweep(rings,radialSegments);
}
