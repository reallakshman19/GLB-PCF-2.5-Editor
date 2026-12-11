import {radialOpeningRelation} from './radial-opening-clearance.js';
// Current authored geometry owns equipment joints; no inferred weld or material.
export function finitePoint(p){return p&&[p.x,p.y,p.z].every(Number.isFinite);}
export function vectorSub(a,b){return {x:a.x-b.x,y:a.y-b.y,z:a.z-b.z};}
export function vectorScale(a,k){return {x:a.x*k,y:a.y*k,z:a.z*k};}
export function vectorAdd(a,b){return {x:a.x+b.x,y:a.y+b.y,z:a.z+b.z};}
export function vectorDot(a,b){return a.x*b.x+a.y*b.y+a.z*b.z;}
export function vectorCross(a,b){return {x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x};}
export function vectorNorm(a){return Math.hypot(a.x,a.y,a.z);}
export function positive(v){return Number.isFinite(v)&&v>0;}
export function jointSection(j,radius,b){
 const R=j.shellRadiusMm,p=j.tangentialSlope??0,q=j.axialSlope??0,T=Math.hypot(1,p),theta=Math.atan(p),D=R*p/T,C=R/T,K=Math.hypot(1,q/T);
 const low=(-b-D)/radius,high=(b-D)/radius;
 if(!(low>-1&&high<1))return null; // entire bore/neck contour must intersect the near cylindrical surface
 const phi=u=>theta+Math.asin((u-D)/radius),seam=u=>j.stationMm+q/T*(Math.sqrt(radius*radius-(u-D)**2)-C);
 const ulo=-b-D,uhi=b-D,closest=ulo<=0&&uhi>=0?0:Math.min(Math.abs(ulo),Math.abs(uhi)),furthest=Math.max(Math.abs(ulo),Math.abs(uhi));
 const zmin=Math.sqrt(radius*radius-furthest*furthest),zmax=Math.sqrt(radius*radius-closest*closest),a=j.stationMm+q/T*(zmin-C),d=j.stationMm+q/T*(zmax-C);
 return {lo:phi(-b),hi:phi(b),phi,seam,K,minStation:Math.min(a,d)-b*K,maxStation:Math.max(a,d)+b*K};
}
export function jointFootprint(j){
 const {shellRadiusMm:R,shellInnerRadiusMm:I,neckOuterRadiusMm:r,neckInnerRadiusMm:b}=j,outer=jointSection(j,R,r),inner=jointSection(j,I,b);
 if(!outer||!inner)return null;
 return {lo:Math.min(outer.minStation,inner.minStation),hi:Math.max(outer.maxStation,inner.maxStation),alpha:Math.max(Math.abs(outer.lo),Math.abs(outer.hi),Math.abs(inner.lo),Math.abs(inner.hi))};
}
export function validEquipmentJoint(j){
 if(!j||j.version!==1||typeof j.shellId!=='string'||typeof j.nozzleId!=='string'||!j.shellId||!j.nozzleId||!finitePoint(j.axis)||!finitePoint(j.normal))return null;
 const {shellLengthMm:L,stationMm:s,shellRadiusMm:R,shellInnerRadiusMm:I,neckOuterRadiusMm:r,neckInnerRadiusMm:b,faceDistanceMm:h}=j,q=j.axialSlope??0,p=j.tangentialSlope??0,T=Math.hypot(1,p),K=Math.hypot(1,q/T);
 if(![L,s,R,I,r,b,h].every(positive)||!Number.isFinite(q)||!Number.isFinite(p)||!(R>I&&R>r&&I>b&&r>b&&h>R&&R/T+T*(h-R)-r*Math.abs(q/T)/K>R)||Math.abs(vectorNorm(j.axis)-1)>1e-8||Math.abs(vectorNorm(j.normal)-1)>1e-8||Math.abs(vectorDot(j.axis,j.normal))>1e-8)return null;
 const f=jointFootprint(j);if(!f||!(f.lo>0&&f.hi<L))return null;
 return {version:1,shellId:j.shellId,nozzleId:j.nozzleId,axis:{...j.axis},normal:{...j.normal},shellLengthMm:L,stationMm:s,shellRadiusMm:R,shellInnerRadiusMm:I,neckOuterRadiusMm:r,neckInnerRadiusMm:b,faceDistanceMm:h,...(q!==0?{axialSlope:q}:{}),...(p!==0?{tangentialSlope:p}:{})};
}
export function deriveRadialEquipmentJoint(shell,nozzle){
 const s=shell?.geometry,n=nozzle?.geometry;
 if(shell?.type!=='EQUIPMENT-SHELL'||shell.fixed!==true||nozzle?.type!=='NOZZLE'||nozzle.fixed!==true||nozzle.metadata?.shellJoint?.shellId!==shell.id||![s?.ep1,s?.ep2,n?.ep1,n?.ep2].every(finitePoint))return null;
 if(![s.odMm,s.wallThicknessMm,n.odMm,n.wallThicknessMm].every(positive)||[s.ep1,s.ep2,n.ep1,n.ep2].some(p=>p.elevationBasis==='UNRESOLVED'))return null;
 const d=vectorSub(s.ep2,s.ep1),L=vectorNorm(d);if(!positive(L))return null;
 const axis=vectorScale(d,1/L),root=vectorSub(n.ep1,s.ep1),station=vectorDot(root,axis),radial=vectorSub(root,vectorScale(axis,station)),R=s.odMm/2;
 if(Math.abs(vectorNorm(radial)-R)>1e-6)return null;
 const normal=vectorScale(radial,1/R),face=vectorSub(n.ep2,n.ep1),axial=vectorDot(face,axis),outward=vectorDot(face,normal);
 if(!(outward>1e-6))return null;
 const tangential=vectorDot(face,vectorCross(axis,normal));
 return validEquipmentJoint({version:1,shellId:shell.id,nozzleId:nozzle.id,axis,normal,shellLengthMm:L,stationMm:station,shellRadiusMm:R,shellInnerRadiusMm:R-s.wallThicknessMm,neckOuterRadiusMm:n.odMm/2,neckInnerRadiusMm:n.odMm/2-n.wallThicknessMm,faceDistanceMm:R+outward,axialSlope:axial/outward,tangentialSlope:tangential/outward});
}
export function angularConflict(a,b){
 const angle=Math.atan2(vectorNorm(vectorCross(a.normal,b.normal)),vectorDot(a.normal,b.normal));
 return angle<=jointFootprint(a).alpha+jointFootprint(b).alpha+1e-10;
}
export function equipmentBands(joints){
 const sorted=joints.map(j=>({j,...jointFootprint(j)})).sort((a,b)=>a.lo-b.lo||a.j.nozzleId.localeCompare(b.j.nozzleId)),bands=[];
 for(const item of sorted){let band=bands[bands.length-1];if(!band||item.lo>band.hi+1e-6){band={lo:item.lo,hi:item.hi,joints:[]};bands.push(band);}band.hi=Math.max(band.hi,item.hi);band.joints.push(item.j);}
 return bands;
}
export function equipmentOpeningConflicts(candidates){
 const rows=candidates.filter(Boolean),conflicts=[];for(const band of equipmentBands(rows))for(let i=0;i<band.joints.length;i++)for(let k=i+1;k<band.joints.length;k++){const a=band.joints[i],b=band.joints[k];if(angularConflict(a,b))conflicts.push({a:a.nozzleId,b:b.nozzleId,...radialOpeningRelation(a,b)});}return conflicts;
}
export function nonoverlappingEquipmentJoints(candidates){
 const rows=candidates.filter(Boolean),bad=new Set();for(const band of equipmentBands(rows))for(let i=0;i<band.joints.length;i++)for(let k=i+1;k<band.joints.length;k++){const a=band.joints[i],b=band.joints[k];if(angularConflict(a,b)&&(band.joints.some(j=>Math.abs(j.axialSlope??0)>1e-8||Math.abs(j.tangentialSlope??0)>1e-8)||radialOpeningRelation(a,b).status!=='SEPARATE_CONTOURS')){bad.add(a.nozzleId);bad.add(b.nozzleId);}}
 // Interacting windows are admitted only for proven separate radial contours.
 return rows.filter(j=>!bad.has(j.nozzleId)).sort((a,b)=>a.stationMm-b.stationMm||a.nozzleId.localeCompare(b.nozzleId));
}
export function validEquipmentJoints(input){
 if(!Array.isArray(input)||!input.length)return null;
 const rows=input.map(validEquipmentJoint);if(rows.some(x=>!x))return null;
 const first=rows[0],ids=new Set();
 for(const j of rows){if(ids.has(j.nozzleId)||j.shellId!==first.shellId||Math.abs(j.shellLengthMm-first.shellLengthMm)>1e-6||Math.abs(j.shellRadiusMm-first.shellRadiusMm)>1e-6||Math.abs(j.shellInnerRadiusMm-first.shellInnerRadiusMm)>1e-6||vectorNorm(vectorSub(j.axis,first.axis))>1e-8)return null;ids.add(j.nozzleId);}
 const accepted=nonoverlappingEquipmentJoints(rows);return accepted.length===rows.length?accepted:null;
}
export function projectEquipmentJoints(rows){
 const groups=new Map(),shells=new Map(),changes=new Map();
 for(const c of rows){if(c.type==='EQUIPMENT-SHELL')shells.set(c.id,c);const id=c.type==='NOZZLE'&&c.metadata?.shellJoint?.shellId;if(id){if(!groups.has(id))groups.set(id,[]);groups.get(id).push(c);}}
 if(!groups.size)return rows;
 const modeled='Physical shell bore and saddle are tessellated for radial or spatially inclined nozzle; weld, reinforcement, heads and pressure qualification are not inferred.';
 function set(c,joints,warning){
  if(!c)return;const g={...c.geometry};delete g.equipmentJoint;delete g.equipmentJoints;
  if(joints.length===1)g.equipmentJoint=joints[0];else if(joints.length>1)g.equipmentJoints=joints;
  const previous=[...(c.warnings||[]),...(c.metadata?.warnings||[])];
  const warnings=[...new Set(previous.filter(w=>!String(w).startsWith('Shell penetration and weld are not represented')&&!String(w).startsWith('Open cylindrical shell only; heads, penetrations')&&!String(w).startsWith('Shell wall unresolved; inner intersection unavailable')).concat(warning))];
  changes.set(c.id,{...c,geometry:g,warnings,attributes:{...c.attributes,'ENGINEERING-WARNING':warnings.join('; ')},metadata:{...c.metadata,warnings}});
 }
 for(const [id,nozzles] of groups){const shell=shells.get(id),candidates=nozzles.map(n=>shell&&deriveRadialEquipmentJoint(shell,n)),accepted=nonoverlappingEquipmentJoints(candidates),conflicts=equipmentOpeningConflicts(candidates),byId=new Map(accepted.map(j=>[j.nozzleId,j])),invalid=nozzles.filter(n=>!byId.has(n.id)).map(n=>n.id);
  set(shell,accepted,[...conflicts.map(c=>c.a+' / '+c.b+': '+(c.status==='SEPARATE_CONTOURS'?(byId.has(c.a)&&byId.has(c.b)?'Physical radial opening contours separate; combined radial lane trim':'Physical radial opening contours separate; other band geometry unresolved'):c.status==='INTERSECTING_CONTOURS'?'Physical radial opening contours overlap':'Physical opening interaction unresolved')),...(accepted.length?[modeled]:[]),...(invalid.length?['Unresolved shell opening(s): '+invalid.join(', ')+'; missing wall, stale reference, grazing axis or interacting trim windows. Original geometry retained for these openings.']:[])]);
  for(const n of nozzles){const j=byId.get(n.id);set(n,j?[j]:[],j?[modeled]:[!shell?'Referenced shell unavailable; original fixed nozzle retained.':'Physical joint unresolved (wall, footprint, axis, interacting trim windows or stale reference); original fixed nozzle retained.']);}
 }
 return rows.map(c=>changes.get(c.id)||c);
}
