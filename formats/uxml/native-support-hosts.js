// Explicit native support host records and editable stations share one authority.
import {SUPPORT_HOST_STATUS,inactiveSupportHost} from '../../core/engineering/support-host-state.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const explicit=new Set(['EXACT_SOURCE','EXPLICIT_ENGINEERING']);
const point=(graph,c,roles)=>{const hits=(c?.anchorIds||[]).map(id=>graph.anchors[id]).filter(a=>roles.includes(a?.role));return hits.length===1&&finite(hits[0].point)?hits[0].point:null;};
const length=(g,c)=>{const a=point(g,c,['EP1','RUN_IN']),b=point(g,c,['EP2','RUN_OUT']);return a&&b?distance(a,b):null;};
export function readNativeSupportHosts(adapter,graph){
 const segments=new Map((adapter.segments||[]).map(s=>[s.id,s]));
 for(const support of adapter.supports||[]){
  const c=graph.components[support.componentId];if(!c||c.type!=='SUPPORT')continue;
  const rows=(support.hostCandidates||[]).filter(h=>explicit.has(h.confidence));
  if(inactiveSupportHost(c.attributes?.[SUPPORT_HOST_STATUS])){
   const derived={...c.derived};delete derived.uxmlNativeHost;
   if((support.hostCandidates||[]).length)derived.uxmlAdvisorySupportHosts=structuredClone(support.hostCandidates);
   c.derived=derived;continue;
  }
  if(rows.length>1){c.derived={...c.derived,uxmlUnresolvedSupportHost:{nativeCandidates:structuredClone(rows),reason:'Multiple explicit native support hosts'}};c.diagnostics=[...(c.diagnostics||[]),'UXML_MULTIPLE_EXPLICIT_SUPPORT_HOSTS'];(graph.uxmlDocument?.issues||[]).push(c.id+': multiple explicit native support hosts; retained standalone');continue;}
  if(rows.length!==1)continue;
  const h=rows[0],s=segments.get(h.segmentId),pipe=graph.components[h.componentId],l=pipe&&length(graph,pipe);
  if(s?.componentId!==h.componentId||pipe?.type!=='PIPE'||!(l>0)||!Number.isFinite(h.stationMm)||h.stationMm<0||h.stationMm>l){c.derived={...c.derived,uxmlUnresolvedSupportHost:{nativeCandidates:structuredClone(rows),reason:'Invalid explicit native host segment or station'}};(graph.uxmlDocument?.issues||[]).push(c.id+': invalid explicit native host; retained as provenance');continue;}
  c.derived={...c.derived,uxmlNativeHost:{componentId:pipe.id,fraction:h.stationMm/l,...(Number.isFinite(h.distanceMm)?{distanceMm:h.distanceMm}:{})}};
 }
 return graph;
}
export function writeNativeSupportHosts(adapter,graph){
 const hosts=new Map(),segments=new Map((adapter.segments||[]).filter(s=>s.type==='PIPE_AXIS').map(s=>[s.componentId,s]));
 for(const c of Object.values(graph.components||{})){const a=c.attributes||{};if(c.type==='PIPE'&&typeof a.ROUTE_ID==='string'&&typeof a.SEGMENT_ID==='string'){const k=JSON.stringify([a.ROUTE_ID,a.SEGMENT_ID]);hosts.set(k,hosts.has(k)?null:c);}}
 for(const support of adapter.supports||[]){
  const c=graph.components[support.componentId],a=c?.attributes||{};let station;
  if(inactiveSupportHost(a[SUPPORT_HOST_STATUS])){support.hostCandidates=[];continue;}
  try{station=JSON.parse(a['ENGINEERING-ATTACHMENT']);}catch{}
  const host=hosts.get(JSON.stringify([a.ROUTE_ID,station?.segmentId])),seg=segments.get(host?.id),f=station?.fraction,l=host&&length(graph,host);
  if(!host||!seg||!(l>0)||!Number.isFinite(f)||f<0||f>1)continue;
  const p=point(graph,c,['ORIGIN','SUPPORT_ORIGIN']),u=point(graph,host,['EP1','RUN_IN']),v=point(graph,host,['EP2','RUN_OUT']);
  if(!p||!u||!v)continue;
  const q={x:u.x+(v.x-u.x)*f,y:u.y+(v.y-u.y)*f,z:u.z+(v.z-u.z)*f};
  const d={x:p.x-q.x,y:p.y-q.y,z:p.z-q.z};
  // Preserve current geometry and editor declaration, but do not assert an
  // invalidated native host as exact after a non-rigid pipe edit.
  if(Math.abs((d.x*(v.x-u.x)+d.y*(v.y-u.y)+d.z*(v.z-u.z))/l)>1e-6){support.hostCandidates=[];continue;}
  support.hostCandidates=[{componentId:host.id,segmentId:seg.id,stationMm:l*f,distanceMm:distance(p,q),confidence:'EXPLICIT_ENGINEERING'}];
 }
 return adapter;
}
