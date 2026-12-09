import {routeAppendChange,appendPredecessor} from '../core/engineering/route-append-change.js';
import {ProjectionRecords} from './persistent-projection-records.js';
import {routeSegmentToComponent,routeCornerToElbow,routeAttachmentToComponent,isTurnBetween,segmentSpecificationProjection} from './route-engine-utils.js';
import {routeDependencies,localRouteChange,localRoutePredecessor,routeNode} from '../core/engineering/route-dependencies.js';
const entries=new WeakMap(),points=new WeakMap(),emptyWarnings=Object.freeze([]);
function immutablePoint(node){if(!node)return null;let point=points.get(node);if(!point){point=Object.freeze({x:node.x,y:node.y,z:node.z});points.set(node,point);}return point;}
const specifications=new WeakMap(),emptySpec=Object.freeze({});
// Cache only immutable source identities. Each occurrence still owns its
// attributes and geometry; mutable compatibility callers compute fresh.
export function immutableSegmentSpecification(spec,properties){
 const key=spec&&typeof spec==='object'?spec:emptySpec;let row=specifications.get(key);if(!row){row={base:null,overrides:new WeakMap()};specifications.set(key,row);}
 if(!properties)return row.base??=(segmentSpecificationProjection(spec,properties));
 if(typeof properties!=='object')return segmentSpecificationProjection(spec,properties);
 let value=row.overrides.get(properties);if(!value){value=segmentSpecificationProjection(spec,properties);row.overrides.set(properties,value);}return value;
}
const projectionOptions={point:immutablePoint,warnings:emptyWarnings,specification:immutableSegmentSpecification};
function projectPipe(route,segment,nodes){return routeSegmentToComponent(route,segment,nodes,projectionOptions);}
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
 const pipes=ProjectionRecords.build(route.segments.length,i=>projectPipe(route,route.segments[i],nodes));
 const attachments=ProjectionRecords.build((route.engineering||[]).length,i=>routeAttachmentToComponent(route,route.engineering[i],lookup));
 const corners=ProjectionRecords.build(route.segments.length,i=>i?cornerAt(route,i,nodes,converted):null);
 return {pipes,attachments,corners,converted,diff:null};
}
function incremental(route,before,prior,change){
 const index=routeDependencies(route),{nodes,lookup}=context(route,index);
 const pipeChanges=[],attachmentChanges=[],cornerChanges=[];
 const added=[],updated=[],removedIds=[];
 const replace=(old,next)=>{if(old&&next)updated.push(next);else if(next)added.push(next);else if(old)removedIds.push(old.id);};
 for(const id of change.segments){const i=index.segments.get(id),next=projectPipe(route,route.segments[i],nodes);replace(prior.pipes.get(i),next);pipeChanges.push([i,next]);}
 for(const id of change.attachments){const i=index.attachments.get(id),next=routeAttachmentToComponent(route,route.engineering[i],lookup);replace(prior.attachments.get(i),next);attachmentChanges.push([i,next]);}
 for(const i of change.corners){if(i<=0||i>=route.segments.length)continue;const next=cornerAt(route,i,nodes,prior.converted);replace(prior.corners.get(i),next);cornerChanges.push([i,next]);}
 return {pipes:prior.pipes.withChanges(pipeChanges),attachments:prior.attachments.withChanges(attachmentChanges),corners:prior.corners.withChanges(cornerChanges),converted:prior.converted,diff:{added,updated,removedIds},before:new WeakRef(before)};
}
function appended(route,before,prior,change){
 const index=routeDependencies(route),{nodes}=context(route,index),added=[];
 const pipes=prior.pipes.append(route.segments.length,i=>{const c=projectPipe(route,route.segments[i],nodes);added.push(c);return c;});
 const corners=prior.corners.append(route.segments.length,i=>{const c=i?cornerAt(route,i,nodes,prior.converted):null;if(c)added.push(c);return c;});
 return {pipes,corners,attachments:prior.attachments,converted:prior.converted,diff:{added,updated:[],removedIds:[]},before:new WeakRef(before)};
}
function entry(route,previous=null){
 let result=entries.get(route);if(result)return result;
 const before=previous||localRoutePredecessor(route)||appendPredecessor(route),prior=before&&entries.get(before),change=before&&localRouteChange(before,route),append=prior&&!change&&routeAppendChange(before,route);
 result=prior&&change?incremental(route,before,prior,change):append?appended(route,before,prior,append):full(route);
 entries.set(route,result);return result;
}
export function* iterateImmutableRoute(route){const e=entry(route);yield* e.pipes;yield* e.attachments;yield* e.corners;}
export function immutableRouteComponentCount(route){const e=entry(route);return e.pipes.count+e.attachments.count+e.corners.count;}
export function projectImmutableRoute(route){
 const e=entry(route);
 if(!e.values)e.values=[...e.pipes,...e.attachments,...e.corners];
 return e.values;
}
export function localProjectionDiff(before,after){
 const e=entry(after,before);return e.before?.deref()===before?e.diff:null;
}
