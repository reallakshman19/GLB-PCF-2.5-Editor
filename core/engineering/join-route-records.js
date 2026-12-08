import {classifySegmentOrientation} from '../../editor/route-metrics.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
const uid=prefix=>prefix+'-'+(globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random());
const equal=(a,b)=>a===b||(a&&b&&typeof a==='object'&&typeof b==='object'&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k])));
const header=r=>Object.fromEntries(Object.entries(r).filter(([k])=>!['id','nodes','segments','engineering','convertedBendNodes','convertedTeeNodes'].includes(k)));
// Reverse only an unambiguous pipe chain. Physical directional fittings,
// externally-owned fitting ports and directional restraints retain their
// original direction and are linked instead of being silently reversed.
function endRole(route,id,index){
 if((index.incident.get(id)||[]).length!==1||(index.byNode.get(id)||[]).length)return null;
 if(route.segments[0]?.from===id)return 'start';
 if(route.segments.at(-1)?.to===id)return 'end';
 return null;
}
function reversedChain(route,components){
 const ss=route.segments,ids=new Set([ss[0]?.from,...ss.map(s=>s.to)]);
 if(!ss.length||ss.some((s,i)=>(s.kind||'PIPE')!=='PIPE'||i>0&&ss[i-1].to!==s.from)||ids.size!==ss.length+1||ids.size!==route.nodes.length)return null;
 if((route.convertedBendNodes||[]).length||(route.convertedTeeNodes||[]).length)return null;
 if((route.engineering||[]).some(e=>e.type!=='SUPPORT'||e.ports||!e.anchor||(e.restraints||[]).some(r=>r.frame==='PIPE'&&(r.unilateral||!['LATERAL','AXIAL'].includes(r.direction)||r.gap!=null))))return null;
 if(components.some(c=>c.attributes?.ROUTE_ID===route.id||c.attributes?.BRANCH_ROUTE_ID===route.id||c.metadata?.source?.routeId===route.id||c.metadata?.source?.branchRouteId===route.id||Object.values(c.metadata?.portRefs||{}).some(r=>r?.routeId===route.id)))return null;
 const index=routeDependencies(route),nodes=[ss[0].from,...ss.map(s=>s.to)].reverse().map(id=>routeNode(route,id,index));
 return {...route,nodes,segments:[...ss].reverse().map(s=>({...s,from:s.to,to:s.from,orientation:classifySegmentOrientation(routeNode(route,s.to,index),routeNode(route,s.from,index))})),engineering:(route.engineering||[]).map(e=>({...e,anchor:{...e.anchor,fraction:1-e.anchor.fraction}}))};
}
export function prepareRouteJoin(capture){
 const {command,originals,connections,components}=capture;let a=originals.find(r=>r.id===command.a.routeId),b=originals.find(r=>r.id===command.b.routeId);
 if(!a||!b||a===b)throw Error('Choose ends on two existing routes');
 const da=routeDependencies(a),db=routeDependencies(b);let na=routeNode(a,command.a.nodeId,da),nb=routeNode(b,command.b.nodeId,db);
 if(!na||!nb)throw Error('Selected endpoint no longer exists');
 const gap=Math.hypot(na.x-nb.x,na.y-nb.y,na.z-nb.z),limit=Number(command.toleranceMm??0.001);
 if(!Number.isFinite(limit)||limit<0||limit>25)throw Error('Connection tolerance must be 0–25 mm');
 // Do not weld separated points; retain explicit connection and report gap.
 const ar=endRole(a,na.id,da),br=endRole(b,nb.id,db);
 const compatible=equal(header(a),header(b)),aa=ar==='end'?a:ar==='start'?reversedChain(a,components):null,bb=br==='start'?b:br==='end'?reversedChain(b,components):null,forward=!!aa&&!!bb;
 const existing=connections.find(l=>(l.a.routeId===a.id&&l.a.nodeId===na.id&&l.b.routeId===b.id&&l.b.nodeId===nb.id)||(l.b.routeId===a.id&&l.b.nodeId===na.id&&l.a.routeId===b.id&&l.a.nodeId===nb.id));
 if(gap!==0||!forward||!compatible){
  return {kind:'network',routes:[],components:[],connections:existing?connections:[...connections,{id:command.id||uid('connection'),a:command.a,b:command.b,gapAtLink:gap}],warnings:['Ends linked without merging routes: '+(gap>limit?'existing '+gap.toFixed(3)+' mm gap exceeds requested tolerance':gap!==0?'existing gap retained':!forward?'directional topology retained':'different route specifications or metadata retained')],activeRouteId:a.id};
 }
 a=aa;b=bb;na=routeNode(a,na.id);nb=routeNode(b,nb.id);
 const nodes=new Map([[nb.id,na.id]]),segments=new Map(),attachments=new Map();
 const remap=(map,used,id,prefix)=>{if(id==null)return id;if(!map.has(id)){let next=id;while(used.has(next))next=uid(prefix);map.set(id,next);used.add(next);}return map.get(id);};
 const usedNodes=new Set(a.nodes.map(n=>n.id)),usedSegments=new Set(a.segments.map(s=>s.id)),usedAttachments=new Set((a.engineering||[]).map(e=>e.id));
 for(const n of b.nodes)remap(nodes,usedNodes,n.id,'node');
 for(const s of b.segments)remap(segments,usedSegments,s.id,'segment');
 for(const e of b.engineering||[])remap(attachments,usedAttachments,e.id,'attachment');
 const node=id=>remap(nodes,usedNodes,id,'node'),segment=id=>remap(segments,usedSegments,id,'segment');
 const ref=r=>r?.routeId===b.id?{...r,routeId:a.id,nodeId:nodes.get(r.nodeId)??r.nodeId}:r;
 const payload=(p,id)=>{if(!p||typeof p!=='object')return p;const next={...p};if(next.routeId===b.id)next.routeId=a.id;if(next.branchRouteId===b.id)next.branchRouteId=a.id;if(next.nodeId&&nodes.has(next.nodeId))next.nodeId=node(next.nodeId);if(next.segmentId&&segments.has(next.segmentId))next.segmentId=segment(next.segmentId);if(id&&next.id)next.id=id;return next;};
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
