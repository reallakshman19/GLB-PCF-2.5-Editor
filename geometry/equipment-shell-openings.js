// Multi-opening shell surface projection; axial footprint separation preserves fixed terminals.
import {validEquipmentJoints,finitePoint,vectorSub,vectorScale,vectorAdd,vectorDot,vectorCross,vectorNorm,positive} from '../core/engineering/equipment-joint-projection.js';
export function shellOpeningBuffers(component,radialSegments){
 const g=component?.geometry,joints=validEquipmentJoints(g?.equipmentJoints??(g?.equipmentJoint?[g.equipmentJoint]:[]));
 if(component?.type!=='EQUIPMENT-SHELL'||!joints||!Number.isInteger(radialSegments)||radialSegments<8||!finitePoint(g.ep1)||!finitePoint(g.ep2))return null;
 const first=joints[0],{axis,shellRadiusMm:R,shellInnerRadiusMm:I,shellLengthMm:L}=first;
 if(Math.abs(g.odMm/2-R)>1e-6||Math.abs(g.wallThicknessMm-(R-I))>1e-6||!positive(g.odMm)||!positive(g.wallThicknessMm)||vectorNorm(vectorSub(vectorSub(g.ep2,g.ep1),vectorScale(axis,L)))>1e-6)return null;
 const ref=first.normal,refSide=vectorCross(axis,ref),n=Math.ceil(radialSegments/4)*4,half=n/2,around=n,total=half+around,positions=[],indices=[];
 const TAU=2*Math.PI,wrap=a=>(a%TAU+TAU)%TAU;
 function vertex(x,y,z,normal,side){
  const p=vectorAdd(vectorAdd(vectorScale(axis,x),vectorScale(normal,y)),vectorScale(side,z)),id=positions.length/3;
  positions.push(p.y*.001,p.z*.001,p.x*.001);return id;
 }
 function tri(a,b,c,reverse=false){if(a!==b&&b!==c&&a!==c)indices.push(...(reverse?[a,c,b]:[a,b,c]));}
 function strip(lo,hi,reverse=false){for(let i=0;i<lo.length;i++){const k=(i+1)%lo.length;tri(lo[i],lo[k],hi[i],reverse);tri(lo[k],hi[k],hi[i],reverse);}}
 // Each axial band uses an exact analytic hole contour and an independent
 // circumferential sampling phase. Join adjacent rings by ordered angular zipper.
 function zip(lo,hi,reverse){
  const a=lo.slice().sort((u,v)=>u.angle-v.angle),b=hi.slice().sort((u,v)=>u.angle-v.angle);
  let i=0,k=0;
  const next=(r,j)=>j>=r.length?Infinity:j===r.length-1?r[0].angle+TAU:r[j+1].angle;
  while(i<a.length||k<b.length){
   const ai=a[i%a.length].id,bk=b[k%b.length].id;
   if(next(a,i)<=next(b,k)){tri(ai,a[(i+1)%a.length].id,bk,reverse);i++;}
   else{tri(ai,b[(k+1)%b.length].id,bk,reverse);k++;}
  }
 }
 function band(j,radius,inside,index){
  const s=j.stationMm,b=j.neckInnerRadiusMm,normal=j.normal,side=vectorCross(axis,normal),offset=Math.atan2(vectorDot(normal,refSide),vectorDot(normal,ref));
  const low=index===0?0:s-j.neckOuterRadiusMm,high=index===joints.length-1?L:s+j.neckOuterRadiusMm;
  const alpha=Math.asin(b/radius),start=[],end=[],left=[],right=[],hole=[],startRing=[],endRing=[];
  for(let i=0;i<total;i++){
   const inHole=i<=half,t=-Math.PI/2+Math.PI*i/half,phi=inHole?Math.asin(b/radius*Math.sin(t)):alpha+(TAU-2*alpha)*(i-half)/around;
   const y=radius*Math.cos(phi),z=radius*Math.sin(phi),x=inHole&&i>0&&i<half?b*Math.cos(t):0,angle=wrap(phi+offset);
   start.push(vertex(low,y,z,normal,side));end.push(vertex(high,y,z,normal,side));
   left.push(vertex(s-x,y,z,normal,side));right.push(x===0?left[left.length-1]:vertex(s+x,y,z,normal,side));
   startRing.push({angle,id:start[start.length-1]});endRing.push({angle,id:end[end.length-1]});
  }
  strip(start,left,inside);strip(right,end,inside);
  for(let i=0;i<=half;i++)hole.push(right[i]);for(let i=half-1;i>0;i--)hole.push(left[i]);
  return {start,end,hole,startRing,endRing};
 }
 let previous=null;
 for(const [i,j] of joints.entries()){
  const o=band(j,R,false,i),inner=band(j,I,true,i);
  if(previous){zip(previous.o.endRing,o.startRing,false);zip(previous.inner.endRing,inner.startRing,true);}
  else strip(inner.start,o.start);
  strip(inner.hole,o.hole);
  if(i===joints.length-1)strip(o.end,inner.end);
  previous={o,inner};
 }
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices),basis:'Axially separated radial through-bores in authored cylindrical shell; analytic hole contours, tessellated wall; no weld inference'};
}
