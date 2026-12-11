import {connectedPortGraph,routeRecords} from './network-record-index.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {copyRouteNodes} from '../../editor/route-copy-on-write.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
import {fittingRefs,translateBoundFittings,transformLegacyFitting} from './legacy-fitting-ports.js';
const key=(r,n)=>JSON.stringify([r,n]);
function walk(seed,neighbors){
 const seen=new Set([seed]),queue=[seed];
 for(let i=0;i<queue.length;i++)for(const n of neighbors(queue[i]))if(!seen.has(n)){seen.add(n);queue.push(n);}
 return seen;
}
// Selected span is a flexible boundary, not a deleted pipe. Traverse all
// other explicit pipe edges and rigid fitting/link constraints, regardless of
// segment ordering/direction or route ownership. No nearest-point inference.
export function translateBranch({command,originals,components,connections}){
 const records=routeRecords(originals),root=records.get(command.routeId),index=root&&routeDependencies(root);
 const span=root?.segments[index.segments.get(command.segmentId)];
 if(!span||![span.from,span.to].includes(command.nodeId))throw Error('Choose an endpoint of the selected pipe span');
 const d={x:Number(command.dx),y:Number(command.dy),z:Number(command.dz)};
 if(!Object.values(d).every(Number.isFinite)||Math.hypot(d.x,d.y,d.z)===0)throw Error('Enter a nonzero XYZ translation');
 const seed=key(root.id,command.nodeId),held=key(root.id,span.from===command.nodeId?span.to:span.from);
 const {adj}=connectedPortGraph(originals,connections,components),warnings=[];
 const constraintNeighbors=k=>adj.get(k)||[];
 const neighbors=function*(k){
  yield* constraintNeighbors(k);
  const [rid,nid]=JSON.parse(k),r=records.get(rid),deps=routeDependencies(r);
  for(const sid of deps.incident.get(nid)||[]){
   if(rid===root.id&&sid===span.id)continue;
   const s=r.segments[deps.segments.get(sid)],other=s.from===nid?s.to:s.from;
   if(routeNode(r,other,deps))yield key(rid,other);
  }
 };
 let selected=walk(seed,neighbors);
 if(selected.has(held)){
  selected=walk(seed,constraintNeighbors);
  warnings.push('Alternate connected path crosses selected boundary; moved only selected endpoint and its explicit rigid port group. Verify affected spans.');
  if(selected.has(held))warnings.push('Both ends share a rigid constraint; both moved together to preserve that constraint.');
 }
 const moved=new Map();for(const k of selected){const [rid,nid]=JSON.parse(k);if(!moved.has(rid))moved.set(rid,new Set());moved.get(rid).add(nid);}
 // An explicit fixed endpoint or equipment binding is not a movable branch.
 const fixed=e=>e?.fixed===true||e?.locked===true||e?.payload?.fixed===true||e?.payload?.locked===true||/^(NOZZLE|EQUIPMENT)$/.test(e?.type||'');
 for(const r of originals){const ids=moved.get(r.id);if(!ids)continue;if(r.nodes.some(n=>ids.has(n.id)&&fixed(n))||r.segments.some(s=>fixed(s)&&(ids.has(s.from)||ids.has(s.to)))||(r.engineering||[]).some(e=>fixed(e)&&Object.values(e.ports||{}).some(n=>ids.has(n))))return {kind:'network',routes:[],components:[],connections,warnings:['Branch displacement would move a fixed endpoint or equipment; existing geometry retained']};}
 if(components.some(c=>fixed(c)&&fittingRefs(c).some(ref=>moved.get(ref.routeId)?.has(ref.nodeId))))return {kind:'network',routes:[],components:[],connections,warnings:['Branch displacement would move fixed equipment; existing geometry retained']};
 const point=p=>p&&[p.x,p.y,p.z].every(Number.isFinite)?{...p,x:p.x+d.x,y:p.y+d.y,z:p.z+d.z}:p;
 const routes=originals.map(r=>{
  const ids=moved.get(r.id);if(!ids?.size)return r;
  let next=copyRouteNodes(r,ids,point),deps=routeDependencies(r);
  const edits=[];
  for(const [i,e] of (r.engineering||[]).entries()){
   const ports=Object.values(e.ports||{}),s=r.segments[deps.segments.get(e.anchor?.segmentId)];
   if(!(ports.length?ports.every(n=>ids.has(n)):s&&ids.has(s.from)&&ids.has(s.to)))continue;
   const out={...e,lastPoint:point(e.lastPoint),payload:{...e.payload}};
   for(const k of ['point','origin','ep1','ep2','cp','bp','supportCoord','center'])if(out.payload[k])out.payload[k]=point(out.payload[k]);
   if(Array.isArray(out.payload.points))out.payload.points=out.payload.points.map(point);
   edits.push([i,out]);
  }
  if(edits.length)next={...next,engineering:replaceFixedRecords(r.engineering,edits)};
  return next;
 });
 const fitted=translateBoundFittings(components,originals,routes),updated=fitted.updated.slice();
 for(const c of components){
  if(fittingRefs(c).length)continue;
  const rid=c.attributes?.ROUTE_ID||c.metadata?.source?.routeId,ids=moved.get(rid);if(!ids)continue;
  const source=c.metadata?.source;
  if(ids.has(source?.nodeId)||ids.size===records.get(rid).nodes.length)updated.push(transformLegacyFitting(c,point));
  else warnings.push('Unbound inline component '+c.id+' retained; exact branch ownership unavailable');
 }
 return {kind:'network',routes:routes.filter((r,i)=>r!==originals[i]),components:updated,connections,warnings:[...warnings,...fitted.warnings]};
}
