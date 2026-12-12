import {inheritElevation} from './route-elevation.js';
import {materializeRerouteElbows} from './physical-span-reroute.js';
import {appendRouteRecord} from './route-append-record.js';
import {replacePipeFitting} from '../core/engineering/replace-pipe-fitting.js';
import {preserveStation} from '../core/engineering/attachment-station-remap.js';
import {insertPipeAttachment,extendTeeBranch,removePipeAttachment,resolvePipeAttachment} from '../core/engineering/pipe-attachments.js';
import {replaceCatalogueAssembly} from '../core/engineering/catalogue-assembly-replacement.js';
import {removeCatalogueAssembly} from '../core/engineering/catalogue-assembly-removal.js';
import {insertFlangedAssembly} from '../core/engineering/catalogue-assembly-insertion.js';
import {routeDependencies} from '../core/engineering/route-dependencies.js';
import {createRouteNode,createRouteSegment} from './route-contract.js';
import {classifySegmentOrientation} from './route-metrics.js';
import {splitPlacement} from './split-placement.js';
import {CommandTypes} from './command-types.js';
import {uid} from './route-engine-utils.js';
export const localTopologyTypes=new Set([CommandTypes.ROUTE_SEGMENT_ADD,CommandTypes.ROUTE_BREAK,CommandTypes.ROUTE_SPLIT_SEGMENT,CommandTypes.ROUTE_REPLACE_SPAN,CommandTypes.INSERT_PIPE_ATTACHMENT,CommandTypes.DELETE_PIPE_ATTACHMENT,CommandTypes.EXTEND_TEE_BRANCH,CommandTypes.REPLACE_PIPE_FITTING]);
// One kernel for compatibility, preparation and live authority. Only the
// immutable changed records are created; the ordered arrays are publication views.
export function splitRouteRecord(route,command,lookup=null){
 const p=command.payload,deps=routeDependencies(route),segIndex=deps.segments.get(p.segmentId);
 const get=lookup||((kind,id)=>route[kind]?.[(kind==='nodes'?deps.nodes:kind==='segments'?deps.segments:deps.attachments).get(id)]);
 const segment=get('segments',p.segmentId);
 if(!segment||segIndex===undefined)throw Error('Segment not found: '+p.segmentId);
 const a=get('nodes',segment.from),b=get('nodes',segment.to);
 if(!a||!b)throw Error('Pipe endpoint no longer exists');
 const placement=splitPlacement(p.point,a,b),point=placement.point;
 if(placement.endpoint)return route;
 const middle=inheritElevation(createRouteNode(p.nodeId||uid('node'),point.x,point.y,point.z),a,b);
 const first={...segment,...createRouteSegment(p.firstSegmentId||uid('segment'),segment.from,middle.id,segment.kind||'PIPE',classifySegmentOrientation(a,middle))};
 const second={...segment,...createRouteSegment(p.secondSegmentId||uid('segment'),middle.id,segment.to,segment.kind||'PIPE',classifySegmentOrientation(middle,b))};
 const engineering=(route.engineering||[]).slice(),t=placement.station/placement.length;
 for(const id of deps.bySegment.get(segment.id)||[]){
  const e=get('engineering',id),i=deps.attachments.get(id);if(!e||i===undefined)continue;
  const old=e.anchor.fraction,copy={...e};
  copy.anchor=old<=t?{...e.anchor,segmentId:first.id,fraction:old/t}:{...e.anchor,segmentId:second.id,fraction:(old-t)/(1-t)};
  engineering[i]=copy;
 }
 const segments=route.segments.slice();segments.splice(segIndex,1,first,second);
 return {...route,nodes:[...route.nodes,middle],segments,engineering};
}

