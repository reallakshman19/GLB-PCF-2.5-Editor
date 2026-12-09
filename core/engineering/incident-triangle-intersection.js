// Legitimate welded vertex/edge incidence is not an overlapping interior.
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>Math.hypot(...a);
const unit=a=>{const n=norm(a);return n>0?a.map(x=>x/n):null;};
// After exact welding, a nonzero common ray intersects both finite
// triangles near their shared vertex. Angular cones avoid a spatial halo.
function cone(tri,p){
 const rays=tri.filter(q=>q!==p).map(q=>unit(sub(q,p)));
 if(rays.length!==2||rays.some(v=>!v))return null;
 const [u,v]=rays,n=unit(cross(u,v));return n?{u,v,n}:null;
}
const angularRoundoff=128*Number.EPSILON;
function inCone(d,c){
 return Math.abs(dot(d,c.n))<=angularRoundoff&&dot(cross(c.u,d),c.n)>=-angularRoundoff&&dot(cross(d,c.v),c.n)>=-angularRoundoff;
}
export function incidentTrianglesCross(a,b,eps){
 const common=[];
 b=b.map(q=>{let nearest=null,distance=Infinity;for(const p of a){const d=norm(sub(p,q));if(d<=eps&&d<distance){nearest=p;distance=d;}}if(nearest&&!common.includes(nearest))common.push(nearest);return nearest||q;});
 if(!common.length)return null;
 if(common.length===3)return true;
 if(common.length===2){
  const [u,v]=common,edge=sub(v,u),c=a.find(p=>!common.includes(p)),d=b.find(p=>!common.includes(p));
  if(!c||!d)return true;
  const n=unit(cross(edge,sub(c,u))),m=unit(cross(edge,sub(d,u)));
  if(!n||!m)return true;
  if(norm(cross(n,m))>angularRoundoff)return false;
  return dot(n,m)>0;
 }
 const p=common[0],A=cone(a,p),B=cone(b,p);
 if(!A||!B)return true;
 const line=cross(A.n,B.n);
 if(norm(line)>angularRoundoff){
  const d=unit(line),opposite=d.map(x=>-x);
  return [d,opposite].some(v=>inCone(v,A)&&inCone(v,B));
 }
 return [A.u,A.v].some(d=>inCone(d,B))||[B.u,B.v].some(d=>inCone(d,A));
}
