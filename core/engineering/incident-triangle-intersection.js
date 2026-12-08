// Distinguish legitimate welded incidence from overlapping triangle interiors.
function sub(a,b){return a.map((v,i)=>v-b[i]);}
function dot(a,b){return a.reduce((s,v,i)=>s+v*b[i],0);}
function cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function at(a,b,t){return a.map((v,i)=>v+t*(b[i]-v));}
function distToSegment(p,a,b){const d=sub(b,a),den=dot(d,d);return Math.hypot(...sub(p,den?at(a,b,Math.max(0,Math.min(1,dot(sub(p,a),d)/den))):a));}
function triangleEdgeWitness(a,b,tri,eps){
 const e=sub(tri[1],tri[0]),f=sub(tri[2],tri[0]),raw=cross(e,f),mag=Math.hypot(...raw);if(!(mag>0))return [];
 const n=raw.map(v=>v/mag),da=dot(sub(a,tri[0]),n),db=dot(sub(b,tri[0]),n),side=[];
 for(let i=0;i<3;i++){
  const p=tri[i],edge=sub(tri[(i+1)%3],p),length=Math.hypot(...edge);if(!length)return [];
  const inward=cross(n,edge).map(v=>v/length);side.push(x=>dot(sub(x,p),inward));
 }
 if(Math.abs(da)<=eps&&Math.abs(db)<=eps){
  // Clip the coplanar segment to the triangle, not its extended lines.
  let lo=0,hi=1;
  for(const s of side){const x=s(a),y=s(b);if(x< -eps&&y< -eps)return [];if((x< -eps)!==(y< -eps)){const t=(-eps-x)/(y-x);if(x< -eps)lo=Math.max(lo,t);else hi=Math.min(hi,t);}}
  return lo<=hi?[at(a,b,lo),at(a,b,hi)]:[];
 }
 if(da>eps&&db>eps||da< -eps&&db< -eps)return [];
 const t=da===db?0:Math.max(0,Math.min(1,da/(da-db))),p=at(a,b,t);
 return side.every(s=>s(p)>=-eps)?[p]:[];
}
export function incidentTrianglesCross(a,b,eps){
 const common=[];b=b.map(q=>{const p=a.find(p=>Math.hypot(...sub(p,q))<=eps);if(p&&!common.includes(p))common.push(p);return p||q;});
 if(!common.length)return null;
 if(common.length===3)return true;
 // Weld common points exactly. A noncoplanar pair sharing an entire edge
 // can intersect only on that edge. For coplanar pairs use signed sides.
 const scale=Math.max(...[a,b].flatMap(t=>t.map((p,i)=>Math.hypot(...sub(t[(i+1)%3],p))))),roundoff=Math.max(scale*Number.EPSILON*128,eps*1e-6);
 if(common.length===2){const [u,v]=common,edge=sub(v,u),l=Math.hypot(...edge),c=a.find(p=>!common.includes(p)),d=b.find(p=>!common.includes(p));if(!c||!d||!l)return true;const n=cross(edge,sub(c,u)),mag=Math.hypot(...n);if(!mag)return false;
  if(Math.abs(dot(n,sub(d,u)))/mag>roundoff)return false;
  return dot(n,cross(edge,sub(d,u)))>mag*l*roundoff;
 }
 // A shared vertex is permitted, not an entire face. Use floating-point
 // roundoff, not the much larger weld tolerance, for clipping: an epsilon
 // expanded acute triangle can otherwise report a distant false witness.
 const outside=p=>(common.length===1?Math.hypot(...sub(p,common[0])):distToSegment(p,common[0],common[1]))>eps*8;
 for(const [left,right] of [[a,b],[b,a]])for(let i=0;i<3;i++)if(triangleEdgeWitness(left[i],left[(i+1)%3],right,roundoff).some(outside))return true;
 return false;
}
