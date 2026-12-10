// Physical shell and neck meshes have separate, closed boundaries and source identities.
import {validEquipmentJoint,finitePoint,vectorSub,vectorScale,vectorAdd,vectorCross,vectorNorm,positive} from '../core/engineering/equipment-joint-projection.js';
export function radialEquipmentWallBuffers(component,radialSegments){
 const g=component?.geometry,j=validEquipmentJoint(g?.equipmentJoint);
 if(!j||!Number.isInteger(radialSegments)||radialSegments<8||!finitePoint(g.ep1)||!finitePoint(g.ep2))return null;
 const {axis,normal,shellLengthMm:L,stationMm:station,shellRadiusMm:R,shellInnerRadiusMm:I,neckOuterRadiusMm:r,neckInnerRadiusMm:b,faceDistanceMm:h}=j;
 const shell=component.type==='EQUIPMENT-SHELL',nozzle=component.type==='NOZZLE';
 if(!shell&&!nozzle)return null;
 const expected=shell?vectorScale(axis,L):vectorScale(normal,h-R),outer=shell?R:r,inner=shell?I:b;
 if(!positive(g.odMm)||!positive(g.wallThicknessMm)||Math.abs(g.odMm/2-outer)>1e-6||Math.abs(g.wallThicknessMm-(outer-inner))>1e-6||vectorNorm(vectorSub(vectorSub(g.ep2,g.ep1),expected))>1e-6)return null;
 const side=vectorCross(axis,normal),n=Math.ceil(radialSegments/4)*4,half=n/2,positions=[],indices=[];
 function vertex(x,y,z){
  const p=vectorAdd(vectorAdd(vectorScale(axis,x+(shell?station:0)),vectorScale(normal,y-(nozzle?R:0))),vectorScale(side,z));
  const id=positions.length/3;positions.push(p.y*.001,p.z*.001,p.x*.001);return id;
 }
 function tri(a,b,c,reverse=false){if(a!==b&&b!==c&&a!==c)indices.push(...(reverse?[a,c,b]:[a,b,c]));}
 function strip(lo,hi,reverse=false){for(let i=0;i<lo.length;i++){const k=(i+1)%lo.length;tri(lo[i],lo[k],hi[i],reverse);tri(lo[k],hi[k],hi[i],reverse);}}
 if(shell){
  function surface(radius,inside){
   const alpha=Math.asin(b/radius),start=[],end=[],left=[],right=[],hole=[];
   for(let i=0;i<n;i++){
    const inHole=i<=half,t=-Math.PI/2+Math.PI*i/half,phi=inHole?Math.asin(b/radius*Math.sin(t)):alpha+(2*Math.PI-2*alpha)*(i-half)/half;
    const y=radius*Math.cos(phi),z=radius*Math.sin(phi),x=inHole&&i>0&&i<half?b*Math.cos(t):0;
    start.push(vertex(-station,y,z));end.push(vertex(L-station,y,z));left.push(vertex(-x,y,z));right.push(x===0?left[left.length-1]:vertex(x,y,z));
   }
   strip(start,left,inside);strip(right,end,inside);
   for(let i=0;i<=half;i++)hole.push(right[i]);for(let i=half-1;i>0;i--)hole.push(left[i]);
   return {start,end,hole};
  }
  const o=surface(R,false),i=surface(I,true);
  strip(i.start,o.start);strip(o.end,i.end);strip(i.hole,o.hole);
 }else{
  function neck(radius,inside){
   const root=[],face=[];
   for(let i=0;i<n;i++){const t=-Math.PI/2+2*Math.PI*i/n,x=radius*Math.cos(t),z=radius*Math.sin(t);root.push(vertex(x,Math.sqrt(R*R-z*z),z));face.push(vertex(x,h,z));}
   strip(root,face,!inside);return {root,face};
  }
  const o=neck(r,false),i=neck(b,true);
  strip(i.root,o.root,true);strip(i.face,o.face);
 }
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices),basis:shell?'Radial through-bore in authored cylindrical shell; no weld inference':'Radial saddle-trimmed authored nozzle neck; no weld inference'};
}
