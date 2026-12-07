import {routeDependencies} from '../core/engineering/route-dependencies.js';
import {createRouteNode,createRouteSegment} from './route-contract.js';
import {classifySegmentOrientation} from './route-metrics.js';
import {normalizePoint} from './coordinate-normalizer.js';
import {CommandTypes} from './command-types.js';
import {uid} from './route-engine-utils.js';
export const localTopologyTypes=new Set([CommandTypes.ROUTE_BREAK,CommandTypes.ROUTE_SPLIT_SEGMENT]);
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
