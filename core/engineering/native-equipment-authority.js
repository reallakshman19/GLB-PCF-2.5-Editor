// Native endpoints and explicit owner records must agree; stale metadata cannot cut moved equipment.
import {validEquipmentJoint,validEquipmentJoints,deriveRadialEquipmentJoint,finitePoint,vectorSub,vectorNorm} from './equipment-joint-projection.js';
function nativeEquipmentJointMatches(j,graph){
 const shell=graph?.components?.[j.shellId],nozzle=graph?.components?.[j.nozzleId];
 const outlet=shell?.type==='PIPE'&&nozzle?.type==='OLET';
 if(!outlet&&(shell?.type!=='EQUIPMENT-SHELL'||nozzle?.type!=='NOZZLE'))return false;
 if(outlet){const a=shell.attributes||{},b=nozzle.attributes||{},fraction=Number(b['ENGINEERING-HOST-STATION-FRACTION']);
  if(!a.ROUTE_ID||a.ROUTE_ID!==b.ROUTE_ID||!a.SEGMENT_ID||a.SEGMENT_ID!==b['ENGINEERING-HOST-SEGMENT']||b['ENGINEERING-OUTLET-PROFILE']!=='AUTHORED_STRAIGHT_BORE'||!Number.isFinite(fraction)||fraction<=0||fraction>=1||Math.abs(fraction*j.shellLengthMm-j.stationMm)>1e-6)return false;
 }
 function get(c){
  const d=c.derived?.engineeringGeometry||{},anchors=(c.anchorIds||[]).map(id=>graph.anchors?.[id]).filter(Boolean);
  const at=roles=>anchors.find(a=>roles.includes(a.role))?.point;
  return {...d,ep1:at(['EP1','RUN_IN']),ep2:at(['EP2','RUN_OUT'])};
 }
 const s=get(shell),n=get(nozzle);
 if(![s.ep1,s.ep2,n.ep1,n.ep2].every(finitePoint))return false;
 const matches=q=>q&&q.shellId===j.shellId&&q.nozzleId===j.nozzleId&&['shellLengthMm','stationMm','shellRadiusMm','shellInnerRadiusMm','neckOuterRadiusMm','neckInnerRadiusMm','faceDistanceMm'].every(k=>Math.abs(q[k]-j[k])<=1e-6)&&Math.abs((q.axialSlope??0)-(j.axialSlope??0))<=1e-8&&Math.abs((q.tangentialSlope??0)-(j.tangentialSlope??0))<=1e-8&&vectorNorm(vectorSub(q.axis,j.axis))<=1e-8&&vectorNorm(vectorSub(q.normal,j.normal))<=1e-8;
 const peerShell=validEquipmentJoints(s.equipmentJoints??(s.equipmentJoint?[s.equipmentJoint]:[])),peerNozzle=validEquipmentJoint(n.equipmentJoint);
 if(!peerShell?.some(matches)||!matches(peerNozzle))return false;
 const actual=deriveRadialEquipmentJoint({id:shell.id,type:'EQUIPMENT-SHELL',fixed:true,geometry:s},{id:nozzle.id,type:'NOZZLE',fixed:true,geometry:n,metadata:{shellJoint:{shellId:shell.id}}});
 return matches(actual);
}
export function validateNativeEquipmentGeometry(component,graph,geometry){
 const had=Boolean(geometry.equipmentJoint||geometry.equipmentJoints);
 if(!had)return [];
 const joints=validEquipmentJoints(geometry.equipmentJoints??(geometry.equipmentJoint?[geometry.equipmentJoint]:[]))||[];
 const owned=joints.filter(j=>(['EQUIPMENT-SHELL','PIPE'].includes(component.type)?j.shellId===component.id:['NOZZLE','OLET'].includes(component.type)&&j.nozzleId===component.id)&&nativeEquipmentJointMatches(j,graph));
 delete geometry.equipmentJoint;delete geometry.equipmentJoints;
 if(owned.length===1)geometry.equipmentJoint=owned[0];else if(owned.length>1)geometry.equipmentJoints=owned;
 return !joints.length||owned.length!==joints.length?['Native equipment joint reference or physical endpoint changed; unresolved bore/saddle omitted, authored endpoints retained']:[]; 
}
