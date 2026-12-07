// Conservative containment on a single consistently oriented closed
// tessellated shell. Ambiguous rays or non-manifold/open shells yield unknown.
// This is not a CAD B-rep Boolean or a penetration-volume calculation.
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export function closedTriangleShell(triangles,tolerance=1e-7){
 if(!triangles.length)return false;
 const origin=triangles[0].points[0],vertices=new Map(),edges=new Map(),parents=[];
 const root=i=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;};
 function vertex(p){const k=p.map((v,i)=>Math.round((v-origin[i])/tolerance)).join(',');if(!vertices.has(k))vertices.set(k,vertices.size);return vertices.get(k);}
 for(const {points} of triangles){
  const ids=points.map(vertex);if(new Set(ids).size<3)continue;
  const i=parents.length;parents.push(i);
  for(let k=0;k<3;k++){
   const a=ids[k],b=ids[(k+1)%3],key=Math.min(a,b)+':'+Math.max(a,b),sign=a<b?1:-1,old=edges.get(key);
   if(!old)edges.set(key,{face:i,count:1,sign});
   else{if(old.count!==1||old.sign===sign)return false;old.count++;parents[root(i)]=root(old.face);}
  }
 }
 return parents.length>3&&[...edges.values()].every(e=>e.count===2)&&parents.every((_,i)=>root(i)===root(0));
}
const rays=[[1,.371,.129],[.217,1,.463],[.317,.193,1],[1,-.419,.281]];
// Return null for boundary, degenerate or edge-hit cases. A consensus of two
// independent nonambiguous rays is required to call inside or outside.
export async function pointInClosedShell(point,triangles,{tolerance=1e-7,consume=async()=>true}={}){
 let votes=[];
 for(const direction of rays){
  let count=0,ambiguous=false;
  for(const {points:[a,b,c]} of triangles){
   if(!await consume())return null;
   const e1=sub(b,a),e2=sub(c,a),h=cross(direction,e2),det=dot(e1,h),scale=Math.hypot(...e1)*Math.hypot(...e2);
   if(!scale||Math.abs(det)<=scale*1e-12)continue;
   const f=1/det,s=sub(point,a),u=f*dot(s,h),q=cross(s,e1),v=f*dot(direction,q),t=f*dot(e2,q);
   const eps=1e-9;if(u< -eps||v< -eps||u+v>1+eps||t< -tolerance)continue;
   if(Math.abs(t)<=tolerance)return null;
   if(u<=eps||v<=eps||1-u-v<=eps){ambiguous=true;break;}
   count++;
  }
  if(!ambiguous)votes.push(count%2===1);
 }
 return votes.length>=2&&votes.every(v=>v===votes[0])?votes[0]:null;
}
export const containsBounds=(outer,inner,t)=>[0,1,2].every(i=>outer[i]<=inner[i]+t&&outer[i+3]>=inner[i+3]-t);
