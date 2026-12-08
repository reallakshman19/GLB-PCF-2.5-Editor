import {shellBoundaryTree,shellSelfContact} from './triangle-boundary-contact.js';
import {closedTriangleShell} from './closed-shell-containment.js';
const sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,k)=>a.map(v=>v*k);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),mag=a=>Math.hypot(...a);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>{const n=mag(a);return n?mul(a,1/n):null;};
function unique(points,eps){
 const out=[],seen=new Set();for(const p of points){const k=p.map(v=>Math.round(v/eps)).join(',');if(!seen.has(k)){seen.add(k);out.push(p);}}return out;
}
function mean(points){return mul(points.reduce(add,[0,0,0]),1/points.length);}
function orderedFace(points,n,eps){
 const vertices=unique(points,eps);if(vertices.length<3)return null;
 const center=mean(vertices),axis=Math.abs(n[0])<.9?[1,0,0]:[0,1,0],u=unit(cross(axis,n)),v=cross(n,u);
 const projected=vertices.map(p=>({p,x:dot(sub(p,center),u),y:dot(sub(p,center),v)})).sort((a,b)=>a.x-b.x||a.y-b.y);
 const turn=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
 function chain(rows){const out=[];for(const row of rows){while(out.length>=2&&turn(out.at(-2),out.at(-1),row)<=eps*eps)out.pop();out.push(row);}return out;}
 const lower=chain(projected),upper=chain(projected.slice().reverse()),hull=lower.slice(0,-1).concat(upper.slice(0,-1));
 return hull.length>=3?hull.map(p=>p.p):null;
}
function shell(triangles,origin,eps,budget){
 if(triangles.length>4096||!closedTriangleShell(triangles,eps))return null;
 const faces=triangles.map(t=>t.points.map(p=>sub(p,origin))),vertices=unique(faces.flat(),eps),center=mean(vertices),planes=[];
 for(const f of faces){
  let n=unit(cross(sub(f[1],f[0]),sub(f[2],f[0])));if(!n)continue;
  if(dot(n,sub(center,f[0]))>0)n=mul(n,-1);
  const d=dot(n,f[0]);if((budget.remaining-=planes.length+1)<0)return null;if(!planes.some(p=>mag(sub(p.n,n))<1e-8&&Math.abs(p.d-d)<=eps))planes.push({n,d});
 }
 if(planes.length<4||2*planes.length*vertices.length>budget.remaining)return null;
 budget.remaining-=2*planes.length*vertices.length;
 if(planes.some(p=>vertices.some(v=>dot(p.n,v)-p.d>eps)))return null;
 try{const ctx={eps,consume(n){if((budget.remaining-=n)<0)throw Error('Shell check budget exhausted');}};if(shellSelfContact(shellBoundaryTree(triangles,ctx),ctx))return null;}catch{return null;}
 const polygons=[];
 for(const p of planes){
  const face=orderedFace(vertices.filter(v=>Math.abs(dot(p.n,v)-p.d)<=eps),p.n,eps);if(face)polygons.push(face);
 }
 return {planes,polygons};
}
function clip(faces,plane,eps,budget){
 const out=[],cuts=[];
 for(const face of faces){
  if((budget.remaining-=face.length)<0)return null;
  const polygon=[];
  for(let i=0;i<face.length;i++){
   const a=face[i],b=face[(i+1)%face.length],da=dot(plane.n,a)-plane.d,db=dot(plane.n,b)-plane.d,insideA=da<=eps,insideB=db<=eps;
   if(insideA)polygon.push(a);
   if(insideA!==insideB){const t=Math.max(0,Math.min(1,da/(da-db))),p=add(a,mul(sub(b,a),t));polygon.push(p);cuts.push(p);}
  }
  const p=unique(polygon,eps);if(p.length>=3)out.push(p);
 }
 const cap=orderedFace(cuts,plane.n,eps);if(cap)out.push(cap);return out;
}
function volume(faces,eps){
 const points=unique(faces.flat(),eps);if(points.length<4)return 0;
 const origin=mean(points);let total=0;
 // All convex faces enclose the interior origin; tetrahedral magnitudes
 // avoid dependence on source winding and remain stable at large coordinates.
 for(const f of faces)for(let i=1;i+1<f.length;i++)total+=Math.abs(dot(sub(f[0],origin),cross(sub(f[i],origin),sub(f[i+1],origin))))/6;
 return total<=eps**3?0:total;
}
// Exact clipping of the supplied convex tessellation within numeric
// tolerance. No claim of exact analytic CAD solids or nonconvex Booleans.
export function convexIntersectionVolume(a,b,{tolerance=1e-7,budget={remaining:250000}}={}){
 if(!a.length||!b.length||budget.remaining<=0)return null;
 const origin=a[0].points[0],aa=shell(a,origin,tolerance,budget),bb=shell(b,origin,tolerance,budget);
 if(!aa||!bb)return null;
 let faces=aa.polygons;
 for(const plane of bb.planes){faces=clip(faces,plane,tolerance,budget);if(faces===null)return null;if(!faces.length)return 0;}
 return volume(faces,tolerance);
}

 // Reuse the convex clipping kernel for the signed tetrahedral decomposition.
 // Input points are already relative to a common local origin.
export function tetrahedronCell(points){
 const faces=[[0,2,1],[0,1,3],[1,2,3],[2,0,3]].map(ids=>ids.map(i=>points[i])),center=mean(points),planes=[];
 for(const face of faces){let n=unit(cross(sub(face[1],face[0]),sub(face[2],face[0])));if(!n)return null;if(dot(n,sub(center,face[0]))>0)n=mul(n,-1);planes.push({n,d:dot(n,face[0])});}
 return {polygons:faces,planes};
}
export function convexCellIntersectionVolume(a,b,tolerance,budget){
 let faces=a.polygons;
 for(const plane of b.planes){faces=clip(faces,plane,tolerance,budget);if(faces===null)return null;if(!faces.length)return 0;}
 return volume(faces,tolerance);
}