function routeAccess(route,lookup){
 const index=routeDependencies(route),get=lookup||((kind,id)=>route[kind]?.[(kind==='nodes'?index.nodes:kind==='segments'?index.segments:index.attachments).get(id)]);
 return {index,get,frame:{nodes:{get:id=>get('nodes',id)},segments:{get:id=>get('segments',id)}}};
}
function cloneAffected(route,access,segments){
 const engineering=(route.engineering||[]).slice();
 for(const id of new Set(segments.flatMap(s=>access.index.bySegment.get(s)||[]))){
  const i=access.index.attachments.get(id);engineering[i]={...engineering[i]};
 }
 return {...route,nodes:route.nodes.slice(),segments:route.segments.slice(),engineering};
}
export function editTopologyRecord(route,command,lookup=null){
 const p=command.payload,access=routeAccess(route,lookup),type=command.type;
 if(type===CommandTypes.ROUTE_SEGMENT_ADD)return appendRouteRecord(route,command,lookup);
 if(type===CommandTypes.ROUTE_BREAK||type===CommandTypes.ROUTE_SPLIT_SEGMENT)return {route:splitRouteRecord(route,command,lookup)};
 if(type===CommandTypes.ROUTE_REPLACE_SPAN)return replaceSpan(route,command,access);
 if(type===CommandTypes.REPLACE_PIPE_FITTING){if(p.assembly)return replaceCatalogueAssembly(route,p);if(access.get('engineering',p.id)?.payload?.assemblyId)return {route,warnings:['Select whole-assembly replacement in the catalogue; member retained']};return replacePipeFitting(route,p);}
 if(type===CommandTypes.INSERT_PIPE_ATTACHMENT){
  const next=cloneAffected(route,access,[p.segmentId]);
  if(p.assembly){const result=insertFlangedAssembly(next,p,access);return {route:result.records?.length?next:route,warnings:result.warnings};}
  const record=insertPipeAttachment(next,p,access);return {route:next,warnings:record.warning?[record.warning]:[]};
 }
 if(type===CommandTypes.EXTEND_TEE_BRANCH){
  const next=cloneAffected(route,access,[]);extendTeeBranch(next,p,access);return {route:next};
 }
 if(type===CommandTypes.DELETE_PIPE_ATTACHMENT){
  const record=access.get('engineering',p.id);if(!record)throw Error('Attachment no longer exists');
  if(record.payload?.assemblyId)return removeCatalogueAssembly(route,record.payload.assemblyId,p);
  const ports=Object.values(record.ports||{}),affected=p.heal?ports.flatMap(n=>access.index.incident.get(n)||[]):[];
  let next=cloneAffected(route,access,affected);
  // A linked or externally bound port must not be destroyed by healing.
  const external=p.protectedPorts||[],protectedPort=ports.some(n=>external.includes(n));
  if((p.heal&&protectedPort)||!removePipeAttachment(next,p.id,{heal:p.heal===true},access)){
   if(!p.removeOnHealFailure)throw Error('Cannot heal connected or incompatible fitting; use ordinary removal to retain an open gap');
   next=cloneAffected(route,access,[]);removePipeAttachment(next,p.id,{},access);
   return {route:next,warnings:['Fitting removed; incompatible or connected pipe ends retained with open gap']};
  }
  return {route:next};
 }
 throw Error('Unsupported topology command');
}
export function deleteRouteRecords(route,{segmentId,nodeId}){
 const access=routeAccess(route),removed=new Set([...(segmentId?[segmentId]:[]),...(nodeId?access.index.incident.get(nodeId)||[]:[])]),affected=new Set();
 for(const id of removed)for(const e of access.index.bySegment.get(id)||[])affected.add(e);
 if(nodeId)for(const e of access.index.byNode.get(nodeId)||[])affected.add(e);
 const engineering=route.engineering?.slice();
 for(const id of affected){const e=access.get('engineering',id),g=resolvePipeAttachment(route,e,access.frame);engineering[access.index.attachments.get(id)]={...e,lastPoint:g.origin,...(e.anchor&&removed.has(e.anchor.segmentId)?{anchor:null,warning:'Host pipe removed; attachment retained at last position'}:{})};}
 return {...route,nodes:nodeId?route.nodes.filter(n=>n.id!==nodeId):route.nodes,segments:route.segments.filter(s=>!removed.has(s.id)),...(engineering?{engineering}:{})};
}

function replaceSpan(route,command,access){
 const p=command.payload,s=access.get('segments',p.segmentId),a=s&&access.get('nodes',s.from),b=s&&access.get('nodes',s.to);
 if(!a||!b)throw Error('Selected pipe span no longer exists');
 if(!Array.isArray(p.points)||!p.points.length||p.points.some(v=>![v?.x,v?.y,v?.z].every(Number.isFinite)))throw Error('Enter finite XYZ intermediate points');
 // One command is previewed and committed through the same handler. Stable
 // command-scoped identities avoid substituting different geometry records.
 const identity=(kind,i)=>command.id?command.id+':'+kind+':'+i:uid(kind);
 const nodes=p.points.map((v,i)=>inheritElevation(createRouteNode(identity('node',i),v.x,v.y,v.z),a,b)),chain=[a,...nodes,b],segments=[];
 for(let i=1;i<chain.length;i++){const x=chain[i-1],y=chain[i];if(Math.hypot(y.x-x.x,y.y-x.y,y.z-x.z)<=1e-6)throw Error('Replacement contains zero-length pipe');segments.push({...s,id:identity('segment',i-1),from:x.id,to:y.id,orientation:classifySegmentOrientation(x,y)});}
 const next=cloneAffected(route,access,[s.id]),warnings=[];
 next.nodes.splice(Math.max(0,next.nodes.length-1),0,...nodes);
 next.segments.splice(access.index.segments.get(s.id),1,...segments);
 for(const id of access.index.bySegment.get(s.id)||[]){
  const i=access.index.attachments.get(id),e=next.engineering[i],t=e.anchor.fraction,point={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t};
  const remapped=preserveStation(e,point,chain,segments,'Attachment station unresolved after span replacement; retained original position');next.engineering[i]=remapped;
  if(!remapped.anchor)warnings.push(e.id+': '+remapped.warning);
 }
 if(p.catalogueElbows&&Object.keys(p.catalogueElbows).length)warnings.push(...materializeRerouteElbows(next,s,chain,segments,p.catalogueElbows,identity));
 return {route:next,warnings:[...new Set(warnings)]};
}
