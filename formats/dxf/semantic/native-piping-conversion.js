import {nativePipingGeometry} from './native-piping-geometry.js';
import {createEmptyRoute,createRouteNode,createRouteSegment} from '../../../editor/route-contract.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite),positive=x=>Number.isFinite(x)&&x>0,dist=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z),scale=(p,k)=>({x:p.x*k,y:p.y*k,z:p.z*k});
export function nativeConversionRecord(entity,options){
 const {documentId,revision,sourceName,mmPerUnit,size,odMm,wallThicknessMm,fittingType,ep1,ep2}=options;
 if(!documentId||!entity?.id||!Number.isFinite(revision)||!positive(mmPerUnit)||!positive(size)||!positive(odMm)||!positive(wallThicknessMm)||wallThicknessMm>=odMm/2)throw Error('Explicit source identity, units and valid physical pipe dimensions required');
 const native=nativePipingGeometry(entity),id='cad-copy:'+encodeURIComponent(documentId)+':'+encodeURIComponent(entity.id),source={documentId,sourceRevision:revision,sourceName:sourceName??null,cadEntityId:entity.id,handle:entity.handle??null,rawType:entity.type,mmPerSourceUnit:mmPerUnit,copyOnly:true};
 if(native?.kind==='centreline'&&!native.curved){
  const points=native.vertices.map(v=>scale(v,mmPerUnit));if(points.length<2||points.some(v=>!finite(v)))throw Error('Invalid source centreline');
  const route=createEmptyRoute(id,{size:String(size),odMm,wallThicknessMm});route.nativeSource=source;route.nodes=points.map((v,i)=>createRouteNode(id+':n'+i,v.x,v.y,v.z));route.segments=[];
  const count=points.length-(native.closed?0:1);for(let i=0;i<count;i++){const j=(i+1)%points.length,a=points[i],b=points[j];if(!(dist(a,b)>1e-6))throw Error('Degenerate source segment');const orientation=Math.abs(a.z-b.z)<=1e-7?'HORIZONTAL':Math.hypot(a.x-b.x,a.y-b.y)<=1e-7?'VERTICAL':'SLOPED';route.segments.push({...createRouteSegment(id+':s'+i,route.nodes[i].id,route.nodes[j].id,'PIPE',orientation),nativeSource:{...source,segmentIndex:i}});}
  return {route};
 }
 if(native?.kind==='occurrence'&&['VALVE','FLANGE'].includes(fittingType)&&finite(ep1)&&finite(ep2)&&dist(ep1,ep2)>1e-6){
  const origin={x:(ep1.x+ep2.x)/2,y:(ep1.y+ep2.y)/2,z:(ep1.z+ep2.z)/2};
  return {component:{id,type:fittingType,label:fittingType+' '+native.blockName,fixed:false,geometry:{ep1:{...ep1},ep2:{...ep2},origin,odMm,wallThicknessMm,faceToFaceMm:dist(ep1,ep2),bore:odMm-2*wallThicknessMm},attributes:{SOURCE:'native-cad-copy',SIZE:String(size)},metadata:{nativeSource:{...source,blockName:native.blockName,position:scale(native.position,mmPerUnit),rotation:native.rotation},warnings:['Explicitly mapped native block; body profile and pipe connections unresolved.']}}};
 }
 throw Error('Source curve or fitting mapping unresolved; native geometry retained');
}
