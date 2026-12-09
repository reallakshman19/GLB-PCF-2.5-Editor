import {createAuthoredPortIndex,engineeringNodeKey as nodeKey} from '../../core/engineering/authored-port-index.js';
// Export connections from actual engineering incidence, not geometric coincidence.
export function appendAuthoredTopology(graph,model,entries){
 const index=createAuthoredPortIndex(model);
 const byNode=new Map();
 function bind(c,role,routeId,nodeId){
  if(typeof routeId!=='string'||typeof nodeId!=='string')return;
  const record=graph.components[c.id],anchorId=record?.anchorIds.find(id=>graph.anchors[id]?.role===role);
  if(!anchorId)return;
  const key=nodeKey(routeId,nodeId);let ids=byNode.get(key);if(!ids)byNode.set(key,ids=new Set());ids.add(anchorId);
 }
 for(const c of entries)for(const ref of index.refsFor(c))bind(c,ref.role,ref.routeId,ref.nodeId);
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
