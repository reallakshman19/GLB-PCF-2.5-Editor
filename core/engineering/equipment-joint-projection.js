// Derived geometry is a projection of current authored shell/nozzle records; never a second source model.
export function finitePoint(p){return p&&[p.x,p.y,p.z].every(Number.isFinite);}
export function vectorSub(a,b){return {x:a.x-b.x,y:a.y-b.y,z:a.z-b.z};}
export function vectorScale(a,k){return {x:a.x*k,y:a.y*k,z:a.z*k};}
export function vectorAdd(a,b){return {x:a.x+b.x,y:a.y+b.y,z:a.z+b.z};}
export function vectorDot(a,b){return a.x*b.x+a.y*b.y+a.z*b.z;}
export function vectorCross(a,b){return {x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x};}
export function vectorNorm(a){return Math.hypot(a.x,a.y,a.z);}
export function positive(v){return Number.isFinite(v)&&v>0;}
export function validEquipmentJoint(j){
 if(!j||j.version!==1||typeof j.shellId!=='string'||typeof j.nozzleId!=='string'||!j.shellId||!j.nozzleId||!finitePoint(j.axis)||!finitePoint(j.normal))return null;
 const {shellLengthMm:L,stationMm:s,shellRadiusMm:R,shellInnerRadiusMm:I,neckOuterRadiusMm:r,neckInnerRadiusMm:b,faceDistanceMm:h}=j;
 if(![L,s,R,I,r,b,h].every(positive)||!(R>I&&R>r&&I>b&&r>b&&s>r&&L-s>r&&h>R)||Math.abs(vectorNorm(j.axis)-1)>1e-8||Math.abs(vectorNorm(j.normal)-1)>1e-8||Math.abs(vectorDot(j.axis,j.normal))>1e-8)return null;
 return {version:1,shellId:j.shellId,nozzleId:j.nozzleId,axis:{...j.axis},normal:{...j.normal},shellLengthMm:L,stationMm:s,shellRadiusMm:R,shellInnerRadiusMm:I,neckOuterRadiusMm:r,neckInnerRadiusMm:b,faceDistanceMm:h};
}
export function deriveRadialEquipmentJoint(shell,nozzle){
 const s=shell?.geometry,n=nozzle?.geometry;
 if(shell?.type!=='EQUIPMENT-SHELL'||shell.fixed!==true||nozzle?.type!=='NOZZLE'||nozzle.fixed!==true||nozzle.metadata?.shellJoint?.shellId!==shell.id||![s?.ep1,s?.ep2,n?.ep1,n?.ep2].every(finitePoint))return null;
 if(![s.odMm,s.wallThicknessMm,n.odMm,n.wallThicknessMm].every(positive))return null;
 if([s.ep1,s.ep2,n.ep1,n.ep2].some(p=>p.elevationBasis==='UNRESOLVED'))return null;
 const d=vectorSub(s.ep2,s.ep1),L=vectorNorm(d);if(!positive(L))return null;
 const axis=vectorScale(d,1/L),face=vectorSub(n.ep2,s.ep1),station=vectorDot(face,axis),axisPoint=vectorAdd(s.ep1,vectorScale(axis,station)),radial=vectorSub(n.ep2,axisPoint),h=vectorNorm(radial);
 if(!positive(h))return null;
 const normal=vectorScale(radial,1/h),R=s.odMm/2,root=vectorAdd(axisPoint,vectorScale(normal,R));
 // A stale source relation does not move the authored fixed face or neck root.
 if(vectorNorm(vectorSub(root,n.ep1))>1e-6)return null;
 return validEquipmentJoint({version:1,shellId:shell.id,nozzleId:nozzle.id,axis,normal,shellLengthMm:L,stationMm:station,shellRadiusMm:R,shellInnerRadiusMm:R-s.wallThicknessMm,neckOuterRadiusMm:n.odMm/2,neckInnerRadiusMm:n.odMm/2-n.wallThicknessMm,faceDistanceMm:h});
}
export function projectEquipmentJoints(rows){
 const groups=new Map(),shells=new Map(),changes=new Map();
 for(const c of rows){if(c.type==='EQUIPMENT-SHELL')shells.set(c.id,c);const id=c.type==='NOZZLE'&&c.metadata?.shellJoint?.shellId;if(id){if(!groups.has(id))groups.set(id,[]);groups.get(id).push(c);}}
 if(!groups.size)return rows;
 function set(c,j,warning){
  if(!c)return;
  const g={...c.geometry};delete g.equipmentJoint;if(j)g.equipmentJoint=j;
  const previous=[...(c.warnings||[]),...(c.metadata?.warnings||[])];
  const warnings=[...new Set(previous.filter(w=>!String(w).startsWith('Shell penetration and weld are not represented')&&!String(w).startsWith('Open cylindrical shell only; heads, penetrations')&&!String(w).startsWith('Shell wall unresolved; inner intersection unavailable')).concat(warning))];
  changes.set(c.id,{...c,geometry:g,warnings,attributes:{...c.attributes,'ENGINEERING-WARNING':warnings.join('; ')},metadata:{...c.metadata,warnings}});
 }
 for(const [id,nozzles] of groups){
  const shell=shells.get(id);
  const joint=nozzles.length===1&&shell?deriveRadialEquipmentJoint(shell,nozzles[0]):null;
  const warning=joint?'Physical radial bore and saddle are tessellated; weld, reinforcement, end heads and pressure qualification are not inferred.':!shell?'Referenced shell unavailable; original fixed nozzle retained.':nozzles.length>1?'Multiple nozzle openings on this shell are unresolved; separate authored geometry retained.':'Physical radial joint unresolved (wall, footprint or stale shell/neck reference); original authored geometry retained.';
  set(shell,joint,warning);for(const n of nozzles)set(n,joint,warning);
 }
 return rows.map(c=>changes.get(c.id)||c);
}
