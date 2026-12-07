import {routeModelToComponents} from './route-engine-utils.js';
// Weak keys keep old undo versions reusable without retaining discarded routes.
// Compare actual immutable dependency objects, not geometry fingerprints.
const routes=new WeakMap(),segments=new WeakMap(),corners=new WeakMap(),nodeLists=new WeakMap();
function getNodeReferences(route){
 let index=nodeLists.get(route.nodes);
 if(!index){index=new Map(route.nodes.map(n=>[n.id,n]));nodeLists.set(route.nodes,index);}
 return index;
}
function memo(cache,key,deps,build){
 const prior=cache.get(key);
 if(prior&&prior.deps.length===deps.length&&deps.every((d,i)=>d===prior.deps[i]))return prior.value;
 const value=build();cache.set(key,{deps,value});return value;
}
export function projectImmutableRoute(route){
 let result=routes.get(route);if(result)return result;
 const nodes=getNodeReferences(route);
 result=routeModelToComponents([route],[],[],{
  segment:(s,build)=>memo(segments,s,[route.id,route.spec,nodes.get(s.from),nodes.get(s.to)],build),
  corner:(a,b,build)=>memo(corners,a,[route.id,route.spec,b,nodes.get(a.from),nodes.get(a.to),nodes.get(b.to)],build)
 });
 routes.set(route,result);return result;
}
