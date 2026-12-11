// The source occurrence ID can remain with one split descendant, but the
// source outer anchor identities belong to the surviving physical route nodes.
const endpointRole=r=>({RUN_IN:'EP1',RUN_OUT:'EP2'}[r]||r);
const projectionId=(r,s)=>'route:'+r.id+':seg:'+s.id;
export function splitSourceAnchorBindings(model,live,original,projection){
 const bindings=new Map(),reserved=new Set(),splitSources=new Set();
 for(const r of model.routes||[]){
  const sourceProjection=projectionId(r,{id:'source'}),id=projection.get(sourceProjection);
  if(!id||Object.hasOwn(live.components,sourceProjection))continue;
  const descendants=r.segments.filter(s=>s.uxmlSourceId===id&&Object.hasOwn(live.components,projectionId(r,s)));
  if(!descendants.length)continue;
  const source=original.components[id];if(!source)continue;
  splitSources.add(id);
  for(const [node,sourceRole] of [['in','EP1'],['out','EP2']]){
   const matches=(source.anchorIds||[]).filter(a=>endpointRole(original.anchors[a]?.role)===sourceRole);
   if(matches.length!==1)continue;
   const aid=matches[0];reserved.add(aid);
   const ends=descendants.flatMap(s=>[...(s.from===node?[{s,role:'EP1'}]:[]),...(s.to===node?[{s,role:'EP2'}]:[])]);
   if(ends.length!==1)continue;
   const {s,role}=ends[0];bindings.set(JSON.stringify([projectionId(r,s),role]),aid);
  }
 }
 return {bindings,reserved,splitSources};
}
