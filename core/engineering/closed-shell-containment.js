// Conservative containment on a single consistently oriented closed
// tessellated shell. Ambiguous rays or non-manifold/open shells yield unknown.
// This is not a CAD B-rep Boolean or a penetration-volume calculation.
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export function closedTriangleShell(triangles,tolerance=1e-7){return Boolean(closedShellGroups(triangles,tolerance)?.length===1);}
// Edge-connected closed boundary groups, preserving the authored relative
// winding of cavity and exterior shells. Weld across neighboring bins.
export function closedShellGroups(triangles,tolerance=1e-7){
 if(!triangles.length||!(tolerance>=0&&Number.isFinite(tolerance)))return null;
 const origin=triangles[0].points[0],vertices=new Map(),points=[],edges=new Map(),parents=[],faces=[];
 const root=i=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;};
 function vertex(p){if(tolerance===0){const k=p.join(',');if(vertices.has(k))return vertices.get(k);const id=points.length;vertices.set(k,id);points.push(p);return id;}const q=p.map((v,i)=>Math.floor((v-origin[i])/tolerance));for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){const k=[q[0]+x,q[1]+y,q[2]+z].join(',');for(const id of vertices.get(k)||[])if(Math.hypot(...sub(points[id],p))<=tolerance)return id;}const id=points.length,k=q.join(',');points.push(p);if(!vertices.has(k))vertices.set(k,[]);vertices.get(k).push(id);return id;}
 for(const face of triangles){
  if(face.points.length!==3||face.points.some(p=>p.length!==3||!p.every(Number.isFinite)))return null;
  const ids=face.points.map(vertex);if(new Set(ids).size<3)return null;
  const i=parents.length;parents.push(i);faces.push(face);
  for(let k=0;k<3;k++){
   const a=ids[k],b=ids[(k+1)%3],key=Math.min(a,b)+':'+Math.max(a,b),sign=a<b?1:-1,old=edges.get(key);
   if(!old)edges.set(key,{face:i,count:1,sign});
   else{if(old.count!==1||old.sign===sign)return null;old.count++;parents[root(i)]=root(old.face);}
  }
 }
 if(parents.length<=3||![...edges.values()].every(e=>e.count===2))return null;
 const groups=new Map();for(let i=0;i<faces.length;i++){const id=root(i);if(!groups.has(id))groups.set(id,[]);groups.get(id).push(faces[i]);}
 return [...groups.values()].every(g=>g.length>3)?[...groups.values()]:null;
}
// Preserve already closed authored shells before any numerical welding.
export const authoredShellGroups=(rows,tolerance)=>closedShellGroups(rows,0)||closedShellGroups(rows,tolerance);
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
