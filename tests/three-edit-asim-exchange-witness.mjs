// Read actual downloaded native XML without invoking the export implementation.
export function rawAsimExchangeWitness(xml,model,reimport=null){
 const doc=new DOMParser().parseFromString(xml,'application/xml');if(doc.querySelector('parsererror'))throw Error('Invalid downloaded UXML');
 const rows=section=>[...doc.querySelectorAll(section+' > Item')].map(n=>JSON.parse(n.getAttribute('data')));
 const items=rows('Components'),anchors=rows('Anchors'),ids=new Set(items.map(x=>x.id)),byOwner=new Map();
 if(ids.size!==items.length)throw Error('Duplicate native component identity');
 for(const a of anchors){if(!byOwner.has(a.componentId))byOwner.set(a.componentId,[]);byOwner.get(a.componentId).push(a);}
 const projection=new Map(model.uxmlSource.projectionIds),missing=[],coordinateMismatches=[];let compared=0;
 const unit=JSON.parse(doc.querySelector('Units').getAttribute('data')).coordinates;
 // ASIM exchange is in mm; use explicit declared unit rather than assumption.
 const factor=({MM:1,CM:10,M:1000,IN:25.4,FT:304.8})[String(unit).toUpperCase()];
 if(!factor)throw Error('Unrecognized exchange coordinate unit '+unit);
 for(const r of model.routes){const nodes=new Map(r.nodes.map(n=>[n.id,n]));for(const s of r.segments){const id=projection.get('route:'+r.id+':seg:'+s.id);if(!id)continue;if(!ids.has(id)){missing.push(id);continue;}const values=(byOwner.get(id)||[]).map(a=>a.point).filter(p=>p&&[p.x,p.y,p.z].every(Number.isFinite));
  for(const node of [nodes.get(s.from),nodes.get(s.to)]){if(!node)continue;compared++;if(!values.some(p=>Math.hypot(p.x*factor-node.x,p.y*factor-node.y,p.z*factor-node.z)<=1e-5))coordinateMismatches.push({id,node:node.id,expected:[node.x,node.y,node.z]});}
 }}
 const mapped=[...projection.values()],missingProjected=mapped.filter(id=>!ids.has(id)),sourceSupportIds=Object.entries(model.uxmlSource.graph.components||{}).filter(([,c])=>c.type==='SUPPORT').map(([id])=>id),missingSourceSupports=sourceSupportIds.filter(id=>!ids.has(id));
 const reimportMissing=[],reimportMismatches=[];if(reimport){for(const id of mapped)if(!reimport.components?.[id])reimportMissing.push(id);for(const a of anchors){if(!a.point||![a.point.x,a.point.y,a.point.z].every(Number.isFinite))continue;const b=reimport.anchors?.[a.id]?.point;if(!b||Math.hypot(a.point.x*factor-b.x,a.point.y*factor-b.y,a.point.z*factor-b.z)>1e-5)reimportMismatches.push(a.id);}}
 return {items:items.length,anchors:anchors.length,compared,missing,missingProjected,coordinateMismatches,reimportMissing,reimportMismatches,sourceSupportCount:sourceSupportIds.length,missingSourceSupports,inventory:model.uxmlSource.graph.document.sjsonInventory.rows.length};
}
