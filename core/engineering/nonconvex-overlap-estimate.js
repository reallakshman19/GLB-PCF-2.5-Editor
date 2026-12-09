import {materialShells} from './material-shell-topology.js';
import {closedShellGroups,pointInClosedShell} from './closed-shell-containment.js';
const axes=[0,1,2],volume=b=>axes.reduce((v,k)=>v*Math.max(0,b[k+3]-b[k]),1);
const overlaps=(a,b,t)=>axes.every(k=>a[k]<=b[k+3]+t&&b[k]<=a[k+3]+t);
function bounds(triangles){const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];for(const t of triangles)for(const p of t.points)for(const k of axes){b[k]=Math.min(b[k],p[k]);b[k+3]=Math.max(b[k+3],p[k]);}return b;}
function tree(items){
 const b=bounds(items);if(items.length<=12)return {b,items:items.map(t=>bounds([t]))};
 const k=axes.reduce((best,i)=>b[i+3]-b[i]>b[best+3]-b[best]?i:best,0);
 const sorted=items.slice().sort((a,b)=>a.points.reduce((s,p)=>s+p[k],0)-b.points.reduce((s,p)=>s+p[k],0)),m=sorted.length>>1;
 return {b,left:tree(sorted.slice(0,m)),right:tree(sorted.slice(m))};
}
function boundary(t,b,eps,budget){
 if(--budget.remaining<0)return null;
 if(!overlaps(t.b,b,eps))return false;
 if(t.items){for(const a of t.items){if(--budget.remaining<0)return null;if(overlaps(a,b,eps))return true;}return false;}
 const a=boundary(t.left,b,eps,budget);if(a!==false)return a;return boundary(t.right,b,eps,budget);
}
// Bounded cell classification for non-convex closed tessellation. A cell is
// counted inside only if no triangle AABB intersects it and parity agrees.
// Unresolved boundary cells contribute to the upper estimate, not the lower.
// Assumes valid non-self-intersecting closed shells; not a certified Boolean.
export async function estimateNonconvexOverlap(a,b,{tolerance=1e-7,maxDepth=6,maxCells=4096,budget={remaining:500000},yieldControl=async()=>{}}={}){
 if(a.length>4096||b.length>4096||budget.remaining<=0)return null;
 const ga=closedShellGroups(a,tolerance),gb=closedShellGroups(b,tolerance);if(!ga||!gb)return null;
 const ctx={eps:tolerance,consume(n){if((budget.remaining-=n)<0)throw Error('Shell topology work exhausted');}};
 try{a=materialShells(ga,ctx).rows;b=materialShells(gb,ctx).rows;}catch{return null;}
 const ta=tree(a),tb=tree(b),root=[...axes.map(k=>Math.max(ta.b[k],tb.b[k])),...axes.map(k=>Math.min(ta.b[k+3],tb.b[k+3]))];
 const total=volume(root);if(!total)return {lowerM3:0,upperM3:0,cells:0,limited:false};
 const queue=[{b:root,depth:0}];let lower=0,upper=total,cells=0,limited=false;
 async function classify(t,tri,box){
  const crossing=boundary(t,box,tolerance,budget);if(crossing!==false)return null;
  const center=axes.map(k=>(box[k]+box[k+3])/2);
  return pointInClosedShell(center,tri,{tolerance,consume:async()=>--budget.remaining>=0});
 }
 // Breadth-first refinement reduces uncertainty across the entire overlap.
 for(let i=0;i<queue.length;i++){
  if(cells>=maxCells||budget.remaining<=0){limited=true;break;}
  const {b:box,depth}=queue[i],v=volume(box);cells++;
  if(cells%64===0)await yieldControl();
  const x=await classify(ta,a,box);if(x===false){upper-=v;continue;}
  const y=await classify(tb,b,box);if(y===false){upper-=v;continue;}
  if(x===true&&y===true){lower+=v;continue;}
  if(depth>=maxDepth){limited=true;continue;}
  if(queue.length+8>maxCells){limited=true;continue;}
  const mid=axes.map(k=>(box[k]+box[k+3])/2);
  for(let mask=0;mask<8;mask++)queue.push({depth:depth+1,b:[...axes.map(k=>mask&(1<<k)?mid[k]:box[k]),...axes.map(k=>mask&(1<<k)?box[k+3]:mid[k])]});
 }
 return {lowerM3:Math.max(0,Math.min(total,lower)),upperM3:Math.max(lower,Math.min(total,upper)),cells,limited};
}
