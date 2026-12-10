// Physical shell and neck meshes have separate, closed boundaries and source identities.
import {shellOpeningBuffers} from './equipment-shell-openings.js';
import {validEquipmentJoint,finitePoint,vectorSub,vectorScale,vectorAdd,vectorCross,vectorNorm,positive} from '../core/engineering/equipment-joint-projection.js';
export function radialEquipmentWallBuffers(component,radialSegments){
 if(component?.type==='EQUIPMENT-SHELL')return shellOpeningBuffers(component,radialSegments);
 const g=component?.geometry,j=validEquipmentJoint(g?.equipmentJoint);
 if(!j||!Number.isInteger(radialSegments)||radialSegments<8||!finitePoint(g.ep1)||!finitePoint(g.ep2)||component.type!=='NOZZLE')return null;
 const {axis,normal,shellRadiusMm:R,neckOuterRadiusMm:r,neckInnerRadiusMm:b,faceDistanceMm:h}=j;
 if(!positive(g.odMm)||!positive(g.wallThicknessMm)||Math.abs(g.odMm/2-r)>1e-6||Math.abs(g.wallThicknessMm-(r-b))>1e-6||vectorNorm(vectorSub(vectorSub(g.ep2,g.ep1),vectorScale(normal,h-R)))>1e-6)return null;
 const side=vectorCross(axis,normal),n=Math.ceil(radialSegments/4)*4,positions=[],indices=[];
 function vertex(x,y,z){const p=vectorAdd(vectorAdd(vectorScale(axis,x),vectorScale(normal,y-R)),vectorScale(side,z)),id=positions.length/3;positions.push(p.y*.001,p.z*.001,p.x*.001);return id;}
 function tri(a,b,c,reverse=false){if(a!==b&&b!==c&&a!==c)indices.push(...(reverse?[a,c,b]:[a,b,c]));}
 function strip(lo,hi,reverse=false){for(let i=0;i<lo.length;i++){const k=(i+1)%lo.length;tri(lo[i],lo[k],hi[i],reverse);tri(lo[k],hi[k],hi[i],reverse);}}
 function neck(radius,inside){
  const root=[],face=[];
  for(let i=0;i<n;i++){const t=-Math.PI/2+2*Math.PI*i/n,x=radius*Math.cos(t),z=radius*Math.sin(t);root.push(vertex(x,Math.sqrt(R*R-z*z),z));face.push(vertex(x,h,z));}
  strip(root,face,!inside);return {root,face};
 }
 const o=neck(r,false),i=neck(b,true);
 strip(i.root,o.root,true);strip(i.face,o.face);
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices),basis:'Radial saddle-trimmed authored nozzle neck; no weld inference'};
}
