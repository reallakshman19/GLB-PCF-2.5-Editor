import {validEquipmentJoint,validEquipmentJoints,finitePoint,vectorSub,vectorNorm,vectorScale,vectorAdd,vectorCross} from './equipment-joint-projection.js';
import {simpson} from '../../geometry/physical-junction-surfaces.js';
// One near-side cylinder intersection integral in mm, for radial and oblique
// nozzles. The host owns pierced-wall void; the neck owns exterior saddle void.
const eps=1e-6,match=(a,b)=>Math.abs(a-b)<eps;
function section(j){
 const p=j.tangentialSlope??0,q=j.axialSlope??0,T=Math.hypot(1,p),K=Math.hypot(1,q/T),C=j.shellRadiusMm/T,D=j.shellRadiusMm*p/T,face=(j.faceDistanceMm-j.shellRadiusMm)*T*K;
 const hit=(R,u)=>K*(Math.sqrt(R*R-(u-D)**2)-C);
 const disk=(R,r)=>simpson(t=>2*r*r*Math.cos(t)**2*hit(R,r*Math.sin(t)),-Math.PI/2,Math.PI/2,256);
 const patch=(R,r)=>simpson(t=>2*r*r*K*R*Math.cos(t)**2/Math.sqrt(R*R-(r*Math.sin(t)-D)**2),-Math.PI/2,Math.PI/2,256);
 const neck=(R,r)=>Math.PI*r*r*face-disk(R,r);
 const skin=(R,r)=>r*simpson(t=>face-hit(R,r*Math.sin(t)),0,2*Math.PI,256);
 return {disk,patch,neck,skin};
}
export function radialJointQuantities(c){
 const g=c.geometry||{};
 if(!finitePoint(g.ep1)||!finitePoint(g.ep2))return null;
 const delta=vectorSub(g.ep2,g.ep1),L=vectorNorm(delta);
 if(['PIPE','EQUIPMENT-SHELL'].includes(c.type)){
  const rows=validEquipmentJoints(g.equipmentJoints??(g.equipmentJoint?[g.equipmentJoint]:[]));
  if(!rows||rows.some(j=>!match(j.shellLengthMm,L)||!match(j.shellRadiusMm,g.odMm/2)||!match(j.shellRadiusMm-j.shellInnerRadiusMm,g.wallThicknessMm)||vectorNorm(vectorSub(delta,vectorScale(j.axis,L)))>eps))return null;
  const {shellRadiusMm:R,shellInnerRadiusMm:I}=rows[0];let metal=Math.PI*(R*R-I*I)*L,capacity=Math.PI*I*I*L,area=2*Math.PI*R*L;
  for(const j of rows){const {disk,patch}=section(j),b=j.neckInnerRadiusMm,r=j.neckOuterRadiusMm,removed=disk(R,b)-disk(I,b);metal-=removed;capacity+=removed;area-=patch(R,r);}
  return [metal,capacity,area].every(v=>Number.isFinite(v)&&v>0)?{metalVolumeM3:metal*1e-9,capacityM3:capacity*1e-9,externalAreaM2:area*1e-6}:null;
 }
 if(['OLET','NOZZLE'].includes(c.type)){
  const j=validEquipmentJoint(g.equipmentJoint);if(!j)return null;
  const {shellRadiusMm:R,neckOuterRadiusMm:r,neckInnerRadiusMm:b,faceDistanceMm:h}=j,dir=vectorAdd(j.normal,vectorAdd(vectorScale(j.axis,j.axialSlope??0),vectorScale(vectorCross(j.axis,j.normal),j.tangentialSlope??0)));
  if(!match(g.odMm/2,r)||!match(g.wallThicknessMm,r-b)||vectorNorm(vectorSub(delta,vectorScale(dir,h-R)))>eps)return null;
  const {neck,skin}=section(j),outer=neck(R,r),inner=neck(R,b),area=skin(R,r);
  return [outer,inner,area].every(Number.isFinite)&&outer>inner&&inner>0&&area>0?{metalVolumeM3:(outer-inner)*1e-9,capacityM3:inner*1e-9,externalAreaM2:area*1e-6}:null;
 }
 return null;
}
