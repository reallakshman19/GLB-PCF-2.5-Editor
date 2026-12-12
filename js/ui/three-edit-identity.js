// Read-only identity index of the authoritative publication. Original source
// ownership follows editable UXML export, never copied source labels.
export function createThreeEditIdentityIndex(model,components){
 const provenance=model?.uxmlSource,projection=new Map(provenance?.projectionIds||[]),inventory=provenance?.graph?.document?.sjsonInventory,byId=new Map(components.map(c=>[c.id,c])),sourceByLive=new Map(),bySource=new Map(),aliases=new Map(),searchText=new Map();
 for(const r of model?.routes||[]){
  const original=projection.get('route:'+r.id+':seg:source');
  if(original&&!r.segments.some(s=>s.id==='source')){
   const child=r.segments.find(s=>s.uxmlSourceId===original);
   if(child)projection.set('route:'+r.id+':seg:'+child.id,original);
  }
 }
 const alias=(key,id)=>{if(typeof key!=='string'||!key)return;let set=aliases.get(key);if(!set)aliases.set(key,set=new Set());set.add(id);};
 for(const c of components){
  const a=c.attributes||{},source=projection.get(c.id);
  if(source){sourceByLive.set(c.id,source);let ids=bySource.get(source);if(!ids)bySource.set(source,ids=[]);ids.push(c.id);}
  for(const key of [source,c.sourceEntityId,a['SOURCE-ID']])alias(key,c.id);
  searchText.set(c.id,[c.id,source,c.sourceEntityId,a['SOURCE-ID'],a.NAME,a['PIPELINE-REFERENCE'],a.ROUTE_ID,a.SEGMENT_ID,c.layer,c.type,c.label].filter(v=>v!=null).map(String).join(' ').toLowerCase());
 }
 const retired=new Set((provenance?.graph?.document?.topofixRemovals||[]).map(x=>x.sourceId)),deleted=new Set((provenance?.graph?.document?.sourceEditReceipts||[]).filter(x=>x.removesSourceOwner).map(x=>x.sourceId));
 const sourceRows=(inventory?.rows||[]).map(row=>{
  const liveIds=bySource.get(row.id)||[];
  const state=row.type==='BRANCH'?'BRANCH_METADATA':liveIds.length===1?'LIVE':liveIds.length>1?'AMBIGUOUS':retired.has(row.id)?'RECONCILED':deleted.has(row.id)?'DELETED_BY_USER':'NO_LIVE_PROJECTION';
  return {id:row.id,type:row.type,branch:row.branch,state,liveIds:[...liveIds]};
 });
 const counts={};for(const row of sourceRows)counts[row.state]=(counts[row.state]||0)+1;
 function resolve(id){if(byId.has(id))return id;const original=bySource.get(id);if(original)return original.length===1?original[0]:null;const ids=aliases.get(id);return ids?.size===1?ids.values().next().value:null;}
 return {resolve,sourceOf:id=>sourceByLive.get(id)||null,match(id,q){const key=String(q??'').trim().toLowerCase();return !key||searchText.get(id)?.includes(key)||false;},audit:()=>({total:sourceRows.length,counts:{...counts},rows:sourceRows.map(r=>({...r,liveIds:[...r.liveIds]}))})};
}
