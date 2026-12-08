import {routeDependencies,recordLocalRouteChange,routeNode} from '../core/engineering/route-dependencies.js';
import {classifySegmentOrientation} from './route-metrics.js';
import {replaceFixedRecords} from './fixed-collection-change.js';
// Model records are immutable after publication. Copy only changed records;
// the route arrays are compatibility views, not a second mutation authority.
export function copyRouteNodes(route,ids,transform){
 const index=routeDependencies(route),nodeEdits=[],changed=new Set(),affected=new Set();
 for(const id of new Set(ids)){
  const i=index.nodes.get(id);if(i===undefined)continue;
  nodeEdits.push([i,transform({...route.nodes[i]})]);changed.add(id);
  for(const sid of index.incident.get(id)||[])affected.add(sid);
 }
 if(!changed.size)return null;
 const nodes=replaceFixedRecords(route.nodes,nodeEdits),segmentEdits=[];
 for(const id of affected){
  const i=index.segments.get(id),s=route.segments[i],a=nodes[index.nodes.get(s.from)],b=nodes[index.nodes.get(s.to)];
  if(!a||!b)continue;
  const orientation=classifySegmentOrientation(a,b);
  if(orientation!==s.orientation)segmentEdits.push([i,{...s,orientation}]);
 }
 const segments=replaceFixedRecords(route.segments,segmentEdits);
 return recordLocalRouteChange(route,{...route,nodes,segments},{nodes:[...changed]});
}
export function copyRouteForProperty(route,{id,segmentId}={}){
 if(id||segmentId){
  const key=id?'engineering':'segments',target=id||segmentId;
  const entries=route[key]||[],index=routeDependencies(route),i=(id?index.attachments:index.segments).get(target)??-1;
  if(i<0)throw Error('Engineering entity no longer exists');
  const next=entries.slice();next[i]=structuredClone(next[i]);
  return recordLocalRouteChange(route,{...route,[key]:next},id?{attachments:[id]}:{segments:[segmentId]});
 }
 return {...route,spec:structuredClone(route.spec||{}),...(route.specTemplateId?{specOverrides:structuredClone(route.specOverrides||{})}:{})};
}
export function copyRouteForTopology(route,affectedSegments=[]){
 const index=routeDependencies(route),engineering=(route.engineering||[]).slice();
 for(const segmentId of new Set(affectedSegments))for(const id of index.bySegment.get(segmentId)||[]){const i=index.attachments.get(id);engineering[i]=structuredClone(engineering[i]);}
 return {...route,nodes:route.nodes.slice(),segments:route.segments.slice(),engineering};
}
