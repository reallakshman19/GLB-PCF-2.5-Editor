import {separatedByMaterialPlane} from './material-plane-separation.js';
import {shellBoundaryTree,shellBoundariesContact,shellSelfContact} from './triangle-boundary-contact.js';
// Edge-connected shells are already checked by closedShellGroups. Determine
// material/cavity nesting before any BSP partition; independent exterior
// shells may have independently reversed winding. Nested boundaries must
// preserve their authored relative winding (otherwise material is ambiguous).
const axes=[0,1,2],sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],mag=v=>Math.hypot(...v);
function sum(){let value=0,error=0;return {add(v){const y=v-error,n=value+y;error=(n-value)-y;value=n;},get:()=>value};}
export function shellBounds(rows){const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];for(const {points} of rows)for(const p of points)for(const k of axes){bounds[k]=Math.min(bounds[k],p[k]);bounds[k+3]=Math.max(bounds[k+3],p[k]);}return bounds;}
export const separatedShellBounds=(a,b,eps)=>axes.some(k=>a[k+3]<b[k]-eps||b[k+3]<a[k]-eps);
// One separation contract for Boolean operands and authored/output shells.
export function separatedMaterialBoundaries(a,b,ctx){
 if(separatedShellBounds(a.bounds,b.bounds,0))return true;
 const budget=Math.floor((ctx.remaining?.()||0)/4);let used=0;
 return separatedByMaterialPlane(a.rows,b.rows,a.bounds,b.bounds,n=>{
  if(used+n>budget)return false;used+=n;ctx.consume(n);return true;
 });
}
const contains=(a,b,eps)=>axes.every(k=>a[k]<=b[k]+eps&&a[k+3]>=b[k+3]-eps);
export function closedMaterialVolume(rows){
 if(!rows.length)return 0;const origin=rows[0].points[0],total=sum();
 for(const {points} of rows){const [a,b,c]=points.map(p=>sub(p,origin));total.add(dot(a,cross(b,c))/6);}return total.get();
}
// Solid angle is invariant to tessellation orientation sign and avoids
// parity-ray edge hits. Values other than zero or a full winding are
// ambiguous (boundary or invalid intersecting shell).
function inside(point,rows,ctx){
 const total=sum();
 for(const {points} of rows){
  ctx.consume(1);const [a,b,c]=points.map(p=>sub(p,point)),A=mag(a),B=mag(b),C=mag(c);
  if(Math.min(A,B,C)<=ctx.eps)return null;
  const det=dot(a,cross(b,c)),den=A*B*C+dot(a,b)*C+dot(b,c)*A+dot(c,a)*B;
  if(Math.abs(det)<=ctx.eps*Math.max(A*B,B*C,C*A)&&den<=0)return null;
  total.add(2*Math.atan2(det,den));
 }
 const winding=Math.abs(total.get())/(4*Math.PI);
 return winding<1e-6?false:Math.abs(winding-1)<1e-6?true:null;
}
export function materialShells(groups,ctx){
 const shells=groups.map(rows=>{ctx.consume(rows.length);const volume=closedMaterialVolume(rows);if(!Number.isFinite(volume)||Math.abs(volume)<=ctx.eps**3)throw Error('Input shell has unresolved material volume');const tree=shellBoundaryTree(rows,ctx);const hit=shellSelfContact(tree,ctx);if(hit)throw Error('Detected self-intersection in source shell (beyond legitimate shared incidence); faces '+hit.join(',')+'; source geometry retained');return {rows,volume,bounds:tree.bounds,parent:null,tree};});
 // Order large containing shells first. A strict material-volume ordering
 // holds for nonintersecting nested closed surfaces.
 shells.sort((a,b)=>Math.abs(b.volume)-Math.abs(a.volume));
 for(let j=0;j<shells.length;j++){
  const child=shells[j];for(let i=j-1;i>=0;i--){
   ctx.consume(1);const parent=shells[i];if(separatedMaterialBoundaries(parent,child,ctx))continue;
   // Check every overlapping sibling/ancestor boundary, not only AABB
   // containment. Vertex-only tests miss crossing concave edges/faces.
   parent.tree??=shellBoundaryTree(parent.rows,ctx);child.tree??=shellBoundaryTree(child.rows,ctx);
   if(shellBoundariesContact(parent.tree,child.tree,ctx))throw Error('Intersecting or touching source shell boundaries; material union ambiguous; source geometry retained');
   if(child.parent||!contains(parent.bounds,child.bounds,ctx.eps))continue;
   // Connected disjoint closed surfaces cannot change inside/outside
   // without crossing. One representative vertex is sufficient now.
   const state=inside(child.rows[0].points[0],parent.rows,ctx);
   if(state===null)throw Error('Ambiguous nested shell boundary; source geometry retained');
   if(state)child.parent=parent;
  }
  if(child.parent&&Math.sign(child.volume)===Math.sign(child.parent.volume))throw Error('Nested shell has inconsistent cavity winding; source geometry retained');
 }
 const normalized=[],boundaries=[],total=sum();
 for(const shell of shells){
  let root=shell;while(root.parent)root=root.parent;const sign=Math.sign(root.volume);
  total.add(shell.volume*sign);
  const rows=sign<0?shell.rows.map(row=>({points:row.points.slice().reverse()})):shell.rows;
  for(const row of rows)normalized.push(row);
  boundaries.push({rows,bounds:shell.bounds,materialVolume:shell.volume*sign,enclosed:Boolean(shell.parent)});
 }
 return {rows:normalized,boundaries,volume:total.get(),bounds:shellBounds(normalized)};
}
