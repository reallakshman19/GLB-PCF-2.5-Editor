import {classifySegmentOrientation} from './route-metrics.js';
// Model records are immutable after publication. Copy only changed records;
// the route arrays are compatibility views, not a second mutation authority.
export function copyRouteNodes(route,ids,transform){
 const selected=new Set(ids),changed=new Map();
 const nodes=route.nodes.map(n=>{
  if(!selected.has(n.id))return n;
  const next=transform({...n});changed.set(n.id,next);return next;
 });
 if(!changed.size)return null;
 const segments=route.segments.map(s=>{
  if(!changed.has(s.from)&&!changed.has(s.to))return s;
  return s;
 });
 const index=new Map(nodes.map(n=>[n.id,n]));
 for(let i=0;i<segments.length;i++){
  const s=segments[i];if(!changed.has(s.from)&&!changed.has(s.to))continue;
  const a=index.get(s.from),b=index.get(s.to);
  if(!a||!b)continue;
  const orientation=classifySegmentOrientation(a,b);
  if(orientation!==s.orientation)segments[i]={...s,orientation};
 }
 return {...route,nodes,segments};
}
export function copyRouteForProperty(route,{id,segmentId}={}){
 if(id||segmentId){
  const key=id?'engineering':'segments',target=id||segmentId;
  const entries=route[key]||[],i=entries.findIndex(v=>v.id===target);
  if(i<0)throw Error('Engineering entity no longer exists');
  const next=entries.slice();next[i]=structuredClone(next[i]);
  return {...route,[key]:next};
 }
 return {...route,spec:structuredClone(route.spec||{}),...(route.specTemplateId?{specOverrides:structuredClone(route.specOverrides||{})}:{})};
}
export function copyRouteForTopology(route,affectedSegments=[]){
 const affected=new Set(affectedSegments);
 return {...route,nodes:route.nodes.slice(),segments:route.segments.slice(),
  engineering:(route.engineering||[]).map(e=>affected.has(e.anchor?.segmentId)?structuredClone(e):e)};
}
