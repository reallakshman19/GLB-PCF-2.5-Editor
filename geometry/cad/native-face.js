/** Native face ordering, shared by display, picking and measurement. */
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:(a.z??0)-(b.z??0)});
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const norm=p=>Math.hypot(p.x,p.y,p.z??0);
export function faceTopology(type,points){
 if(!Array.isArray(points)||points.length<3)return {boundary:[],triangles:[]};
 const [a,b,c,d=c]=points,quad=norm(sub(c,d))>0;
 const boundary=quad?(type==='3DFACE'?[a,b,c,d]:[a,b,d,c]):[a,b,c];
 const triangles=quad?[[boundary[0],boundary[1],boundary[2]],[boundary[0],boundary[2],boundary[3]]]:[[a,b,c]];
 return {boundary,triangles};
}
export function faceMetrics(type,points){
 const {boundary,triangles}=faceTopology(type,points);
 return {area:triangles.reduce((s,[a,b,c])=>s+norm(cross(sub(b,a),sub(c,a)))/2,0),
 perimeter:boundary.reduce((s,p,i)=>s+norm(sub(p,boundary[(i+1)%boundary.length])),0)};
}
