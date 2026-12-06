import {bulgeArc} from './native-curves.js';
/** Presentation tessellation of a planar native wide polyline. Width interpolates
 * along its original line/arc parameter. Apply occurrence affine AFTER constructing
 * the local stroke. Butt caps, bevel joins and a bounded angular tessellation.
 * Native source geometry, centerline length and section calculations are unchanged.
 */
export function polylineStroke(entity,{arcSegments=72,miterLimit=4}={}){
 const g=entity.geometry||{},v=g.vertices||[];
 if(v.length<2||g.is3D||(entity.attributes?.flags&(8|16|64)))return {polygons:[],triangles:[],approximate:false};
 const variable=v.some(p=>p.startWidth>0||p.endWidth>0);
 const width=(p,k)=>{
  const value=entity.type==='LWPOLYLINE'?(variable?p[k]??0:g.constantWidth??0):
   (p.rawTags?.some(t=>t.code===(k==='startWidth'?40:41))||p[k]>0?p[k]??0:g[k]??0);
  return Math.max(0,Number(value)||0);
 };
 const polys=[],ends=[],wideSegments=[],count=g.closed?v.length:v.length-1,subdiv=Math.max(12,Math.min(1024,Math.trunc(arcSegments)||72));
 const point=(x,y,z)=>({x,y,z}),cross=(a,b)=>a.x*b.y-a.y*b.x,sub=(a,b)=>point(a.x-b.x,a.y-b.y,0);
 const push=poly=>{if(poly.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)||!Number.isFinite(p.z)))return;polys.push(poly);};
 for(let i=0;i<count;i++){
  const a=v[i],b=v[(i+1)%v.length],z=g.elevation??a.z??0,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy),w0=width(a,'startWidth'),w1=width(a,'endWidth');
  if(!len||!(w0||w1)){ends.push(null);continue;}
  wideSegments.push(i);
  const arc=bulgeArc({...a,z},{...b,z},Number(a.bulge)||0);
  const samples=arc?Math.max(2,Math.ceil(Math.abs(arc.sweep)/(2*Math.PI)*subdiv)):1;
  const pair=t=>{
   let x=a.x+dx*t,y=a.y+dy*t,tx=dx/len,ty=dy/len;
   if(arc){const angle=arc.startAngle+arc.sweep*t,sign=Math.sign(arc.sweep);x=arc.center.x+arc.radius*Math.cos(angle);y=arc.center.y+arc.radius*Math.sin(angle);tx=-Math.sin(angle)*sign;ty=Math.cos(angle)*sign;}
   const w=(w0+(w1-w0)*t)/2;
   return {center:point(x,y,z),left:point(x-ty*w,y+tx*w,z),right:point(x+ty*w,y-tx*w,z),tangent:{x:tx,y:ty},w};
  };
  const first=pair(0);let prev=first;
  for(let j=1;j<=samples;j++){const next=pair(j/samples);push([prev.left,prev.right,next.right,next.left]);prev=next;}
  ends.push({first,last:prev});
 }
 for(let i=0;i<(g.closed?count:count-1);i++){
  const a=ends[i]?.last,b=ends[(i+1)%count]?.first;if(!a||!b)continue;
  const center=a.center,turn=cross(a.tangent,b.tangent);
  // Fill the outer corner, using the intersection of offset support rays if
  // it lies within the miter limit; otherwise a bevel. Inner strips overlap.
  if(Math.abs(turn)<1e-12)continue;
  const q=turn>0?a.right:a.left,r=turn>0?b.right:b.left;
  const t=cross(sub(r,q),b.tangent)/turn,m=point(q.x+t*a.tangent.x,q.y+t*a.tangent.y,q.z);
  if(Math.hypot(m.x-center.x,m.y-center.y)<=Math.max(a.w,b.w)*Math.max(1,miterLimit))push([center,q,m,r]);
  else push([center,q,r]);
 }
 const triangles=polys.flatMap(p=>p.slice(1,-1).map((_,i)=>[p[0],p[i+1],p[i+2]]));
 return {polygons:polys,triangles,wideSegments,approximate:polys.length>0,method:'native-width-tessellation'};
}
