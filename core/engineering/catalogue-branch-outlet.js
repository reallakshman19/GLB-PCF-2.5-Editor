import {validEquipmentJoint,nonoverlappingEquipmentJoints,finitePoint,vectorSub,vectorAdd,vectorScale,vectorNorm,vectorDot} from './equipment-joint-projection.js';
import {catalogueOccurrencePayload,isPinnedCatalogueRow,pipeCatalogueProperties} from './catalogue-authoring.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {createRouteNode,createRouteSegment} from '../../editor/route-contract.js';
import {inheritElevation} from '../../editor/route-elevation.js';
import {classifySegmentOrientation} from '../../editor/route-metrics.js';
const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0,eps=1e-6;
const uid=()=>globalThis.crypto?.randomUUID?.()||'outlet-'+Date.now()+'-'+Math.random();
const supported=new Set(['WELDOLET','SOCKOLET','THREDOLET']);
const unit=v=>finitePoint(v)&&vectorNorm(v)>eps?vectorScale(v,1/vectorNorm(v)):null;
export function outletProfileJoint({hostId,outletId,a,b,stationMm,hostOdMm,hostWallMm,bodyOdMm,boreMm,riseMm,direction}){
 if(!finitePoint(a)||!finitePoint(b)||![stationMm,hostOdMm,hostWallMm,bodyOdMm,boreMm,riseMm].every(positive))return null;
 const d=vectorSub(b,a),L=vectorNorm(d),axis=unit(d),normal=unit(direction);
 if(!axis||!normal||Math.abs(vectorDot(axis,normal))>1e-8)return null;
 const R=hostOdMm/2,r=bodyOdMm/2,q=boreMm/2,j=validEquipmentJoint({version:1,shellId:hostId,nozzleId:outletId,axis,normal,shellLengthMm:L,stationMm,shellRadiusMm:R,shellInnerRadiusMm:R-hostWallMm,neckOuterRadiusMm:r,neckInnerRadiusMm:q,faceDistanceMm:R+riseMm});
 if(!j)return null;
 const centre=vectorAdd(a,vectorScale(axis,stationMm)),root=vectorAdd(centre,vectorScale(normal,R)),face=vectorAdd(centre,vectorScale(normal,R+riseMm));
 return {joint:j,centre,root,face};
}
function branchCandidate(route,segment,record,index){
 const a=routeNode(route,segment.from,index),b=routeNode(route,segment.to,index),face=routeNode(route,record.ports?.runOut,index),p=record.payload||{},spec=effectivePipeSpecification(route,segment);
 if(!a||!b||!face||[a,b,face].some(n=>n.elevationBasis==='UNRESOLVED')||!record.anchor||!isPinnedCatalogueRow(p.outletSource,'OLET'))return null;
 const L=vectorNorm(vectorSub(b,a)),axis=unit(vectorSub(b,a)),s=record.anchor.fraction*L;
 if(!axis)return null;
 const centre=vectorAdd(a,vectorScale(axis,s)),v=vectorSub(face,centre),normal=unit(v);
 const result=outletProfileJoint({hostId:'route:'+route.id+':seg:'+segment.id,outletId:record.id,a,b,stationMm:s,hostOdMm:spec.odMm,hostWallMm:spec.wallThicknessMm,bodyOdMm:p.odMm,boreMm:p.outletBoreMm,riseMm:p.length,direction:normal});
 return result&&vectorNorm(vectorSub(face,result.face))<eps?result:null;
}
export function hostOutletProjection(route,segment,index=routeDependencies(route)){
 const candidates=[];
 for(const id of index.bySegment.get(segment.id)||[]){const r=route.engineering[index.attachments.get(id)];if(r?.type==='OLET'){const value=branchCandidate(route,segment,r,index);if(value)candidates.push(value);}}
 const accepted=nonoverlappingEquipmentJoints(candidates.map(x=>x.joint)),ids=new Set(accepted.map(j=>j.nozzleId));
 return candidates.filter(x=>ids.has(x.joint.nozzleId));
}
export function resolveCatalogueOutlet(route,record,index=routeDependencies(route)){
 const segment=route.segments[index.segments.get(record.anchor?.segmentId)],face=routeNode(route,record.ports?.runOut,index);
 const v=segment&&hostOutletProjection(route,segment,index).find(x=>x.joint.nozzleId===record.id);
 if(!v)return {origin:record.lastPoint,ep2:face?{x:face.x,y:face.y,z:face.z}:null,warning:'Outlet host opening or saddle unresolved (host, datum, overlap or changed face); no physical penetration inferred'};
 return {origin:v.root,ep1:v.root,ep2:v.face,equipmentJoint:v.joint,axis:v.joint.normal,warning:'Authored straight-bore saddle profile; forged contour, weld, socket/thread detail and pressure adequacy not inferred'};
}
// Explicit designer profile, not an assertion that the catalogue maximum OD
// is the forged neck diameter. Source and user-defined dimensions remain separate.
export function insertCatalogueOutlet(route,frame,payload,index=null){
 const input=payload.outlet||{},row=input.row,stationMm=payload.stationMm,id=payload.id||uid(),warnings=[];
 if(!isPinnedCatalogueRow(row,'OLET')||!supported.has(row.subtype))return {warning:'Select an exact supported outlet source'};
 if(!frame||[frame.a,frame.b].some(n=>n.elevationBasis==='UNRESOLVED')||frame.segment.kind&&frame.segment.kind!=='PIPE')return {warning:'Select an authored pipe host'};
 if(route.engineering?.some(e=>e.id===id))throw Error('Duplicate outlet occurrence ID');
 const spec=effectivePipeSpecification(route,frame.segment),v=outletProfileJoint({hostId:'route:'+route.id+':seg:'+frame.segment.id,outletId:id,a:frame.a,b:frame.b,stationMm,hostOdMm:spec.odMm,hostWallMm:spec.wallThicknessMm,bodyOdMm:input.bodyOdMm,boreMm:input.boreMm,riseMm:input.riseMm,direction:input.direction});
 if(!v)return {warning:'Explicit radial profile, host OD/wall, station and saddle footprint are incompatible or incomplete; host retained'};
 // Do not warm a topology cache on a route draft that will immediately mutate.
 const prior=hostOutletProjection(route,frame.segment,index??routeDependencies({...route})),accepted=nonoverlappingEquipmentJoints([...prior.map(x=>x.joint),v.joint]);
 if(accepted.length!==prior.length+1)return {warning:'Outlet opening intersects another authored trim window; original host retained'};
 let pipeProperties=null;
 if(input.branchPipe){
  if(!isPinnedCatalogueRow(input.branchPipe,'PIPE')||input.branchPipe.size!==row.size||!positive(input.branchLengthMm))return {warning:'Branch extension requires matching exact pipe source and explicit positive length; original host retained'};
  pipeProperties=pipeCatalogueProperties({},input.branchPipe,{classManaged:input.branchUseClass===true});
 }
 const face=inheritElevation(createRouteNode(uid(),v.face.x,v.face.y,v.face.z),frame.a,frame.b);
 const data={...catalogueOccurrencePayload(row),id,routeId:route.id,component:'OLET',outletSource:structuredClone(row),odMm:input.bodyOdMm,wallThicknessMm:(input.bodyOdMm-input.boreMm)/2,length:input.riseMm,outletBoreMm:input.boreMm,branchSize:row.size,catalogueOverrides:{odMm:input.bodyOdMm,outletBoreMm:input.boreMm,length:input.riseMm},outletProfile:'AUTHORED_STRAIGHT_BORE'};
 const record={id,type:'OLET',payload:data,anchor:{segmentId:frame.segment.id,fraction:stationMm/frame.length},ports:{runOut:face.id},lastPoint:v.root,geometryStatus:'SADDLE_PROFILE_AUTHORED'};
 route.nodes.splice(Math.max(0,route.nodes.length-1),0,face);
 route.engineering||=[];route.engineering.push(record);
 if(pipeProperties){
  const end=vectorAdd(v.face,vectorScale(v.joint.normal,input.branchLengthMm)),node=inheritElevation(createRouteNode(uid(),end.x,end.y,end.z),face),s=createRouteSegment(uid(),face.id,node.id,'PIPE',classifySegmentOrientation(face,node));
  s.properties=pipeProperties;route.nodes.splice(Math.max(0,route.nodes.length-1),0,node);route.segments.push(s);
  warnings.push('Check actual weld/socket/thread transition to branch pipe; profile is not a manufacturer solid');
 }
 warnings.push('Authored straight-bore saddle profile; socket/thread detail, weld and pressure adequacy not inferred');
 return {...record,warning:warnings.join('; ')};
}
