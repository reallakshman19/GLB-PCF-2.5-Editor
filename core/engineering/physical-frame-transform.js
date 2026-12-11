// Physical frame vectors are model XYZ directions, never positions.
export const finiteVector=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const add=(a,b,k)=>({x:a.x+b.x*k,y:a.y+b.y*k,z:a.z+b.z*k});
const unit=p=>{const n=finiteVector(p)&&Math.hypot(p.x,p.y,p.z);return n>1e-12?{x:p.x/n,y:p.y/n,z:p.z/n}:null;};
export const vectorFields=['pipeAxis','branchDirection','direction','normal','axisX','axisY','reducerAxis','fittingRadialReference','supportPlateNormal','supportPlateLengthDirection'];
export const pointFields=['origin','point','ep1','ep2','cp','bp','supportCoord','center'];
export function radialReference(a,b,reference){
 if(!finiteVector(a)||!finiteVector(b))return null;const dir=unit(sub(b,a));if(!dir)return null;
 // Same existing basis as scene X/Y, mapped back into model XYZ.
 const ref=reference??(Math.abs(dir.y)<.9?{x:0,y:1,z:0}:{x:0,y:0,z:1});
 return finiteVector(ref)?unit(add(ref,dir,-dot(ref,dir))):null;
}
const known=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v));
export function plateDirections(g){
 if(g.supportPlateNormal!==undefined||g.supportPlateLengthDirection!==undefined){
  const normal=unit(g.supportPlateNormal),direction=unit(g.supportPlateLengthDirection);
  if(!normal||!direction||Math.abs(dot(normal,direction))>1e-8)return null;
  return {normal,direction};
 }
 if(!known(g.supportPlateAzimuthDeg))return null;
 const a=Number(g.supportPlateAzimuthDeg)*Math.PI/180;
 return {normal:{x:0,y:0,z:1},direction:{x:Math.cos(a),y:Math.sin(a),z:0}};
}
export function rotatedPhysicalFields(g,vector){
 const out={};
 if(g.valveProfile==='ELLIPTICAL_SECTIONED'||known(g.flangeBoltClockDeg)||g.fittingRadialReference){
  const ref=radialReference(g.ep1,g.ep2,g.fittingRadialReference);
  if(ref)out.fittingRadialReference=vector(ref);
 }
 if(['RECTANGULAR_PLATE','BOX_ASSEMBLY','POLYGON_PRISM','SOLID_ASSEMBLY'].includes(g.supportProfile)){
  const frame=plateDirections(g);if(frame){out.supportPlateNormal=vector(frame.normal);out.supportPlateLengthDirection=vector(frame.direction);}
 }
 if(finiteVector(g.reducerAxis))out.reducerAxis=vector(g.reducerAxis);
 return out;
}
export function transformPhysicalFields(target,point,vector){
 if(!target)return;
 const derived=rotatedPhysicalFields(target,vector);
 for(const k of pointFields)if(target[k])target[k]=point(target[k]);
 for(const k of vectorFields)if(target[k])target[k]=vector(target[k]);
 if(Array.isArray(target.points))target.points=target.points.map(point);
 if(Array.isArray(target.uxmlExtraAnchors))target.uxmlExtraAnchors=target.uxmlExtraAnchors.map(a=>({...a,point:point(a.point)}));
 Object.assign(target,derived);
}
export function rotateAttachmentProperties(route,record,geometry,vector){
 const effective={...route.spec,...record.payload,...record.properties,custom:{...route.spec?.custom,...record.payload?.custom,...record.properties?.custom}};
 const fields={...effective.custom,...effective,...geometry};
 return rotatedPhysicalFields(fields,vector);
}
