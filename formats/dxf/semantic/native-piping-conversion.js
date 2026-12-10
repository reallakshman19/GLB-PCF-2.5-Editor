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
  route.nativeSource={...source,originalGeometry:sourceRouteGeometry(route)};
  return {route};
 }
 if(native?.kind==='occurrence'&&['VALVE','FLANGE'].includes(fittingType)&&finite(ep1)&&finite(ep2)&&dist(ep1,ep2)>1e-6){
  const origin={x:(ep1.x+ep2.x)/2,y:(ep1.y+ep2.y)/2,z:(ep1.z+ep2.z)/2};
  return {component:{id,type:fittingType,label:fittingType+' '+native.blockName,fixed:false,geometry:{ep1:{...ep1},ep2:{...ep2},origin,odMm,wallThicknessMm,faceToFaceMm:dist(ep1,ep2),bore:odMm-2*wallThicknessMm},attributes:{SOURCE:'native-cad-copy',SIZE:String(size)},metadata:{nativeSource:{...source,blockName:native.blockName,position:scale(native.position,mmPerUnit),rotation:native.rotation,originalGeometry:{ep1:{...ep1},ep2:{...ep2},origin:{...origin}}},warnings:['Explicitly mapped native block; body profile and pipe connections unresolved.']}}};
 }
 throw Error('Source curve or fitting mapping unresolved; native geometry retained');
}

// Snapshot only native geometry/topology, not user-authored engineering properties.
export function sourceRouteGeometry(route){
 return {nodes:route.nodes.map(n=>[n.id,n.x,n.y,n.z]),segments:route.segments.map(s=>[s.id,s.from,s.to,s.kind??'PIPE'])};
}
export function refreshNativePipingRoute(prior,incoming,model){
 const old=prior?.nativeSource,next=incoming?.nativeSource;
 if(!old?.copyOnly||!next?.copyOnly||prior.id!==incoming.id||old.documentId!==next.documentId||old.cadEntityId!==next.cadEntityId)throw Error('Select the same native source and engineering copy');
 if(next.sourceRevision<old.sourceRevision)throw Error('Source revision is older than the engineering copy');
 if(!old.originalGeometry||JSON.stringify(sourceRouteGeometry(prior))!==JSON.stringify(old.originalGeometry))throw Error('Engineering geometry changed or has no source snapshot; retain it and reconcile manually');
 if(prior.engineering?.length||prior.nodes.some(n=>n.fixed||n.locked)||prior.segments.some(s=>s.fixed||s.locked)||(model.connections||[]).some(l=>[l.a,l.b].some(r=>r?.routeId===prior.id))||(model.components||[]).some(c=>c.attributes?.ROUTE_ID===prior.id||c.metadata?.source?.routeId===prior.id||Object.values(c.metadata?.portRefs||{}).some(r=>r?.routeId===prior.id)))throw Error('Connected or protected engineering copy retained; reconcile with connected editing');
 if(old.mmPerSourceUnit!==next.mmPerSourceUnit||old.rawType!==next.rawType)throw Error('Source unit or type changed; retain engineering copy and reconcile explicitly');
 const topology=r=>r.segments.map(s=>[s.id,s.from,s.to,s.kind??'PIPE']);
 if(prior.nodes.length!==incoming.nodes.length||JSON.stringify(topology(prior))!==JSON.stringify(topology(incoming)))throw Error('Source topology changed; retain engineering copy and reconcile explicitly');
 const nodes=prior.nodes.map((n,i)=>({...n,x:incoming.nodes[i].x,y:incoming.nodes[i].y,z:incoming.nodes[i].z}));
 const segments=prior.segments.map((s,i)=>({...s,orientation:incoming.segments[i].orientation,nativeSource:incoming.segments[i].nativeSource}));
 return {...prior,nodes,segments,nativeSource:next};
}

export function refreshNativePipingComponent(prior,incoming){
 const old=prior?.metadata?.nativeSource,next=incoming?.metadata?.nativeSource;
 if(!old?.copyOnly||!next?.copyOnly||prior.id!==incoming.id||old.documentId!==next.documentId||old.cadEntityId!==next.cadEntityId||old.rawType!=='INSERT'||next.rawType!=='INSERT')throw Error('Select the same native INSERT engineering copy');
 if(next.sourceRevision<old.sourceRevision||old.mmPerSourceUnit!==next.mmPerSourceUnit||old.blockName!==next.blockName||prior.type!==incoming.type)throw Error('Source revision, units, definition or fitting type changed; reconcile explicitly');
 if(prior.fixed||prior.locked||Object.keys(prior.metadata.portRefs||{}).length)throw Error('Connected or protected fitting copy retained');
 const g=prior.geometry,og=old.originalGeometry;
 if(!og||!['ep1','ep2','origin'].every(k=>finite(g[k])&&finite(og[k])&&dist(g[k],og[k])<1e-6))throw Error('Engineering fitting geometry changed or has no source snapshot; retain it');
 const n=incoming.geometry,L=dist(n.ep1,n.ep2);
 if(Math.abs(L-g.faceToFaceMm)>1e-6||n.odMm!==g.odMm||n.wallThicknessMm!==g.wallThicknessMm)throw Error('Physical fitting dimensions changed; edit engineering properties explicitly');
 return {...prior,geometry:{...g,ep1:n.ep1,ep2:n.ep2,origin:n.origin},metadata:{...prior.metadata,nativeSource:next}};
}
