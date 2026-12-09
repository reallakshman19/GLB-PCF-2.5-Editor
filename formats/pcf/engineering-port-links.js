// Stable component/role references survive anchor renumbering by the native
// parser. Native endpoint coordinates remain authoritative, even at a gap.
export function portablePortLinks(graph){
 const owners=new Map(),byOwner=new Map();
 for(const c of Object.values(graph.components||{})){
  const count=new Map();for(const id of c.anchorIds||[]){const role=graph.anchors[id]?.role;if(!role)continue;const ordinal=count.get(role)||0;count.set(role,ordinal+1);owners.set(id,{componentId:c.id,role,ordinal});}
 }
 for(const link of graph.topologyLinks||[]){
  const refs=[...new Set(link.anchorIds||[])].map(id=>owners.get(id));
  if(refs.length<2||refs.some(r=>!r))continue;
  const owner=refs[0].componentId;if(!byOwner.has(owner))byOwner.set(owner,[]);
  byOwner.get(owner).push({refs,metadata:link.metadata||{}});
 }
 return byOwner;
}
export function restorePortablePortLinks(graph,components){
 const seen=new Set(),index=new Map();
 for(const c of Object.values(graph.components||{})){
  const roles=new Map();for(const id of c.anchorIds||[]){const role=graph.anchors[id]?.role;if(!roles.has(role))roles.set(role,[]);roles.get(role).push(id);}
  index.set(c.id,roles);
 }
 for(const c of components){
  const links=c.metadata?.engineeringPortLinks;if(!Array.isArray(links))continue;
  for(const link of links){
   if(!Array.isArray(link?.refs)||link.refs.length<2)continue;
   const ids=link.refs.map(r=>r&&typeof r.componentId==='string'&&typeof r.role==='string'&&Number.isSafeInteger(r.ordinal)&&r.ordinal>=0?index.get(r.componentId)?.get(r.role)?.[r.ordinal]:undefined);
   if(ids.some(id=>!id)||new Set(ids).size!==ids.length){graph.diagnostics.push({code:'ENGINEERING_CONNECTION_UNRESOLVED',componentId:c.id,link});continue;}
   const key=JSON.stringify([...ids].sort());if(seen.has(key))continue;seen.add(key);graph.topologyLinks.push({anchorIds:ids,metadata:link.metadata||{}});
  }
 }
}
export const PCF_TYPE_ALIASES=Object.freeze({'CONCENTRIC-REDUCER':'REDUCER-CONCENTRIC','ECCENTRIC-REDUCER':'REDUCER-ECCENTRIC','EQUAL-TEE':'TEE','REDUCING-TEE':'TEE','CHECK-VALVE':'VALVE','CONTROL-VALVE':'VALVE','SAFETY-VALVE':'VALVE','DERIVED-SOLID':'INSTRUMENT'});
