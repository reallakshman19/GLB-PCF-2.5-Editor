import {deleteRouteRecords} from '../../editor/local-topology-command.js';
// A deleted physical span cannot continue to act as a phantom network link.
// Keep unaffected spans, attachment coordinates and historical source inventory.
export function preparePipeScopeDeletion({command,originals,components,connections,uxmlSource}){
 const route=originals.find(r=>r.id===command.routeId),span=route?.segments.find(s=>s.id===command.segmentId);
 if(!span)throw Error('Selected pipe span no longer exists');
 const next=deleteRouteRecords(route,{segmentId:span.id});
 const owned=new Set(next.segments.flatMap(s=>[s.from,s.to]));
 for(const e of next.engineering||[])for(const nodeId of Object.values(e.ports||{}))owned.add(nodeId);
 const removeRoute=!next.segments.length&&!(next.engineering||[]).length;
 const lost=new Set(removeRoute?route.nodes.map(n=>n.id):[span.from,span.to].filter(n=>!owned.has(n)));
 const orphan=ref=>ref?.routeId===route.id&&lost.has(ref.nodeId);
 const links=connections.filter(l=>!orphan(l.a)&&!orphan(l.b)),updated=[],warnings=[];
 const removedLinks=connections.length-links.length;if(removedLinks)warnings.push(removedLinks+' obsolete connection(s) removed with selected span');
 for(const c of components){
  const refs=c.metadata?.portRefs||{},removed=Object.entries(refs).filter(([,ref])=>orphan(ref));
  if(!removed.length)continue;
  const keep=Object.fromEntries(Object.entries(refs).filter(([,ref])=>!orphan(ref)));
  updated.push({...c,metadata:{...c.metadata,portRefs:keep,detachedSourcePorts:[...(c.metadata?.detachedSourcePorts||[]),...removed.map(([role,ref])=>({role,...ref,reason:'host span deleted'}))]}});
  warnings.push(c.id+': '+removed.length+' port binding(s) detached; physical geometry retained');
 }
 for(const e of next.engineering||[])if(e.warning&&e.anchor===null)warnings.push(e.id+': '+e.warning);
 // An intentional deletion is distinct from a TopoFix reconciliation. Keep
 // the historical record and affected port custody; do not auto-bridge it.
 const projection=new Map(uxmlSource?.projectionIds||[]),liveId='route:'+route.id+':seg:'+span.id,original=projection.get(liveId)||(span.uxmlSourceId&&projection.get('route:'+route.id+':seg:source')===span.uxmlSourceId?span.uxmlSourceId:null);
 let nextSource;
 if(original&&uxmlSource?.graph?.components?.[original]){
  const graph=uxmlSource.graph,document=graph.document||{},removesSourceOwner=!next.segments.some(s=>projection.get('route:'+route.id+':seg:'+s.id)===original||s.uxmlSourceId===original);
  const receipt={sourceId:original,liveId,routeId:route.id,segmentId:span.id,authority:'USER_SELECTED_PIPE_SCOPE_DELETE',removesSourceOwner,originalSpan:span,originalNodes:route.nodes.filter(n=>n.id===span.from||n.id===span.to),removedConnectionIds:connections.filter(l=>orphan(l.a)||orphan(l.b)).map(l=>l.id),detachedComponentIds:updated.map(c=>c.id)};
  nextSource={...uxmlSource,graph:{...graph,document:{...document,sourceEditReceipts:[...(document.sourceEditReceipts||[]),receipt]}}};
 }
 return {kind:'network',routes:removeRoute?[]:[next],removedRouteIds:removeRoute?[route.id]:[],components:updated,connections:links,warnings,...(nextSource?{uxmlSource:nextSource}:{})};
}
