import {fittingClosureLinks,fittingRefs,transformLegacyFitting} from './legacy-fitting-ports.js';
import {rotationTransform} from './network-rigid-transform.js';
import {classifySegmentOrientation} from '../../editor/route-metrics.js';
const key=(r,n)=>JSON.stringify([r,n]);
export function rotateConnectedNodes({command,originals,components,connections}){
 const root=originals.find(r=>r.id===command.routeId),selected=new Set(command.nodeIds??root.nodes.map(n=>n.id)),known=new Set(),adj=new Map(),warnings=[];
 const {point,vector}=rotationTransform(command.pivot,String(command.axis).toUpperCase(),Number(command.angle));
 for(const r of originals)for(const n of r.nodes)known.add(key(r.id,n.id));
 function link(a,b){if(!known.has(a)||!known.has(b))return;if(!adj.has(a))adj.set(a,new Set());if(!adj.has(b))adj.set(b,new Set());adj.get(a).add(b);adj.get(b).add(a);}
 for(const l of connections)link(key(l.a.routeId,l.a.nodeId),key(l.b.routeId,l.b.nodeId));
 for(const r of originals)for(const e of r.engineering||[]){const ports=Object.values(e.ports||{});for(let i=1;i<ports.length;i++)link(key(r.id,ports[0]),key(r.id,ports[i]));}
 fittingClosureLinks(components,link);
 const moved=new Set(root.nodes.filter(n=>selected.has(n.id)).map(n=>key(root.id,n.id))),queue=[...moved];
 for(let i=0;i<queue.length;i++)for(const n of adj.get(queue[i])||[])if(!moved.has(n)){moved.add(n);queue.push(n);}
 const routes=[],full=new Set(),nodeSets=new Map();
 const points=['point','origin','ep1','ep2','cp','bp','supportCoord','center'],vectors=['branchDirection','pipeAxis','direction','normal','axisX','axisY'];
 function transformFields(target){if(!target)return;for(const k of points)if(target[k])target[k]=point(target[k]);for(const k of vectors)if(target[k])target[k]=vector(target[k]);if(Array.isArray(target.points))target.points=target.points.map(point);}
 for(const r of originals){
  const ids=new Set(r.nodes.filter(n=>moved.has(key(r.id,n.id))).map(n=>n.id));if(!ids.size)continue;nodeSets.set(r.id,ids);
  if(ids.size===r.nodes.length)full.add(r.id);
  const nodes=r.nodes.map(n=>ids.has(n.id)?point(n):n),index=new Map(nodes.map(n=>[n.id,n]));
  const segments=r.segments.map(s=>ids.has(s.from)||ids.has(s.to)?{...s,orientation:classifySegmentOrientation(index.get(s.from),index.get(s.to))}:s);
  const oldSegments=new Map(r.segments.map(s=>[s.id,s]));
  const engineering=(r.engineering||[]).map(e=>{
   const s=oldSegments.get(e.anchor?.segmentId),ports=Object.values(e.ports||{});
   if(!(ports.length?ports.every(n=>ids.has(n)):s&&ids.has(s.from)&&ids.has(s.to)))return e;
   const out=structuredClone(e);out.lastPoint=point(out.lastPoint);out.branchDirection=vector(out.branchDirection);transformFields(out.payload);return out;
  });
  routes.push({...r,nodes,segments,...(r.engineering?{engineering}:{})});
 }
 const updated=[];
 for(const c of components){
  const refs=fittingRefs(c);
  if(refs.length){if(refs.every(r=>moved.has(key(r.routeId,r.nodeId))))updated.push(transformLegacyFitting(c,point,vector));else if(refs.some(r=>moved.has(key(r.routeId,r.nodeId))))warnings.push('Unresolved rotated fitting: '+c.id);continue;}
  const routeId=c.attributes?.ROUTE_ID||c.metadata?.source?.routeId,source=c.metadata?.source;
  if(!nodeSets.has(routeId))continue;
  if(!full.has(routeId)&&!nodeSets.get(routeId).has(source?.nodeId)){warnings.push('Legacy inline component '+c.id+' retained; exact rotated attachment unavailable');continue;}
  const out=structuredClone(c);transformFields(out.geometry);transformFields(out.metadata?.source);for(const k of ['circleCoord','squarePos'])if(out.metadata?.[k])out.metadata[k]=point(out.metadata[k]);updated.push(out);
 }
 return {kind:'network',routes,components:updated,connections,warnings};
}
