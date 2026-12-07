import * as THREE from 'three';
// Perpendicular tee: exact cylinder-cylinder junction locus sampled as one
// connected surface, not two intersecting closed pipes. Two independent
// surfaces (outer and bore) are joined only at the three port annuli.
export function perpendicularTeeWall(a,b,branch,runOuter,runInner,branchOuter,branchInner,radialSegments){
 if(![runOuter,runInner,branchOuter,branchInner].every(Number.isFinite)||!(runOuter>runInner&&runInner>0&&branchOuter>branchInner&&branchInner>0&&branchOuter<=runOuter&&branchInner<=runInner))return null;
 const axis=b.clone().sub(a),length=axis.length();if(!(length>0))return null;axis.normalize();
 const station=branch.clone().sub(a).dot(axis),center=a.clone().addScaledVector(axis,station),direction=branch.clone().sub(center),height=direction.length();
 if(!(station>branchOuter&&length-station>branchOuter&&height>runOuter))return null;
 direction.normalize();const side=axis.clone().cross(direction),n=Math.max(8,Math.ceil(radialSegments/4)*4),half=n/2;
 const positions=[],indices=[];
 const vertex=(x,y,z)=>{const p=center.clone().addScaledVector(axis,x).addScaledVector(direction,y).addScaledVector(side,z);const id=positions.length/3;positions.push(p.x,p.y,p.z);return id;};
 const tri=(a,b,c,reverse=false)=>{if(a===b||b===c||a===c)return;indices.push(...(reverse?[a,c,b]:[a,b,c]));};
 const strip=(lo,hi,reverse=false)=>{for(let i=0;i<lo.length;i++){const j=(i+1)%lo.length;tri(lo[i],lo[j],hi[i],reverse);tri(lo[j],hi[j],hi[i],reverse);}};
 function surface(R,r,inside){
  const alpha=Math.asin(r/R),start=[],end=[],left=[],right=[],branchHole=[];
  for(let i=0;i<n;i++){
   const inHole=i<=half;
   const theta=-Math.PI/2+Math.PI*i/half;
   const phi=inHole?Math.asin(Math.max(-1,Math.min(1,r/R*Math.sin(theta)))):alpha+(2*Math.PI-2*alpha)*(i-half)/half;
   const y=R*Math.cos(phi),z=R*Math.sin(phi);
   start.push(vertex(-station,y,z));end.push(vertex(length-station,y,z));
   const x=inHole&&i!==0&&i!==half?r*Math.cos(theta):0;
   left.push(vertex(-x,y,z));right.push(x===0?left.at(-1):vertex(x,y,z));
  }
  strip(start,left,inside);strip(right,end,inside);
  for(let i=0;i<=half;i++)branchHole.push(right[i]);
  for(let i=half-1;i>0;i--)branchHole.push(left[i]);
  const branchEnd=branchHole.map((_,i)=>{const theta=-Math.PI/2+2*Math.PI*i/n;return vertex(r*Math.cos(theta),height,r*Math.sin(theta));});
  strip(branchHole,branchEnd,!inside);
  return {start,end,branchEnd};
 }
 const outer=surface(runOuter,branchOuter,false),inner=surface(runInner,branchInner,true);
 strip(inner.start,outer.start,false);strip(outer.end,inner.end,false);strip(inner.branchEnd,outer.branchEnd,false);
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setIndex(indices);geometry.computeVertexNormals();geometry.userData.physicalWall=true;geometry.userData.geometryBasis='intersecting-cylinder tee wall; no forged fillet geometry';return geometry;
}
