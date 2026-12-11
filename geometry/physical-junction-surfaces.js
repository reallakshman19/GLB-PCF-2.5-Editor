// Shared SI geometry and lateral-area primitives; numerical tessellation and integration only.
function sub(a,b){return {x:a.x-b.x,y:a.y-b.y,z:a.z-b.z};}
function add(a,b,k){return {x:a.x+b.x*k,y:a.y+b.y*k,z:a.z+b.z*k};}
function dot(a,b){return a.x*b.x+a.y*b.y+a.z*b.z;}
function mag(a){return Math.hypot(a.x,a.y,a.z);}
function unit(a){const l=mag(a);return l>0&&Number.isFinite(l)?{x:a.x/l,y:a.y/l,z:a.z/l}:null;}
function cross(a,b){return {x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x};}
function finite(a){return a&&[a.x,a.y,a.z].every(Number.isFinite);}
export function simpson(fn,lo,hi,n){const step=(hi-lo)/n;let result=fn(lo)+fn(hi);for(let i=1;i<n;i++)result+=(i%2?4:2)*fn(lo+i*step);return result*step/3;}
export function junctionFrame(a,b,branch,center){
 if(![a,b,branch].every(finite)||(center!=null&&!finite(center)))return null;
 const L=mag(sub(b,a)),axis=unit(sub(b,a));if(!axis)return null;
 // Missing CP retains the existing perpendicular record semantics.
 const station=dot(sub(center??branch,a),axis),origin=add(a,axis,station);
 if(center&&mag(sub(center,origin))>1e-6)return null;
 const v=sub(branch,origin),h=mag(v),dir=unit(v);if(!dir)return null;
 const cosine=dot(dir,axis),radial=add(dir,axis,-cosine),sine=mag(radial),normal=unit(radial);
 if(!normal||sine<1e-8||!(station>0&&station<L))return null;
 return {origin,axis,normal,side:cross(axis,normal),L,station,h,sine,cosine};
}
export function junctionFits(f,R,r){
 if(!f||![R,r].every(Number.isFinite)||!(R>=r&&r>0))return false;
 const {station,L,h,sine:s,cosine:c}=f;
 return station+(c*R-r)/s>0&&station+(c*R+r)/s<L&&h>(R+Math.abs(c)*r)/s;
}
export function junctionVolume(R,r,L,h,sine=1){
 const overlap=simpson(t=>{const z=r*Math.sin(t),q=Math.cos(t);return 2*r*r*q*q*Math.sqrt(Math.max(0,R*R-z*z));},-Math.PI/2,Math.PI/2,256);
 return Math.PI*(R*R*L+r*r*h)-overlap/sine;
}
export function junctionLateralArea(R,r,L,h,sine=1){
 const cut=simpson(t=>{const q=Math.cos(t),z=r*Math.sin(t),y=Math.sqrt(Math.max(0,R*R-z*z));return y>0?2*r*r*R*q*q/y:0;},-Math.PI/2,Math.PI/2,512)/sine;
 const hidden=r*simpson(t=>Math.sqrt(Math.max(0,R*R-r*r*Math.sin(t)**2)),0,2*Math.PI,512)/sine;
 return 2*Math.PI*(R*L+r*h)-cut-hidden;
}
export function junctionWallBuffers(f,R,I,r,j,radialSegments){
 if(!junctionFits(f,R,r)||!junctionFits(f,I,j)||!(R>I&&r>j)||!Number.isInteger(radialSegments)||radialSegments<3)return null;
 const {origin,axis,normal,side,L,station,h,sine:s,cosine:c}=f,n=Math.max(8,Math.ceil(radialSegments/4)*4),half=n/2;
 const positions=[],indices=[];
 const vertex=(x,y,z)=>{const p=add(add(add(origin,axis,x),normal,y),side,z),id=positions.length/3;positions.push(p.x,p.y,p.z);return id;};
 const tri=(a,b,c,reverse=false)=>{if(a===b||b===c||a===c)return;indices.push(...(reverse?[a,c,b]:[a,b,c]));};
 const strip=(lo,hi,reverse=false)=>{for(let i=0;i<lo.length;i++){const j=(i+1)%lo.length;tri(lo[i],lo[j],hi[i],reverse);tri(lo[j],hi[j],hi[i],reverse);}};
 function surface(R,r,inside){
  const alpha=Math.asin(r/R),start=[],end=[],left=[],right=[],hole=[];
  for(let i=0;i<n;i++){
   const inHole=i<=half,theta=-Math.PI/2+Math.PI*i/half;
   const phi=inHole?Math.asin(Math.max(-1,Math.min(1,r/R*Math.sin(theta)))):alpha+(2*Math.PI-2*alpha)*(i-half)/half;
   const y=R*Math.cos(phi),z=R*Math.sin(phi),seam=c*(inHole?y:Math.sqrt(Math.max(0,R*R-r*r)))/s;
   const x=inHole&&i!==0&&i!==half?r*Math.cos(theta)/s:0;
   start.push(vertex(-station,y,z));end.push(vertex(L-station,y,z));
   left.push(vertex(seam-x,y,z));right.push(x===0?left.at(-1):vertex(seam+x,y,z));
  }
  strip(start,left,inside);strip(right,end,inside);
  for(let i=0;i<=half;i++)hole.push(right[i]);
  for(let i=half-1;i>0;i--)hole.push(left[i]);
  const branchEnd=hole.map((_,i)=>{const t=-Math.PI/2+2*Math.PI*i/n;return vertex(h*c+r*s*Math.cos(t),h*s-r*c*Math.cos(t),r*Math.sin(t));});
  strip(hole,branchEnd,!inside);return {start,end,branchEnd};
 }
 const outer=surface(R,r,false),inner=surface(I,j,true);
 strip(inner.start,outer.start,false);strip(outer.end,inner.end,false);strip(inner.branchEnd,outer.branchEnd,false);
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices),basis:'intersecting-cylinder tee wall; authored axes; no inferred fillet'};
}
export function eccentricLateralArea(r,s,L,offset){
 if(![r,s,L,offset].every(Number.isFinite)||!(r>0&&s>0&&L>0&&offset>=0))return null;
 if(offset===0)return Math.PI*(r+s)*Math.hypot(L,s-r);
 return (r+s)/2*simpson(t=>Math.hypot(L,s-r+offset*Math.cos(t)),0,2*Math.PI,512);
}
export function ellipticalLateralArea(a,b,c,d,L){
 if(![a,b,c,d,L].every(Number.isFinite)||!(Math.min(a,b,c,d,L)>0))return null;
 if(a===b&&c===d)return Math.PI*(a+c)*Math.hypot(L,c-a);
 const da=c-a,db=d-b;
 return simpson(theta=>{const u=Math.cos(theta)**2,v=Math.sin(theta)**2;return simpson(t=>{const A=a+da*t,B=b+db*t;return Math.hypot(L*B*Math.sqrt(u),L*A*Math.sqrt(v),da*B*u+db*A*v);},0,1,32);},0,2*Math.PI,512);
}
