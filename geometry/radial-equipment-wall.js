// Separate shell and nozzle identities, local model XYZ in scene units.
import {shellOpeningBuffers} from './equipment-shell-openings.js';
import {validEquipmentJoint,finitePoint,vectorSub,vectorScale,vectorAdd,vectorCross,vectorNorm,positive} from '../core/engineering/equipment-joint-projection.js';
export function radialEquipmentWallBuffers(component,radialSegments){
 if(component?.type==='EQUIPMENT-SHELL'||component?.type==='PIPE'&&(component.geometry?.equipmentJoint||component.geometry?.equipmentJoints))return shellOpeningBuffers({...component,type:'EQUIPMENT-SHELL'},radialSegments);
 const g=component?.geometry,j=validEquipmentJoint(g?.equipmentJoint);
 if(!j||!Number.isInteger(radialSegments)||radialSegments<8||!finitePoint(g.ep1)||!finitePoint(g.ep2)||!['NOZZLE','OLET'].includes(component.type))return null;
 const {axis,normal,shellRadiusMm:R,neckOuterRadiusMm:r,neckInnerRadiusMm:b,faceDistanceMm:h}=j,q=j.axialSlope??0,p=j.tangentialSlope??0,T=Math.hypot(1,p),k=Math.hypot(1,q/T),side=vectorCross(axis,normal),expected=vectorScale(vectorAdd(vectorAdd(normal,vectorScale(axis,q)),vectorScale(side,p)),h-R);
 if(!positive(g.odMm)||!positive(g.wallThicknessMm)||Math.abs(g.odMm/2-r)>1e-6||Math.abs(g.wallThicknessMm-(r-b))>1e-6||vectorNorm(vectorSub(vectorSub(g.ep2,g.ep1),expected))>1e-6)return null;
 const n=Math.ceil(radialSegments/4)*4,positions=[],indices=[];
 function vertex(x,y,z){const p=vectorAdd(vectorAdd(vectorScale(axis,x),vectorScale(normal,y-R)),vectorScale(side,z)),id=positions.length/3;positions.push(p.y*.001,p.z*.001,p.x*.001);return id;}
 function tri(a,b,c,reverse=false){if(a!==b&&b!==c&&a!==c)indices.push(...(reverse?[a,c,b]:[a,b,c]));}
 function strip(lo,hi,reverse=false){for(let i=0;i<lo.length;i++){const k=(i+1)%lo.length;tri(lo[i],lo[k],hi[i],reverse);tri(lo[k],hi[k],hi[i],reverse);}}
 function neck(radius,inside){const root=[],face=[],C=R/T,D=R*p/T;
  for(let i=0;i<n;i++){const t=-Math.PI/2+2*Math.PI*i/n,x=radius*Math.cos(t),z=radius*Math.sin(t),u=Math.sqrt(R*R-(z-D)**2)-C,faceU=T*(h-R)-q/T*x/k;
   root.push(vertex(q/T*u+k*x,R+(u-p*z)/T,(p*u+z)/T));face.push(vertex(q*(h-R)+x/k,R+(faceU-p*z)/T,(p*faceU+z)/T));}
  strip(root,face,!inside);return {root,face};}
 const o=neck(r,false),i=neck(b,true);strip(i.root,o.root,true);strip(i.face,o.face);
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices),basis:'Analytic saddle-trimmed radial or spatially inclined nozzle neck; no weld inference'};
}
