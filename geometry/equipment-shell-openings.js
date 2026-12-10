// One analytic trim path for radial and meridional oblique joints.
import {validEquipmentJoints,equipmentBands,finitePoint,vectorSub,vectorScale,vectorAdd,vectorDot,vectorCross,vectorNorm,positive} from '../core/engineering/equipment-joint-projection.js';
export function shellOpeningBuffers(component,radialSegments){
 const g=component?.geometry,joints=validEquipmentJoints(g?.equipmentJoints??(g?.equipmentJoint?[g.equipmentJoint]:[]));
 if(component?.type!=='EQUIPMENT-SHELL'||!joints||!Number.isInteger(radialSegments)||radialSegments<8||!finitePoint(g.ep1)||!finitePoint(g.ep2))return null;
 const first=joints[0],{axis,shellRadiusMm:R,shellInnerRadiusMm:I,shellLengthMm:L}=first;
 if(Math.abs(g.odMm/2-R)>1e-6||Math.abs(g.wallThicknessMm-(R-I))>1e-6||!positive(g.odMm)||!positive(g.wallThicknessMm)||vectorNorm(vectorSub(vectorSub(g.ep2,g.ep1),vectorScale(axis,L)))>1e-6)return null;
 const ref=first.normal,side=vectorCross(axis,ref),n=Math.ceil(radialSegments/4)*4,half=n/2,positions=[],indices=[],TAU=2*Math.PI,wrap=a=>(a%TAU+TAU)%TAU;
 function vertex(x,radius,phi){const p=vectorAdd(vectorAdd(vectorScale(axis,x),vectorScale(ref,radius*Math.cos(phi))),vectorScale(side,radius*Math.sin(phi))),id=positions.length/3;positions.push(p.y*.001,p.z*.001,p.x*.001);return id;}
 function tri(a,b,c,reverse=false){if(a!==b&&b!==c&&a!==c)indices.push(...(reverse?[a,c,b]:[a,b,c]));}
 function strip(lo,hi,reverse=false){for(let i=0;i<lo.length;i++){const k=(i+1)%lo.length;tri(lo[i],lo[k],hi[i],reverse);tri(lo[k],hi[k],hi[i],reverse);}}
 function zip(lo,hi,reverse){const a=lo.slice().sort((u,v)=>u.angle-v.angle),b=hi.slice().sort((u,v)=>u.angle-v.angle);let i=0,k=0;
  const next=(r,j)=>j>=r.length?Infinity:j===r.length-1?r[0].angle+TAU:r[j+1].angle;
  while(i<a.length||k<b.length){const ai=a[i%a.length].id,bk=b[k%b.length].id;if(next(a,i)<=next(b,k)){tri(ai,a[(i+1)%a.length].id,bk,reverse);i++;}else{tri(ai,b[(k+1)%b.length].id,bk,reverse);k++;}}
 }
 const bands=equipmentBands(joints);
 function surface(band,radius,inside,lo,hi){
  const windows=band.joints.map(j=>({j,phi:wrap(Math.atan2(vectorDot(j.normal,side),vectorDot(j.normal,ref)))})).sort((a,b)=>a.phi-b.phi);
  const start=[],end=[],left=[],right=[],startRing=[],endRing=[],holes=new Map();
  function sample(phi,a,b){const i=start.length;start.push(vertex(lo,radius,phi));end.push(vertex(hi,radius,phi));left.push(vertex(a,radius,phi));right.push(a===b?left[i]:vertex(b,radius,phi));startRing.push({angle:wrap(phi),id:start[i]});endRing.push({angle:wrap(phi),id:end[i]});return i;}
  for(let w=0;w<windows.length;w++){
   const {j,phi}=windows[w],next=windows[(w+1)%windows.length],nextPhi=next.phi+(w===windows.length-1?TAU:0),b=j.neckInnerRadiusMm,alpha=Math.asin(b/radius),beta=Math.asin(next.j.neckInnerRadiusMm/radius),q=j.axialSlope??0,k=Math.hypot(1,q),base=j.stationMm,range=[];
   const seam=(angle)=>base+q*(radius*Math.cos(angle)-R);
   for(let i=0;i<=half;i++){const t=-Math.PI/2+Math.PI*i/half,a=Math.asin(b/radius*Math.sin(t)),x=i===0||i===half?0:b*k*Math.cos(t),s=seam(a);range.push(sample(phi+a,s-x,s+x));}
   const hole=range.map(i=>right[i]);for(let i=range.length-2;i>0;i--)hole.push(left[range[i]]);holes.set(j.nozzleId,hole);
   // Count uses the wider outer-radius angular gap on both surfaces, preserving
   // one-to-one end ring and hole boundary connectivity across wall thickness.
   const gap=nextPhi-phi-alpha-beta,count=Math.max(1,Math.ceil((nextPhi-phi-Math.asin(b/R)-Math.asin(next.j.neckInnerRadiusMm/R))*n/TAU));
   const nextSeam=next.j.stationMm+(next.j.axialSlope??0)*(radius*Math.cos(beta)-R);
   for(let i=1;i<count;i++){const t=i/count,s=seam(alpha)+(nextSeam-seam(alpha))*t;sample(phi+alpha+gap*t,s,s);}
  }
  strip(start,left,inside);strip(right,end,inside);return {start,end,startRing,endRing,holes};
 }
 let previous=null;
 for(let i=0;i<bands.length;i++){
  const band=bands[i],lo=i===0?0:band.lo,hi=i===bands.length-1?L:band.hi,o=surface(band,R,false,lo,hi),inner=surface(band,I,true,lo,hi);
  if(previous){zip(previous.o.endRing,o.startRing,false);zip(previous.inner.endRing,inner.startRing,true);}else strip(inner.start,o.start);
  for(const j of band.joints)strip(inner.holes.get(j.nozzleId),o.holes.get(j.nozzleId));
  if(i===bands.length-1)strip(o.end,inner.end);previous={o,inner};
 }
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices),basis:'Analytic multi-opening cylindrical shell trim; axial bands and disjoint angular windows; no weld inference'};
}
