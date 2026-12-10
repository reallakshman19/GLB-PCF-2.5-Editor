// Stable component/role references survive anchor renumbering by the native
// parser. Native endpoint coordinates remain authoritative, even at a gap.
export function portablePortLinks(graph,warnings=[]){
 const owners=new Map(),byOwner=new Map(),linked=new Set();
 for(const link of graph.topologyLinks||[])for(const id of link.anchorIds||[])linked.add(id);
 if(!linked.size)return byOwner;
 for(const c of Object.values(graph.components||{})){
  const count=new Map();for(const id of c.anchorIds||[]){const role=graph.anchors[id]?.role;if(!role)continue;const ordinal=count.get(role)||0;count.set(role,ordinal+1);if(linked.has(id))owners.set(id,{componentId:c.id,role,ordinal});}
 }
 for(const link of graph.topologyLinks||[]){
  const refs=[...new Set(link.anchorIds||[])].map(id=>owners.get(id));
  if(refs.length<2||refs.some(r=>!r)){warnings.push('Unresolved portable topology link: '+JSON.stringify(link.metadata||{}));continue;}
  const owner=refs[0].componentId;if(!byOwner.has(owner))byOwner.set(owner,[]);
  byOwner.get(owner).push({refs,metadata:link.metadata||{}});
 }
 return byOwner;
}
// The same anchors can have distinct authored connection identities.
function canonicalMetadata(v){if(Array.isArray(v))return v.map(canonicalMetadata);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonicalMetadata(v[k])]));return v;}
export function restorePortablePortLinks(graph,components){
 const linked=components.filter(c=>Array.isArray(c.metadata?.engineeringPortLinks)&&c.metadata.engineeringPortLinks.length);
 if(!linked.length)return;
 const referenced=new Set();for(const c of linked)for(const l of c.metadata.engineeringPortLinks)if(Array.isArray(l?.refs))for(const r of l.refs)if(typeof r?.componentId==='string')referenced.add(r.componentId);
 const seen=new Set(),index=new Map();
 for(const c of Object.values(graph.components||{})){
  if(!referenced.has(c.id))continue;
  const roles=new Map();for(const id of c.anchorIds||[]){const role=graph.anchors[id]?.role;if(!roles.has(role))roles.set(role,[]);roles.get(role).push(id);}
  index.set(c.id,roles);
 }
 for(const c of linked){
  const links=c.metadata?.engineeringPortLinks;if(!Array.isArray(links))continue;
  for(const link of links){
   if(!Array.isArray(link?.refs)||link.refs.length<2)continue;
   const ids=link.refs.map(r=>r&&typeof r.componentId==='string'&&typeof r.role==='string'&&Number.isSafeInteger(r.ordinal)&&r.ordinal>=0?index.get(r.componentId)?.get(r.role)?.[r.ordinal]:undefined);
   if(ids.some(id=>!id)||new Set(ids).size!==ids.length){graph.diagnostics.push({code:'ENGINEERING_CONNECTION_UNRESOLVED',componentId:c.id,link});continue;}
   const key=JSON.stringify([[...ids].sort(),canonicalMetadata(link.metadata||{})]);if(seen.has(key))continue;seen.add(key);graph.topologyLinks.push({anchorIds:ids,metadata:link.metadata||{}});
  }
 }
}
export const PCF_TYPE_ALIASES=Object.freeze({'CONCENTRIC-REDUCER':'REDUCER-CONCENTRIC','ECCENTRIC-REDUCER':'REDUCER-ECCENTRIC','EQUAL-TEE':'TEE','REDUCING-TEE':'TEE','CHECK-VALVE':'VALVE','CONTROL-VALVE':'VALVE','SAFETY-VALVE':'VALVE','DERIVED-SOLID':'INSTRUMENT','NOZZLE':'INSTRUMENT','EQUIPMENT-SHELL':'INSTRUMENT'});
