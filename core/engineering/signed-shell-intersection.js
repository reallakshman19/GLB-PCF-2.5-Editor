import {materialShells,separatedShellBounds} from './material-shell-topology.js';
import {closedShellGroups} from './closed-shell-containment.js';
import {tetrahedronCell,convexCellIntersectionVolume} from './convex-solid-intersection.js';
const sub=(a,b)=>a.map((v,i)=>v-b[i]),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),axes=[0,1,2];
const bounds=points=>[...axes.map(k=>Math.min(...points.map(p=>p[k]))),...axes.map(k=>Math.max(...points.map(p=>p[k])))];
const overlap=(a,b,eps)=>axes.every(i=>a[i]<=b[i+3]+eps&&b[i]<=a[i+3]+eps);
function compensated(){let sum=0,error=0;return {add(v){const y=v-error,t=sum+y;error=(t-sum)-y;sum=t;},value:()=>sum};}
function cells(triangles,origin,eps,budget){
 const result=[],total=compensated();
 for(const {points} of triangles){
  if(--budget.remaining<0)return null;
  const p=points.map(v=>sub(v,origin)),det=dot(p[0],cross(p[1],p[2])),vol=det/6;
  if(!Number.isFinite(vol))return null;
  if(Math.abs(vol)<=eps**3)continue;
  const vertices=[[0,0,0],...p],cell=tetrahedronCell(vertices);
  if(!cell)return null;
  result.push({cell,sign:Math.sign(vol),bounds:bounds(vertices)});total.add(vol);
 }
 const signed=total.value();if(!Number.isFinite(signed)||Math.abs(signed)<=eps**3)return null;
 return {cells:result,orientation:Math.sign(signed),volume:Math.abs(signed)};
}
// For a consistently oriented, non-self-intersecting closed tessellation,
// the sum of signed tetrahedron indicators equals the shell winding number.
// Integrating the product of the two indicator sums gives intersection
// volume, including reentrant regions and through-holes. No output Boolean
// mesh is implied. Ill-conditioned, incomplete or over-budget work falls
// through to the existing bounded estimate instead of returning a false zero.
export async function signedShellIntersectionVolume(a,b,{tolerance=1e-7,budget={remaining:250000},yieldControl=async()=>{}}={}){
 if(!a.length||!b.length||budget.remaining<=0)return null;
 const groupsA=closedShellGroups(a,tolerance),groupsB=closedShellGroups(b,tolerance);if(!groupsA||!groupsB)return null;
 let A,B;const ctx={eps:tolerance,consume(n){if((budget.remaining-=n)<0)throw Error('Shell topology work exhausted');}};
 try{A=materialShells(groupsA,ctx);B=materialShells(groupsB,ctx);}catch{return null;}
 if(separatedShellBounds(A.bounds,B.bounds,tolerance))return 0;
 const origin=a[0].points[0],aa=cells(A.rows,origin,tolerance,budget),bb=cells(B.rows,origin,tolerance,budget);
 if(!aa||!bb)return null;
 const sum=compensated(),magnitude=compensated();let tested=0;
 for(const x of aa.cells)for(const y of bb.cells){
  if(--budget.remaining<0)return null;if(++tested%256===0)await yieldControl();
  if(!overlap(x.bounds,y.bounds,tolerance))continue;
  const v=convexCellIntersectionVolume(x.cell,y.cell,tolerance,budget);
  if(v===null||!Number.isFinite(v))return null;
  magnitude.add(v);sum.add(x.sign*y.sign*v);
 }
 const value=sum.value()*aa.orientation*bb.orientation,limit=Math.min(aa.volume,bb.volume),roundoff=Math.max(tolerance**3*tested,Number.EPSILON*magnitude.value()*128);
 // Large signed cancellation cannot establish an adequately resolved volume.
 if(!Number.isFinite(value)||value< -roundoff||value>limit+roundoff||roundoff>Math.max(tolerance**3,limit*1e-7))return null;
 return Math.max(0,Math.min(limit,value));
}
