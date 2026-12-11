import {resolveConnectedDatum} from './connected-datum.js';
import {connectedPortGraph,routeRecords} from './network-record-index.js';
import {routeNode,routeDependencies} from './route-dependencies.js';
import {copyRouteNodes} from '../../editor/route-copy-on-write.js';
const coords=p=>[p.x,p.y,p.z],EPS=1e-7;
// Compare only nodes participating in explicit constraints. Unlinked edits
// cannot propagate; the existing edited route remains authoritative.
export function propagateConnectedNodes(before,after,connections=[],components=[]){
 const oldRoutes=routeRecords(before),routes=routeRecords(after),{adj,resolve}=connectedPortGraph(after,connections,components);
 const old=k=>{const [rid,nid]=JSON.parse(k),r=oldRoutes.get(rid);return r&&routeNode(r,nid);};
 // A newly created port is not an existing constraint in this transaction.
 const valid=new Set([...adj.keys()].filter(k=>old(k)));
 const moved=new Map(),seen=new Set(),warnings=[],dirty=new Map();
 const order=new Map(after.map((r,i)=>[r.id,i]));
 const position=k=>{const [rid,nid]=JSON.parse(k);return [order.get(rid),routeDependencies(routes.get(rid)).nodes.get(nid)];};
 const keys=[...valid].map(k=>({k,pos:position(k)})).sort((a,b)=>a.pos[0]-b.pos[0]||a.pos[1]-b.pos[1]);
 for(const {k} of keys){const n=resolve(k),o=old(k),d=coords(n).map((v,i)=>v-coords(o)[i]);if(Math.hypot(...d)>EPS)moved.set(k,d);}
 for(const [seed,delta] of moved){
  if(seen.has(seed))continue;
  const group=[seed];seen.add(seed);
  for(let i=0;i<group.length;i++)for(const n of adj.get(group[i])||[])if(valid.has(n)&&!seen.has(n)){seen.add(n);group.push(n);}
  if(group.some(k=>moved.has(k)&&Math.hypot(...moved.get(k).map((v,i)=>v-delta[i]))>EPS)){
   warnings.push('Connected ports have incompatible requested displacements; explicit geometry retained');continue;
  }
  for(const k of group){if(moved.has(k))continue;const [rid,nid]=JSON.parse(k);if(!dirty.has(rid))dirty.set(rid,new Map());const o=old(k);dirty.get(rid).set(nid,{x:o.x+delta[0],y:o.y+delta[1],z:o.z+delta[2]});}
 }
 resolveConnectedDatum({before:oldRoutes,after:routes,connections,dirty});
 const changed=new Map();for(const [rid,nodes] of dirty)changed.set(rid,copyRouteNodes(routes.get(rid),nodes.keys(),n=>{const next={...n,...nodes.get(n.id)};if(next.elevationBasis===null)delete next.elevationBasis;return next;}));
 return {routes:after.map(r=>changed.get(r.id)||r),warnings};
}
