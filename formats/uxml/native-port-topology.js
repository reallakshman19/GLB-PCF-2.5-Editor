// Use the existing UXML native port records, without running proximity inference.
const pairKey=ids=>JSON.stringify([...new Set(ids)].sort());
// Legacy reciprocal ports without a confidence label are explicit source records.
// A labelled inference is not engineering connectivity, even at identical XYZ.
export function advisoryPortConfidence(value){return typeof value==='string'&&value.trim()!==''&&!['EXACT_SOURCE','EXPLICIT_ENGINEERING'].includes(value.trim().toUpperCase());}
export function retainAdvisoryPortLink(graph,link,ownerId){
 const c=graph.components?.[ownerId];if(!c)return;
 const rows=c.derived?.uxmlAdvisoryPortLinks||[],key=pairKey(link.anchorIds||[]);
 if(rows.some(x=>pairKey(x.anchorIds||[])===key))return;
 c.derived={...c.derived,uxmlAdvisoryPortLinks:[...rows,link]};
 c.diagnostics=[...new Set([...(c.diagnostics||[]),'UXML_ADVISORY_PORT_LINK'])];
 graph.uxmlDocument?.issues?.push(c.id+': inferred or unrecognized port confidence retained without engineering constraint');
}
export function readNativePortLinks(adapter,graph){
 const ports=new Map((adapter.ports||[]).map(p=>[p.id,p])),seen=new Set((graph.topologyLinks||[]).map(l=>pairKey(l.anchorIds||[])));
 for(const p of ports.values()){
  const q=ports.get(p.connectsTo);if(!q||q.id===p.id||q.connectsTo!==p.id||p.componentId===q.componentId)continue;
  const ids=[p.anchorId,q.anchorId];if(ids.some(id=>!Object.hasOwn(graph.anchors,id))||ids[0]===ids[1])continue;
  const k=pairKey(ids);if(seen.has(k))continue;seen.add(k);
  if([p.connectionConfidence,q.connectionConfidence].some(advisoryPortConfidence)){retainAdvisoryPortLink(graph,{anchorIds:ids,portIds:[p.id,q.id],confidence:[p.connectionConfidence??null,q.connectionConfidence??null]},p.componentId);continue;}
  graph.topologyLinks.push({anchorIds:ids,metadata:{kind:'uxml-native-port',confidence:p.connectionConfidence??q.connectionConfidence??null}});
 }
 return graph;
}
export function writeNativePortLinks(adapter,graph){
 const byAnchor=new Map(),adj=new Map();
 for(const p of adapter.ports||[]){const rows=byAnchor.get(p.anchorId)||[];rows.push(p);byAnchor.set(p.anchorId,rows);}
 for(const l of graph.topologyLinks||[]){if(advisoryPortConfidence(l.metadata?.confidence))continue;const ids=[...new Set(l.anchorIds||[])];if(ids.length!==2)continue;
  const a=byAnchor.get(ids[0]),b=byAnchor.get(ids[1]);if(a?.length!==1||b?.length!==1||a[0].componentId===b[0].componentId)continue;
  for(const [x,y] of [[a[0],b[0]],[b[0],a[0]]]){if(!adj.has(x.id))adj.set(x.id,new Map());adj.get(x.id).set(y.id,y);}
 }
 for(const p of adapter.ports||[]){const peers=adj.get(p.id);if(peers?.size!==1)continue;const q=[...peers.values()][0];if(adj.get(q.id)?.size!==1)continue;p.connectsTo=q.id;p.connectionConfidence='EXPLICIT_ENGINEERING';}
 return adapter;
}
