import {routeDependencies,routeNode} from './route-dependencies.js';
const uid=prefix=>prefix+'-'+(globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random());
const equal=(a,b)=>a===b||(a&&b&&typeof a==='object'&&typeof b==='object'&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k])));
const header=r=>Object.fromEntries(Object.entries(r).filter(([k])=>!['id','nodes','segments','engineering','convertedBendNodes','convertedTeeNodes'].includes(k)));
export function prepareRouteJoin(capture){
 const {command,originals,connections,components}=capture,a=originals.find(r=>r.id===command.a.routeId),b=originals.find(r=>r.id===command.b.routeId);
 if(!a||!b||a===b)throw Error('Choose ends on two existing routes');
 const da=routeDependencies(a),db=routeDependencies(b),na=routeNode(a,command.a.nodeId,da),nb=routeNode(b,command.b.nodeId,db);
 if(!na||!nb)throw Error('Selected endpoint no longer exists');
 const gap=Math.hypot(na.x-nb.x,na.y-nb.y,na.z-nb.z),limit=Number(command.toleranceMm??0.001);
 if(!Number.isFinite(limit)||limit<0||limit>25)throw Error('Connection tolerance must be 0–25 mm');
 if(gap>limit)throw Error('Selected ends are outside requested connection tolerance');
 // Concatenate without reversing directional fittings or changing pipe class.
 // Different specifications or a nonzero gap retain independent route ownership.
 const forward=a.nodes.at(-1)===na&&b.nodes[0]===nb&&(da.incident.get(na.id)||[]).length===1&&(db.incident.get(nb.id)||[]).length===1&&!(da.byNode.get(na.id)||[]).length&&!(db.byNode.get(nb.id)||[]).length&&a.segments.at(-1)?.to===na.id&&b.segments[0]?.from===nb.id;
 const existing=connections.find(l=>(l.a.routeId===a.id&&l.a.nodeId===na.id&&l.b.routeId===b.id&&l.b.nodeId===nb.id)||(l.b.routeId===a.id&&l.b.nodeId===na.id&&l.a.routeId===b.id&&l.a.nodeId===nb.id));
 if(gap!==0||!forward||!equal(header(a),header(b))){
  return {kind:'network',routes:[],components:[],connections:existing?connections:[...connections,{id:command.id||uid('connection'),a:command.a,b:command.b,gapAtLink:gap}],warnings:['Ends linked without merging routes: '+(gap!==0?'existing gap retained':!forward?'directional topology retained':'different route specifications or metadata retained')],activeRouteId:a.id};
 }
 const nodes=new Map([[nb.id,na.id]]),segments=new Map(),attachments=new Map();
 const remap=(map,used,id,prefix)=>{if(id==null)return id;if(!map.has(id)){let next=id;while(used.has(next))next=uid(prefix);map.set(id,next);used.add(next);}return map.get(id);};
 const usedNodes=new Set(a.nodes.map(n=>n.id)),usedSegments=new Set(a.segments.map(s=>s.id)),usedAttachments=new Set((a.engineering||[]).map(e=>e.id));
 for(const n of b.nodes)remap(nodes,usedNodes,n.id,'node');
 for(const s of b.segments)remap(segments,usedSegments,s.id,'segment');
 for(const e of b.engineering||[])remap(attachments,usedAttachments,e.id,'attachment');
 const node=id=>remap(nodes,usedNodes,id,'node'),segment=id=>remap(segments,usedSegments,id,'segment');
 const ref=r=>r?.routeId===b.id?{...r,routeId:a.id,nodeId:node(r.nodeId)}:r;
 const payload=(p,id)=>{if(!p||typeof p!=='object')return p;const next={...p};if(next.routeId===b.id)next.routeId=a.id;if(next.branchRouteId===b.id)next.branchRouteId=a.id;if(next.nodeId)next.nodeId=node(next.nodeId);if(next.segmentId)next.segmentId=segment(next.segmentId);if(id&&next.id)next.id=id;return next;};
 const merged={...a,nodes:[...a.nodes,...b.nodes.filter(n=>n!==nb).map(n=>({...n,id:node(n.id)}))],segments:[...a.segments,...b.segments.map(s=>({...s,id:segment(s.id),from:node(s.from),to:node(s.to)}))],engineering:[...(a.engineering||[]),...(b.engineering||[]).map(e=>({...e,id:attachments.get(e.id),payload:payload(e.payload,attachments.get(e.id)),anchor:e.anchor?{...e.anchor,segmentId:segment(e.anchor.segmentId)}:e.anchor,ports:e.ports?Object.fromEntries(Object.entries(e.ports).map(([k,v])=>[k,node(v)])):e.ports,...(e.sourceSegmentId?{sourceSegmentId:segment(e.sourceSegmentId)}:{})}))]};
 for(const k of ['convertedBendNodes','convertedTeeNodes'])if(a[k]||b[k])merged[k]=[...(a[k]||[]),...(b[k]||[]).map(node)];
 const changed=[];
 for(const c of components){
  const source=c.metadata?.source,attrs=c.attributes||{},refs=c.metadata?.portRefs||{};
  const owned=attrs.ROUTE_ID===b.id||source?.routeId===b.id,branch=attrs.BRANCH_ROUTE_ID===b.id||source?.branchRouteId===b.id;
  if(!owned&&!branch&&!Object.values(refs).some(r=>r?.routeId===b.id))continue;
  const next={...c,attributes:{...attrs,...(attrs.ROUTE_ID===b.id?{ROUTE_ID:a.id}:{}),...(attrs.BRANCH_ROUTE_ID===b.id?{BRANCH_ROUTE_ID:a.id}:{})},metadata:{...c.metadata,...(source&&typeof source==='object'?{source:owned?payload(source):{...source,...(source.branchRouteId===b.id?{branchRouteId:a.id}:{})}}:{}),...(c.metadata?.portRefs?{portRefs:Object.fromEntries(Object.entries(refs).map(([k,v])=>[k,ref(v)]))}:{})}};
  changed.push(next);
 }
 const links=connections.map(l=>l.a.routeId===b.id||l.b.routeId===b.id?{...l,a:ref(l.a),b:ref(l.b)}:l).filter(l=>!(l.a.routeId===l.b.routeId&&l.a.nodeId===l.b.nodeId));
 return {kind:'network',routes:[merged],removedRouteIds:[b.id],components:changed,connections:links,warnings:[],activeRouteId:a.id};
}
