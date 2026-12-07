import {routeDependencies,recordLocalRouteChange,routeNode} from '../core/engineering/route-dependencies.js';
import {classifySegmentOrientation} from './route-metrics.js';
// Model records are immutable after publication. Copy only changed records;
// the route arrays are compatibility views, not a second mutation authority.
export function copyRouteNodes(route,ids,transform){
 const index=routeDependencies(route),nodes=route.nodes.slice(),changed=new Set(),affected=new Set();
 for(const id of new Set(ids)){
  const i=index.nodes.get(id);if(i===undefined)continue;
  nodes[i]=transform({...nodes[i]});changed.add(id);
  for(const sid of index.incident.get(id)||[])affected.add(sid);
 }
 if(!changed.size)return null;
 const segments=route.segments.slice();
 for(const id of affected){
  const i=index.segments.get(id),s=segments[i],a=nodes[index.nodes.get(s.from)],b=nodes[index.nodes.get(s.to)];
  if(!a||!b)continue;
  const orientation=classifySegmentOrientation(a,b);
  if(orientation!==s.orientation)segments[i]={...s,orientation};
 }
 return recordLocalRouteChange(route,{...route,nodes,segments},{nodes:[...changed]});
}
export function copyRouteForProperty(route,{id,segmentId}={}){
 if(id||segmentId){
  const key=id?'engineering':'segments',target=id||segmentId;
  const entries=route[key]||[],i=entries.findIndex(v=>v.id===target);
  if(i<0)throw Error('Engineering entity no longer exists');
  const next=entries.slice();next[i]=structuredClone(next[i]);
  return recordLocalRouteChange(route,{...route,[key]:next},id?{attachments:[id]}:{segments:[segmentId]});
 }
 return {...route,spec:structuredClone(route.spec||{}),...(route.specTemplateId?{specOverrides:structuredClone(route.specOverrides||{})}:{})};
}
export function copyRouteForTopology(route,affectedSegments=[]){
 const affected=new Set(affectedSegments);
 return {...route,nodes:route.nodes.slice(),segments:route.segments.slice(),
  engineering:(route.engineering||[]).map(e=>affected.has(e.anchor?.segmentId)?structuredClone(e):e)};
}
