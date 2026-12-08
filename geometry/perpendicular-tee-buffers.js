const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const add=(a,b,k)=>({x:a.x+b.x*k,y:a.y+b.y*k,z:a.z+b.z*k});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,mag=a=>Math.hypot(a.x,a.y,a.z);
const unit=a=>{const l=mag(a);return l?{x:a.x/l,y:a.y/l,z:a.z/l}:null;};
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
// Perpendicular tee: exact cylinder-cylinder junction locus sampled as one
// connected surface, not two intersecting closed pipes. Two independent
// surfaces (outer and bore) are joined only at the three port annuli.
export function perpendicularTeeBuffers(a,b,branch,runOuter,runInner,branchOuter,branchInner,radialSegments){
 if(![runOuter,runInner,branchOuter,branchInner].every(Number.isFinite)||!(runOuter>runInner&&runInner>0&&branchOuter>branchInner&&branchInner>0&&branchOuter<=runOuter&&branchInner<=runInner))return null;
 const delta=sub(b,a),length=mag(delta),axis=unit(delta);if(!axis)return null;
 const station=dot(sub(branch,a),axis),center=add(a,axis,station),branchVector=sub(branch,center),height=mag(branchVector);
 if(!(station>branchOuter&&length-station>branchOuter&&height>runOuter))return null;
 const direction=unit(branchVector),side=cross(axis,direction),n=Math.max(8,Math.ceil(radialSegments/4)*4),half=n/2;
 const positions=[],indices=[];
 const vertex=(x,y,z)=>{const p=add(add(add(center,axis,x),direction,y),side,z);const id=positions.length/3;positions.push(p.x,p.y,p.z);return id;};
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
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices),basis:'intersecting-cylinder tee wall; no forged fillet geometry'};
}
