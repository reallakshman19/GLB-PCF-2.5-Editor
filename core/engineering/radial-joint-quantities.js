import {validEquipmentJoint,validEquipmentJoints,finitePoint,vectorSub,vectorNorm,vectorScale} from './equipment-joint-projection.js';
import {simpson} from '../../geometry/physical-junction-surfaces.js';
// Integrate near-side radial cylinder intersection, in mm. The host owns
// the pierced-wall void; outlet capacity begins on host outer saddle.
// Numerical integration is independent of display tessellation resolution.
const diskIntegral=(R,r)=>simpson(t=>2*r*r*Math.cos(t)**2*Math.sqrt(R*R-r*r*Math.sin(t)**2),-Math.PI/2,Math.PI/2,256);
const shellPatch=(R,r)=>simpson(t=>2*r*r*R*Math.cos(t)**2/Math.sqrt(R*R-r*r*Math.sin(t)**2),-Math.PI/2,Math.PI/2,256);
const radial=j=>!(j.axialSlope||j.tangentialSlope);
const eps=1e-6,match=(a,b)=>Math.abs(a-b)<eps;
export function radialJointQuantities(c){
 const g=c.geometry||{};
 if(!finitePoint(g.ep1)||!finitePoint(g.ep2))return null;
 const delta=vectorSub(g.ep2,g.ep1),L=vectorNorm(delta);
 if(c.type==='PIPE'){
  const rows=validEquipmentJoints(g.equipmentJoints??(g.equipmentJoint?[g.equipmentJoint]:[]));
  if(!rows||rows.some(j=>!radial(j)||!match(j.shellLengthMm,L)||!match(j.shellRadiusMm,g.odMm/2)||!match(j.shellRadiusMm-j.shellInnerRadiusMm,g.wallThicknessMm)||vectorNorm(vectorSub(delta,vectorScale(j.axis,L)))>eps))return null;
  const {shellRadiusMm:R,shellInnerRadiusMm:I}=rows[0];let metal=Math.PI*(R*R-I*I)*L,capacity=Math.PI*I*I*L,area=2*Math.PI*R*L;
  for(const j of rows){const b=j.neckInnerRadiusMm,r=j.neckOuterRadiusMm,removed=diskIntegral(R,b)-diskIntegral(I,b);metal-=removed;capacity+=removed;area-=shellPatch(R,r);}
  return metal>0&&capacity>0&&area>0?{metalVolumeM3:metal*1e-9,capacityM3:capacity*1e-9,externalAreaM2:area*1e-6}:null;
 }
 if(c.type==='OLET'){
  const j=validEquipmentJoint(g.equipmentJoint);if(!j||!radial(j))return null;
  const {shellRadiusMm:R,neckOuterRadiusMm:r,neckInnerRadiusMm:b,faceDistanceMm:h}=j;
  if(!match(g.odMm/2,r)||!match(g.wallThicknessMm,r-b)||vectorNorm(vectorSub(delta,vectorScale(j.normal,h-R)))>eps)return null;
  const outer=Math.PI*r*r*h-diskIntegral(R,r),inner=Math.PI*b*b*h-diskIntegral(R,b),area=r*simpson(t=>h-Math.sqrt(R*R-r*r*Math.sin(t)**2),0,2*Math.PI,256);
  return outer>inner&&inner>0&&area>0?{metalVolumeM3:(outer-inner)*1e-9,capacityM3:inner*1e-9,externalAreaM2:area*1e-6}:null;
 }
 return null;
}
