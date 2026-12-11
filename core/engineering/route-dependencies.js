// Immutable route views share topology indices for fixed-topology edits.
// Weak predecessors avoid retaining an unbounded chain of historical models.
import {trustedAppendPredecessor,trustedRouteAppend} from './route-append-change.js';
import {PersistentLookup} from './persistent-lookup.js';
const topology=new WeakMap(),changes=new WeakMap();
function add(map,id,value){if(!map.has(id))map.set(id,[]);map.get(id).push(value);}
export function routeDependencies(route){
 let index=topology.get(route);if(index)return index;
 const before=trustedAppendPredecessor(route),prior=before&&topology.get(before),append=prior&&trustedRouteAppend(before,route);
 if(append){index=appendDependencies(route,prior,append);topology.set(route,index);return index;}
 const nodes=new Map(),segments=new Map(),attachments=new Map(),incident=new Map(),byNode=new Map(),bySegment=new Map(),corners=new Map();
 for(const [i,n] of (route.nodes||[]).entries())nodes.set(n.id,i);
 for(const [i,s] of (route.segments||[]).entries()){
  segments.set(s.id,i);add(incident,s.from,s.id);if(s.to!==s.from)add(incident,s.to,s.id);
  if(i){const prev=route.segments[i-1];if(prev.to===s.from){for(const id of new Set([prev.from,prev.to,s.to]))add(corners,id,i);}}
 }
 for(const [i,e] of (route.engineering||[]).entries()){
  attachments.set(e.id,i);
  if(e.anchor?.segmentId)add(bySegment,e.anchor.segmentId,e.id);
  for(const id of new Set(Object.values(e.ports||{})))add(byNode,id,e.id);
 }
 index={nodes,segments,attachments,incident,byNode,bySegment,corners};topology.set(route,index);return index;
}
function appendDependencies(route,prior,change){
 const nodes=new Map(),segments=new Map(),incident=new Map(),corners=new Map();
 function addLocal(target,old,key,value){if(!target.has(key))target.set(key,[...(old.get(key)||[])]);target.get(key).push(value);}
 for(let i=change.nodeStart;i<route.nodes.length;i++)nodes.set(route.nodes[i].id,i);
 for(let i=change.segmentStart;i<route.segments.length;i++){
  const s=route.segments[i];segments.set(s.id,i);addLocal(incident,prior.incident,s.from,s.id);if(s.to!==s.from)addLocal(incident,prior.incident,s.to,s.id);
  const prev=route.segments[i-1];if(prev&&prev.to===s.from)for(const id of new Set([prev.from,prev.to,s.to]))addLocal(corners,prior.corners,id,i);
 }
 return {...prior,nodes:PersistentLookup.from(prior.nodes).withUpdates(nodes),segments:PersistentLookup.from(prior.segments).withUpdates(segments),incident:PersistentLookup.from(prior.incident).withUpdates(incident),corners:PersistentLookup.from(prior.corners).withUpdates(corners)};
}
// Only called by validated fixed-topology mutation paths; full topology edits
// deliberately omit hints and are reconciled from complete records.
export function recordLocalRouteChange(before,after,{nodes=[],segments=[],attachments=[]}={}){
 if(!before||before.id!==after.id)return after;
 const deps=routeDependencies(before),nodeIds=new Set(nodes),segmentIds=new Set(segments),attachmentIds=new Set(attachments),cornerIndices=new Set();
 for(const id of nodeIds){
  for(const s of deps.incident.get(id)||[])segmentIds.add(s);
  for(const a of deps.byNode.get(id)||[])attachmentIds.add(a);
  for(const i of deps.corners.get(id)||[])cornerIndices.add(i);
 }
 for(const id of attachmentIds){const e=after.engineering?.[deps.attachments.get(id)];if(e?.type==='OLET'&&e.anchor?.segmentId)segmentIds.add(e.anchor.segmentId);}
 for(const id of segmentIds)for(const a of deps.bySegment.get(id)||[])attachmentIds.add(a);
 topology.set(after,deps);
 if(typeof WeakRef==='function')changes.set(after,{before:new WeakRef(before),nodes:[...nodeIds],segments:[...segmentIds],attachments:[...attachmentIds],corners:[...cornerIndices]});
 return after;
}
export function localRouteChange(before,after){if(!before||!after)return null;const c=changes.get(after);return c?.before.deref()===before?c:null;}
export function localRoutePredecessor(after){return changes.get(after)?.before.deref()||null;}
export function routeNode(route,id,index=routeDependencies(route)){return route.nodes[index.nodes.get(id)];}
export function routeSegment(route,id,index=routeDependencies(route)){return route.segments[index.segments.get(id)];}
