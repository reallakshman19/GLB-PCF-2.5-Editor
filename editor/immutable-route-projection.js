import {routeModelToComponents,routeSegmentToComponent,routeCornerToElbow,routeAttachmentToComponent,isTurnBetween} from './route-engine-utils.js';
import {routeDependencies,localRouteChange,localRoutePredecessor,routeNode} from '../core/engineering/route-dependencies.js';
const entries=new WeakMap();
function context(route,index){
 // Proxy implements just the indexed node read used by the existing pure
 // geometry helpers. No full node object normalization on local edits.
 const nodes=new Proxy(Object.create(null),{get:(_,id)=>routeNode(route,id,index)});
 const lookup={nodes:{get:id=>routeNode(route,id,index)},segments:{get:id=>route.segments[index.segments.get(id)]}};
 return {nodes,lookup};
}
function cornerAt(route,i,nodes,converted){
 const a=route.segments[i-1],b=route.segments[i];
 return a&&b&&a.to===b.from&&!converted.has(a.to)&&isTurnBetween(nodes,a,b)?routeCornerToElbow(route,a,b,nodes):null;
}
function full(route){
 const index=routeDependencies(route),{nodes,lookup}=context(route,index),converted=new Set(route.convertedBendNodes||[]);
 const pipes=route.segments.map(s=>routeSegmentToComponent(route,s,nodes));
 const attachments=(route.engineering||[]).map(e=>routeAttachmentToComponent(route,e,lookup)),corners=new Map();
 for(let i=1;i<route.segments.length;i++){const value=cornerAt(route,i,nodes,converted);if(value)corners.set(i,value);}
 return {pipes,attachments,corners,converted,diff:null};
}
function incremental(route,before,prior,change){
 const index=routeDependencies(route),{nodes,lookup}=context(route,index);
 const pipes=change.segments.length?prior.pipes.slice():prior.pipes,attachments=change.attachments.length?prior.attachments.slice():prior.attachments;
 const corners=change.corners.length?new Map(prior.corners):prior.corners;
 const added=[],updated=[],removedIds=[];
 const replace=(old,next)=>{if(old&&next)updated.push(next);else if(next)added.push(next);else if(old)removedIds.push(old.id);};
 for(const id of change.segments){const i=index.segments.get(id),next=routeSegmentToComponent(route,route.segments[i],nodes);replace(pipes[i],next);pipes[i]=next;}
 for(const id of change.attachments){const i=index.attachments.get(id),next=routeAttachmentToComponent(route,route.engineering[i],lookup);replace(attachments[i],next);attachments[i]=next;}
 for(const i of change.corners){const next=cornerAt(route,i,nodes,prior.converted);replace(corners.get(i),next);if(next)corners.set(i,next);else corners.delete(i);}
 return {pipes,attachments,corners,converted:prior.converted,diff:{added,updated,removedIds},before:new WeakRef(before)};
}
function entry(route){
 let result=entries.get(route);if(result)return result;
 const before=localRoutePredecessor(route),prior=before&&entries.get(before),change=before&&localRouteChange(before,route);
 result=prior&&change?incremental(route,before,prior,change):full(route);
 entries.set(route,result);return result;
}
export function projectImmutableRoute(route){
 const e=entry(route);
 if(!e.values)e.values=[...e.pipes,...e.attachments,...[...e.corners.entries()].sort((a,b)=>a[0]-b[0]).map(([,v])=>v)];
 return e.values;
}
export function localProjectionDiff(before,after){
 const e=entry(after);return e.before?.deref()===before?e.diff:null;
}
