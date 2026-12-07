import {fittingClosureLinks} from './legacy-fitting-ports.js';
import {classifySegmentOrientation} from '../../editor/route-metrics.js';
const key=(r,n)=>JSON.stringify([r,n]);
const coords=p=>[p.x,p.y,p.z];
const EPS=1e-7;
// Propagate a requested displacement across explicit endpoint links and rigid
// fitting ports. Unrelated segments/routes are not translated wholesale.
export function propagateConnectedNodes(before,after,connections=[],components=[]){
 const old=new Map(),current=new Map(),routes=new Map(),adj=new Map();
 for(const r of before)for(const n of r.nodes)old.set(key(r.id,n.id),n);
 for(const r of after){
  routes.set(r.id,r);
  for(const n of r.nodes)current.set(key(r.id,n.id),n);
 }
 function link(a,b){
  if(!old.has(a)||!old.has(b)||!current.has(a)||!current.has(b))return;
  if(!adj.has(a))adj.set(a,new Set());if(!adj.has(b))adj.set(b,new Set());
  adj.get(a).add(b);adj.get(b).add(a);
 }
 for(const l of connections)link(key(l.a.routeId,l.a.nodeId),key(l.b.routeId,l.b.nodeId));
 for(const r of after)for(const e of r.engineering||[]){
  const ports=Object.values(e.ports||{});for(let i=1;i<ports.length;i++)link(key(r.id,ports[0]),key(r.id,ports[i]));
 }
 fittingClosureLinks(components,link);
 const moved=new Map(),seen=new Set(),warnings=[];
 for(const [k,n] of current){
  const o=old.get(k);if(!o)continue;
  const d=coords(n).map((v,i)=>v-coords(o)[i]);
  if(Math.hypot(...d)>EPS)moved.set(k,d);
 }
 const changed=new Map(),dirty=new Map();
 for(const [seed,delta] of moved){
  if(seen.has(seed)||!adj.has(seed))continue;
  const group=[seed];seen.add(seed);
  for(let i=0;i<group.length;i++)for(const n of adj.get(group[i])||[])if(!seen.has(n)){seen.add(n);group.push(n);}
  // Rotations or multiple incompatible displacements are explicit user edits,
  // not a reason to invent an arbitrary rigid-fitting solution.
  if(group.some(k=>moved.has(k)&&Math.hypot(...moved.get(k).map((v,i)=>v-delta[i]))>EPS)){
   warnings.push('Connected ports have incompatible requested displacements; explicit geometry retained');continue;
  }
  for(const k of group){
   if(moved.has(k))continue;
   const [rid,nid]=JSON.parse(k),r=routes.get(rid),o=old.get(k);
   if(!r||!o)continue;
   if(!changed.has(rid))changed.set(rid,{...r,nodes:r.nodes.slice(),segments:r.segments.slice()});
   const out=changed.get(rid),i=out.nodes.findIndex(n=>n.id===nid);
   out.nodes[i]={...out.nodes[i],x:o.x+delta[0],y:o.y+delta[1],z:o.z+delta[2]};
   if(!dirty.has(rid))dirty.set(rid,new Set());dirty.get(rid).add(nid);
  }
 }
 for(const [rid,r] of changed){
  const nodes=new Map(r.nodes.map(n=>[n.id,n])),ids=dirty.get(rid);
  r.segments=r.segments.map(s=>ids.has(s.from)||ids.has(s.to)?{...s,orientation:classifySegmentOrientation(nodes.get(s.from),nodes.get(s.to))}:s);
 }
 return {routes:after.map(r=>changed.get(r.id)||r),warnings};
}
