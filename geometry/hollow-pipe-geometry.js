import * as THREE from 'three';
import {pipeInnerRatio} from '../core/engineering/physical-dimensions.js';
// Shared normalized straight-pipe shape for solid rendering, instancing,
// detached export and contact analysis. No bore inferred from nominal size.
export function pipeShapeKey(component){const ratio=pipeInnerRatio(component);return ratio===null?'envelope':String(ratio);}
export function unitPipeGeometry(component,radialSegments=16){
 const ratio=pipeInnerRatio(component);
 if(ratio===null)return new THREE.CylinderGeometry(1,1,1,radialSegments,1);
 // Four closed surfaces, separate normals at the annular end faces.
 const positions=[],indices=[];
 function strip(r0,y0,r1,y1,invert=false){
  const offset=positions.length/3;
  for(let i=0;i<=radialSegments;i++){
   const t=2*Math.PI*(i%radialSegments)/radialSegments,x=Math.cos(t),z=Math.sin(t);
   positions.push(r0*x,y0,r0*z,r1*x,y1,r1*z);
  }
  for(let i=0;i<radialSegments;i++){const a=offset+2*i,b=a+1,d=a+2,e=a+3;indices.push(...(invert?[a,d,b,b,d,e]:[a,b,d,b,e,d]));}
 }
 strip(1,-.5,1,.5);strip(ratio,.5,ratio,-.5);
 strip(1,.5,ratio,.5);strip(ratio,-.5,1,-.5);
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setIndex(indices);g.computeVertexNormals();
 // Keep radial resolution discoverable by existing LOD consumers.
 g.parameters={radialSegments};g.userData.physicalWall=true;return g;
}
