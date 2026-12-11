import {fromCeg} from '../../vendor/pipe-component-data/src/index.js';
// Keep the vendored conversion, but give it only each component's own anchors.
// Vendor rebuildUxmlTopology scans graph.anchors for each role; partitioning
// independent occurrence records reduces that work to local anchor counts.
// Preserve global insertion order, shared-anchor last-owner semantics and loss.
export function indexedNativeAdapter(ceg,options={}){
 const entries=Object.entries(ceg.components||{}),anchors=Object.entries(ceg.anchors||{});
 // The vendor identifies anchors by emitted id. Unusual alias-key graphs
 // retain its exact legacy behavior rather than guessing alias ownership.
 if(anchors.some(([id,a])=>(a.id||id)!==id))return fromCeg(ceg,options);
 const references=new Map(),local=new Map();
 for(const [id,c] of entries){
  local.set(id,[]);
  for(const aid of new Set(c.anchorIds||[])){
   if(!references.has(aid))references.set(aid,[]);
   references.get(aid).push(id);
  }
 }
 const orphan=[],published=new Map();
 for(const pair of anchors){const owners=references.get(pair[0]);if(!owners?.length)orphan.push(pair);else for(const owner of owners)local.get(owner).push(pair);}
 const result=fromCeg({components:{},anchors:Object.fromEntries(orphan),lossContract:ceg.lossContract},options);
 for(const a of result.anchors)published.set(a.id,a);
 for(const [id,c] of entries){
  const converted=fromCeg({components:{[id]:c},anchors:Object.fromEntries(local.get(id))},{...options,now:result.header.createdAt});
  result.components.push(...converted.components);
  for(const section of ['ports','segments','supports'])for(const row of converted[section])result[section].push(row);
  for(const a of converted.anchors)published.set(a.id,a);
 }
 result.anchors=anchors.map(([id])=>published.get(id));
 return result;
}
