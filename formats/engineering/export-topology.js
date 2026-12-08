// Export connections from actual engineering incidence, not geometric coincidence.
const nodeKey=(routeId,nodeId)=>JSON.stringify([routeId,nodeId]);
const roleMap={runIn:'EP1',runOut:'EP2',branch:'BRANCH_OUT',ep1:'EP1',ep2:'EP2',bp:'BRANCH_OUT',EP1:'EP1',EP2:'EP2',BRANCH_OUT:'BRANCH_OUT'};
export function appendAuthoredTopology(graph,model,entries){
 const routes=new Map((model.routes||[]).map(r=>[r.id,new Map((r.segments||[]).map(s=>[s.id,s]))]));
 const byNode=new Map();
 function bind(c,role,routeId,nodeId){
  if(typeof routeId!=='string'||typeof nodeId!=='string')return;
  const record=graph.components[c.id],anchorId=record?.anchorIds.find(id=>graph.anchors[id]?.role===role);
  if(!anchorId)return;
  const key=nodeKey(routeId,nodeId);let ids=byNode.get(key);if(!ids)byNode.set(key,ids=new Set());ids.add(anchorId);
 }
 for(const c of entries){
  const routeId=c.attributes?.ROUTE_ID||c.metadata?.source?.routeId,segId=c.attributes?.SEGMENT_ID||c.metadata?.source?.segmentId;
  const segment=routes.get(routeId)?.get(segId);
  if(segment){bind(c,'EP1',routeId,segment.from);bind(c,'EP2',routeId,segment.to);}
  for(const [role,id] of Object.entries(c.metadata?.ports||{}))if(roleMap[role])bind(c,roleMap[role],routeId,id);
  for(const [role,ref] of Object.entries(c.metadata?.portRefs||{}))if(roleMap[role]&&ref)bind(c,roleMap[role],ref.routeId,ref.nodeId);
 }
 graph.topologyLinks ||= [];
 const add=(ids,metadata)=>{const anchorIds=[...new Set(ids)];if(anchorIds.length>1)graph.topologyLinks.push({anchorIds,metadata});};
 for(const [key,ids] of byNode){const [routeId,nodeId]=JSON.parse(key);add(ids,{kind:'engineering-node',routeId,nodeId});}
 for(const l of model.connections||[]){
  const a=byNode.get(nodeKey(l.a?.routeId,l.a?.nodeId)),b=byNode.get(nodeKey(l.b?.routeId,l.b?.nodeId));
  if(a?.size&&b?.size)add([...a,...b],{kind:'engineering-connection',connectionId:l.id,a:l.a,b:l.b});
  else{
   graph.diagnostics ||= [];
   graph.diagnostics.push({code:'ENGINEERING_CONNECTION_UNRESOLVED',connection:l});
  }
 }
 return graph;
}
