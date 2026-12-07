import * as THREE from 'three';
// Construct a closed wall using explicit ring centers, normals and dimensions.
// Coincident seam vertices are shared; no end disk closes the fluid passage.
export function annularSweep(rings,radialSegments){
 if(rings.length<2||!Number.isInteger(radialSegments)||radialSegments<3||rings.some(r=>!(r.outer>r.inner&&r.inner>0)))return null;
 const positions=[],indices=[],n=radialSegments,m=rings.length;
 for(const r of rings){
  for(const radius of [r.outer,r.inner])for(let i=0;i<n;i++){
   const a=2*Math.PI*i/n,p=r.center.clone().addScaledVector(r.u,radius*Math.cos(a)).addScaledVector(r.v,radius*Math.sin(a));positions.push(p.x,p.y,p.z);
  }
 }
 const idx=(j,inner,i)=>j*2*n+(inner?n:0)+i%n;
 for(let j=0;j<m-1;j++)for(let i=0;i<n;i++){
  const a=idx(j,0,i),b=idx(j,0,i+1),c=idx(j+1,0,i),d=idx(j+1,0,i+1);
  indices.push(a,b,c,b,d,c);
  const e=idx(j,1,i),f=idx(j,1,i+1),g=idx(j+1,1,i),h=idx(j+1,1,i+1);
  indices.push(e,g,f,f,g,h);
 }
 for(let i=0;i<n;i++){
  const a=idx(0,0,i),b=idx(0,0,i+1),c=idx(0,1,i),d=idx(0,1,i+1);
  indices.push(a,c,b,b,c,d);
  const e=idx(m-1,0,i),f=idx(m-1,0,i+1),g=idx(m-1,1,i),h=idx(m-1,1,i+1);
  indices.push(e,f,g,f,h,g);
 }
 const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setIndex(indices);geo.computeVertexNormals();geo.userData.physicalWall=true;return geo;
}
export function taperedWall(a,b,outerA,innerA,outerB,innerB,radialSegments,axis=null){
 const dir=axis?.clone()||b.clone().sub(a);
 if(dir.lengthSq()===0)return null;dir.normalize();
 if(b.clone().sub(a).dot(dir)<=0)return null;
 const ref=Math.abs(dir.x)<.9?new THREE.Vector3(1,0,0):new THREE.Vector3(0,1,0),u=ref.addScaledVector(dir,-ref.dot(dir)).normalize(),v=dir.clone().cross(u);
 return annularSweep([{center:a,u,v,outer:outerA,inner:innerA},{center:b,u,v,outer:outerB,inner:innerB}],radialSegments);
}
export function circularBendWall(curve,outer,inner,tubeSegments,radialSegments){
 if(!(curve?.radius>outer&&outer>inner&&inner>0))return null;
 const frames=curve.computeFrenetFrames(tubeSegments,false),rings=[];
 for(let i=0;i<=tubeSegments;i++)rings.push({center:curve.getPointAt(i/tubeSegments),u:frames.normals[i],v:frames.binormals[i],outer,inner});
 return annularSweep(rings,radialSegments);
}
