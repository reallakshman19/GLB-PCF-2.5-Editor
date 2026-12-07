import {insertPipeAttachment,extendTeeBranch,removePipeAttachment,resolvePipeAttachment} from '../core/engineering/pipe-attachments.js';
import {routeDependencies} from '../core/engineering/route-dependencies.js';
import {createRouteNode,createRouteSegment} from './route-contract.js';
import {classifySegmentOrientation} from './route-metrics.js';
import {normalizePoint} from './coordinate-normalizer.js';
import {CommandTypes} from './command-types.js';
import {uid} from './route-engine-utils.js';
export const localTopologyTypes=new Set([CommandTypes.ROUTE_BREAK,CommandTypes.ROUTE_SPLIT_SEGMENT,CommandTypes.INSERT_PIPE_ATTACHMENT,CommandTypes.DELETE_PIPE_ATTACHMENT,CommandTypes.EXTEND_TEE_BRANCH]);
// One kernel for compatibility, preparation and live authority. Only the
// immutable changed records are created; the ordered arrays are publication views.
export function splitRouteRecord(route,command,lookup=null){
 const p=command.payload,deps=routeDependencies(route),segIndex=deps.segments.get(p.segmentId);
 const get=lookup||((kind,id)=>route[kind]?.[(kind==='nodes'?deps.nodes:kind==='segments'?deps.segments:deps.attachments).get(id)]);
 const segment=get('segments',p.segmentId);
 if(!segment||segIndex===undefined)throw Error('Segment not found: '+p.segmentId);
 const a=get('nodes',segment.from),b=get('nodes',segment.to);
 if(!a||!b)throw Error('Pipe endpoint no longer exists');
 const point=p.point?normalizePoint(p.point):{x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2};
 const middle=createRouteNode(p.nodeId||uid('node'),point.x,point.y,point.z);
 const first=createRouteSegment(p.firstSegmentId||uid('segment'),segment.from,middle.id,segment.kind||'PIPE',classifySegmentOrientation(a,middle));
 const second=createRouteSegment(p.secondSegmentId||uid('segment'),middle.id,segment.to,segment.kind||'PIPE',classifySegmentOrientation(middle,b));
 if(segment.properties){first.properties=structuredClone(segment.properties);second.properties=structuredClone(segment.properties);}
 const engineering=(route.engineering||[]).slice(),d={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z},den=d.x*d.x+d.y*d.y+d.z*d.z;
 const t=den>0?((point.x-a.x)*d.x+(point.y-a.y)*d.y+(point.z-a.z)*d.z)/den:NaN;
 for(const id of deps.bySegment.get(segment.id)||[]){
  const e=get('engineering',id),i=deps.attachments.get(id);if(!e||i===undefined)continue;
  const old=e.anchor.fraction,copy={...e};
  if(t>0&&t<1){copy.anchor=old<=t?{segmentId:first.id,fraction:old/t}:{segmentId:second.id,fraction:(old-t)/(1-t)};}
  else{
   // Preserve the last actual position of attachments when the split cannot
   // be expressed on the original station interval. Do not invent a station.
   copy.lastPoint={x:a.x+d.x*old,y:a.y+d.y*old,z:a.z+d.z*old};copy.anchor=null;copy.warning='Attachment station unresolved after split; reattach to pipe';
  }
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
 if(type===CommandTypes.ROUTE_BREAK||type===CommandTypes.ROUTE_SPLIT_SEGMENT)return {route:splitRouteRecord(route,command,lookup)};
 if(type===CommandTypes.INSERT_PIPE_ATTACHMENT){
  const next=cloneAffected(route,access,[p.segmentId]);insertPipeAttachment(next,p,access);return {route:next};
 }
 if(type===CommandTypes.EXTEND_TEE_BRANCH){
  const next=cloneAffected(route,access,[]);extendTeeBranch(next,p,access);return {route:next};
 }
 if(type===CommandTypes.DELETE_PIPE_ATTACHMENT){
  const record=access.get('engineering',p.id);if(!record)throw Error('Attachment no longer exists');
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
