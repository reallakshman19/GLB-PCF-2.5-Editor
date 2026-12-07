import {routeNode} from './route-dependencies.js';
import {fittingRefs} from './legacy-fitting-ports.js';
const empty=[],routeCache=new WeakMap(),connectionCache=new WeakMap(),componentCache=new WeakMap(),portCache=new WeakMap();
function add(map,id,value){let rows=map.get(id);if(!rows){rows=[];map.set(id,rows);}rows.push(value);}
export function routeRecords(routes=empty){
 let index=routeCache.get(routes);if(!index){index=new Map(routes.map(r=>[r.id,r]));routeCache.set(routes,index);}return index;
}
export function connectionRecords(connections=empty){
 let index=connectionCache.get(connections);if(!index){index=new Map();for(const l of connections){for(const id of new Set([l.a.routeId,l.b.routeId]))add(index,id,l);}connectionCache.set(connections,index);}return index;
}
export function componentRecords(components=empty){
 let index=componentCache.get(components);if(!index){
  const bound=new Map(),owned=new Map();
  for(const c of components){const ids=new Set(fittingRefs(c).map(r=>r.routeId)),owner=c.attributes?.ROUTE_ID||c.metadata?.source?.routeId;
   for(const id of ids)add(bound,id,c);if(owner)ids.add(owner);for(const id of ids)add(owned,id,c);
  }index={bound,owned};componentCache.set(components,index);
 }return index;
}
export function routeHasPorts(route){
 const rows=route.engineering||empty;if(!portCache.has(rows))portCache.set(rows,rows.some(e=>e.ports));return portCache.get(rows);
}
// Visit only explicit port/endpoint records. No proximity inference.
export function connectedPortGraph(routes,connections,components){
 const records=routeRecords(routes),adj=new Map(),points=new Map();
 function resolve(k){if(points.has(k))return points.get(k);const [rid,nid]=JSON.parse(k),r=records.get(rid),n=r&&routeNode(r,nid);points.set(k,n);return n;}
 function link(a,b){if(!resolve(a)||!resolve(b))return;if(!adj.has(a))adj.set(a,new Set());if(!adj.has(b))adj.set(b,new Set());adj.get(a).add(b);adj.get(b).add(a);}
 const key=(r,n)=>JSON.stringify([r,n]);
 for(const l of connections||empty)link(key(l.a.routeId,l.a.nodeId),key(l.b.routeId,l.b.nodeId));
 for(const r of routes)for(const e of r.engineering||empty){const ports=Object.values(e.ports||{});for(let i=1;i<ports.length;i++)link(key(r.id,ports[0]),key(r.id,ports[i]));}
 for(const c of components||empty){const refs=fittingRefs(c);for(let i=1;i<refs.length;i++)link(key(refs[0].routeId,refs[0].nodeId),key(refs[i].routeId,refs[i].nodeId));}
 return {adj,resolve};
}
