/** Level-zero mesh topology for native and legacy mesh entities. */
export const isMeshEntity=e=>e.type==='MESH'||(e.type==='POLYLINE'&&Boolean(e.attributes?.flags&80));
export const isPolyfaceIndex=v=>Boolean((v.flags??v.attributes?.flags??0)&128)&&!Boolean((v.flags??v.attributes?.flags??0)&64);
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:(a.z??0)-(b.z??0)});
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const norm=p=>Math.hypot(p.x,p.y,p.z);
export function meshTopology(e){
 const g=e.geometry||{},flags=e.attributes?.flags??0,issues=[],vertices=[],faces=[],hidden=[];
 if(e.type==='MESH'){vertices.push(...(g.vertices||[]));for(const f of g.faces||[]){faces.push(f.slice());hidden.push([]);}if(e.attributes?.meshPayloadError)issues.push(e.attributes.meshPayloadError);}
 else if(flags&64){for(const v of g.vertices||[])if(!isPolyfaceIndex(v))vertices.push(v);for(const v of g.vertices||[])if(isPolyfaceIndex(v)){const refs=(v.faceIndices||[]).filter(Boolean);faces.push(refs.map(n=>Math.abs(n)-1));hidden.push(refs.map(n=>n<0));}}
 else if(flags&16){vertices.push(...(g.vertices||[]));const m=e.attributes?.meshM??0,n=e.attributes?.meshN??0;
  if(!Number.isInteger(m)||!Number.isInteger(n)||m<2||n<2||m*n!==vertices.length)issues.push('invalid-grid-dimensions');
  else for(let i=0;i<(flags&1?m:m-1);i++)for(let j=0;j<(flags&32?n:n-1);j++){const k=(i,j)=>(i%m)*n+(j%n);faces.push([k(i,j),k(i+1,j),k(i+1,j+1),k(i,j+1)]);hidden.push([]);}
 }
 const valid=[],masks=[];faces.forEach((f,i)=>{if(f.length>=3&&new Set(f).size===f.length&&f.every(j=>Number.isInteger(j)&&j>=0&&j<vertices.length)){valid.push(f);masks.push(hidden[i]);}else issues.push('invalid-face-index:'+i);});
 return {vertices,faces:valid,hidden:masks,issues,subdivisionLevel:e.attributes?.subdivisionLevel??0};
}
/** Ear clipping on the dominant plane: preserves concave planar face interiors. */
export function triangulateMeshFace(points){
 if(points.length<3)return [];if(points.length===3)return [points];
 const normal={x:0,y:0,z:0},o=points[0];
 for(let i=0;i<points.length;i++){const c=cross(sub(points[i],o),sub(points[(i+1)%points.length],o));normal.x+=c.x;normal.y+=c.y;normal.z+=c.z;}
 const drop=['x','y','z'].sort((a,b)=>Math.abs(normal[b])-Math.abs(normal[a]))[0],axes=['x','y','z'].filter(k=>k!==drop);
 const q=points.map(p=>({x:p[axes[0]]-o[axes[0]],y:p[axes[1]]-o[axes[1]]}));
 const orient=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
 const scale=q.reduce((m,p)=>Math.max(m,Math.abs(p.x),Math.abs(p.y)),0),eps=scale*scale*1e-12;
 const signed=q.reduce((s,p,i)=>s+p.x*q[(i+1)%q.length].y-p.y*q[(i+1)%q.length].x,0);if(Math.abs(signed)<=eps)return [];
 const sign=Math.sign(signed),ids=q.map((_,i)=>i),out=[];
 while(ids.length>3){let ear=-1;for(let j=0;j<ids.length;j++){const a=ids[(j+ids.length-1)%ids.length],b=ids[j],c=ids[(j+1)%ids.length];if(sign*orient(q[a],q[b],q[c])<=eps)continue;
 if(ids.some(k=>k!==a&&k!==b&&k!==c&&sign*orient(q[a],q[b],q[k])>=-eps&&sign*orient(q[b],q[c],q[k])>=-eps&&sign*orient(q[c],q[a],q[k])>=-eps))continue;
 out.push([points[a],points[b],points[c]]);ear=j;break;}if(ear<0)return [];ids.splice(ear,1);}
 out.push(ids.map(i=>points[i]));return out;
}
export function meshMetrics(topology,transform=p=>p){
 const pts=topology.vertices.map(transform),edgeMap=new Map(),issues=[...topology.issues];let area=0;
 for(const f of topology.faces){const t=triangulateMeshFace(f.map(i=>pts[i]));if(!t.length){issues.push('untriangulatable-face');continue;}
 for(const [a,b,c] of t)area+=norm(cross(sub(b,a),sub(c,a)))/2;
 f.forEach((a,j)=>{const b=f[(j+1)%f.length],key=a<b?a+':'+b:b+':'+a,e=edgeMap.get(key)||{a,b,count:0,balance:0};e.count++;e.balance+=a<b?1:-1;edgeMap.set(key,e);});}
 let boundaryLength=0,edgeLength=0,nonManifold=0,orientationConflicts=0;
 for(const e of edgeMap.values()){const l=norm(sub(pts[e.a],pts[e.b]));edgeLength+=l;if(e.count===1)boundaryLength+=l;if(e.count>2)nonManifold++;if(e.count===2&&e.balance!==0)orientationConflicts++;}
 return {area,boundaryLength,edgeLength,vertexCount:pts.length,faceCount:topology.faces.length,edgeCount:edgeMap.size,nonManifold,orientationConflicts,closed:!issues.length&&edgeMap.size>0&&[...edgeMap.values()].every(e=>e.count===2&&e.balance===0),issues,method:topology.subdivisionLevel?'control-cage-triangulated':'native-mesh-triangulated'};
}
export function transformMeshVertices(e,point){
 const g=e.geometry||{};if(e.type==='MESH'){g.vertices=(g.vertices||[]).map(p=>({...p,...point(p)}));return;}
 const children=e.attributes?.subEntities||[];
 for(let i=0;i<(g.vertices||[]).length;i++){const v=g.vertices[i];if((e.attributes.flags&64)&&isPolyfaceIndex(v))continue;Object.assign(v,point(v));if(children[i]?.geometry?.point)Object.assign(children[i].geometry.point,{x:v.x,y:v.y,z:v.z});}
}
