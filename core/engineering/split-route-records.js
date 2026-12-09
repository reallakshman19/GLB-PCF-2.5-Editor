import {routeDependencies,routeNode} from './route-dependencies.js';
import {fittingRefs} from './legacy-fitting-ports.js';
const uid=prefix=>prefix+'-'+(globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random());
const xyz=p=>[p.x,p.y,p.z];
const sameForward=(a,b,c)=>{
 const u=xyz(b).map((v,i)=>v-xyz(a)[i]),v=xyz(c).map((v,i)=>v-xyz(b)[i]),m=Math.hypot(...u)*Math.hypot(...v);
 return m>0&&u.reduce((s,x,i)=>s+x*v[i],0)/m>1-1e-10;
};
// Partition an authored route at a cut vertex. Explicit fittings are
// hyperedges: a split may never divide their ports or fabricate a weld.
// The selected segment determines which connected side gets a new route.
export function prepareRouteSplit({command,originals,connections,components}){
 const route=originals.find(r=>r.id===command.routeId),cut=command.nodeId,seed=command.segmentId;
 const warn=message=>({kind:'network',routes:[],components:[],connections,warnings:[message],activeRouteId:route?.id});
 if(!route)return warn('Route unavailable; existing model retained');
 const index=routeDependencies(route),node=routeNode(route,cut,index),selected=route.segments[index.segments.get(seed)];
 if(!node||!selected||![selected.from,selected.to].includes(cut))return warn('Choose an endpoint of the selected pipe span');
 if((index.byNode.get(cut)||[]).length)return warn('Selected node belongs to an authored fitting; split at an adjacent straight pipe node instead. Existing geometry retained.');
 const adjacency=new Map(),add=(a,b)=>{if(a===cut||b===cut)return;if(!adjacency.has(a))adjacency.set(a,new Set());adjacency.get(a).add(b);};
 const link=(a,b)=>{add(a,b);add(b,a);};
 for(const s of route.segments)link(s.from,s.to);
 for(const e of route.engineering||[]){const ports=Object.values(e.ports||{});for(let i=1;i<ports.length;i++)link(ports[0],ports[i]);}
 // External legacy fittings that bridge two route nodes also preserve
 // rigid port ownership, irrespective of source attribute aliases.
 for(const c of components){const ids=fittingRefs(c).filter(r=>r.routeId===route.id).map(r=>r.nodeId);for(let i=1;i<ids.length;i++)link(ids[0],ids[i]);}
 const root=selected.from===cut?selected.to:selected.from,movedNodes=new Set([root]),queue=[root];
 for(let i=0;i<queue.length;i++)for(const v of adjacency.get(queue[i])||[])if(!movedNodes.has(v)){movedNodes.add(v);queue.push(v);}
 const movedSegments=new Set(route.segments.filter(s=>movedNodes.has(s.from)||movedNodes.has(s.to)).map(s=>s.id));
 if(!movedSegments.size||movedSegments.size===route.segments.length)return warn('The selected node does not separate the route (end or connected loop); existing model retained.');
 const oldSegments=route.segments.filter(s=>!movedSegments.has(s.id)),newSegments=route.segments.filter(s=>movedSegments.has(s.id));
 const converted=new Set(route.convertedBendNodes||[]);
 // A derived schematic corner is created from consecutive segment pairs.
 // Preserve it by selecting a straight partition instead of silently
 // dropping the corner or introducing an artificial inline fitting.
 for(let i=1;i<route.segments.length;i++){
  const a=route.segments[i-1],b=route.segments[i];
  if(a.to!==b.from||movedSegments.has(a.id)===movedSegments.has(b.id)||converted.has(a.to))continue;
  if(!sameForward(routeNode(route,a.from,index),routeNode(route,a.to,index),routeNode(route,b.to,index)))return warn('This cut crosses a derived elbow; choose an adjacent straight node to preserve the elbow.');
 }
 const newId=command.newRouteId||uid('route'),newCut=command.newNodeId||uid('node'),warnings=[],oldEngineering=[],newEngineering=[];
 if(newId===route.id||index.nodes.has(newCut))throw Error('Split identity already exists');
 const remapNode=id=>id===cut?newCut:id;
 const remapPayload=p=>{
  if(!p)return p;const out={...p};
  if(out.routeId===route.id)out.routeId=newId;
  if(out.nodeId===cut)out.nodeId=newCut;
  return out;
 };
 for(const e of route.engineering||[]){
  const ports=Object.values(e.ports||{}),byAnchor=e.anchor&&movedSegments.has(e.anchor.segmentId),byPorts=ports.length&&ports.every(id=>movedNodes.has(id)),bySource=e.sourceSegmentId&&movedSegments.has(e.sourceSegmentId);
  if(ports.length&&(ports.some(id=>movedNodes.has(id))||byAnchor||bySource)&&!byPorts)return warn('Cut crosses authored fitting '+e.id+'; existing geometry retained.');
  if(byAnchor||byPorts||bySource)newEngineering.push({...e,payload:remapPayload(e.payload),...(e.ports?{ports:Object.fromEntries(Object.entries(e.ports).map(([k,v])=>[k,remapNode(v)]))}:{})});
  else{oldEngineering.push(e);if(!e.anchor&&!ports.length&&!e.sourceSegmentId)warnings.push('Unbound attachment '+e.id+' retained on original route');}
 }
 const old={...route,nodes:route.nodes.filter(n=>!movedNodes.has(n.id)),segments:oldSegments,engineering:oldEngineering};
 const next={...route,id:newId,nodes:route.nodes.filter(n=>movedNodes.has(n.id)||n.id===cut).map(n=>n.id===cut?{...n,id:newCut}:n),segments:newSegments.map(s=>s.from===cut||s.to===cut?{...s,from:remapNode(s.from),to:remapNode(s.to)}:s),engineering:newEngineering};
 for(const key of ['convertedBendNodes','convertedTeeNodes'])if(route[key]){old[key]=route[key].filter(id=>!movedNodes.has(id));next[key]=route[key].filter(id=>movedNodes.has(id)).map(remapNode);}
 const movedRef=r=>r?.routeId===route.id&&movedNodes.has(r.nodeId)?{...r,routeId:newId}:r;
 const updated=[];
 for(const c of components){
  const attrs=c.attributes||{},source=c.metadata?.source,refs=c.metadata?.portRefs||{},owned=attrs.ROUTE_ID===route.id||source?.routeId===route.id;
  const sourceMoved=owned&&(movedNodes.has(source?.nodeId)||movedSegments.has(source?.segmentId)||movedSegments.has(attrs.SEGMENT_ID));
  const mappedRefs=Object.fromEntries(Object.entries(refs).map(([k,v])=>[k,movedRef(v)]));
  const refMoved=Object.keys(refs).some(k=>mappedRefs[k]!==refs[k]);
  const allOwnedPortsMoved=owned&&fittingRefs(c).filter(r=>r.routeId===route.id).length>0&&fittingRefs(c).filter(r=>r.routeId===route.id).every(r=>movedNodes.has(r.nodeId));
  const moveOwner=sourceMoved||allOwnedPortsMoved;
  if(!moveOwner&&!refMoved){if(owned&&!source?.nodeId&&!source?.segmentId&&!attrs.SEGMENT_ID&&!fittingRefs(c).length)warnings.push('Unbound component '+c.id+' retained on original route');continue;}
  updated.push({...c,attributes:moveOwner?{...attrs,ROUTE_ID:newId}:attrs,metadata:{...c.metadata,...(moveOwner&&source?{source:remapPayload(source)}:{}),...(c.metadata?.portRefs?{portRefs:mappedRefs}:{})}});
 }
 const links=connections.map(l=>{const a=movedRef(l.a),b=movedRef(l.b);return a!==l.a||b!==l.b?{...l,a,b}:l;});
 links.push({id:command.connectionId||uid('connection'),a:{routeId:route.id,nodeId:cut},b:{routeId:newId,nodeId:newCut},gapAtLink:0});
 return {kind:'network',routes:[old,next],components:updated,connections:links,warnings,activeRouteId:newId};
}
