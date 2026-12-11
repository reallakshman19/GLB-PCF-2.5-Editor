import {OccurrenceCsvCache} from './inventory-csv-cache.js';
import {EngineeringInventory} from '../../core/engineering/inventory.js';
const inventory=new EngineeringInventory(),csvCache=new OccurrenceCsvCache();
let revision=0,tail=Promise.resolve();
self.onmessage=({data:m})=>{
 const run=async()=>{
  try{
   if(m.baseRevision!==revision)throw Error('Inventory revision mismatch');
   for(const id of m.removed)inventory.removeRoute(id);
   let count=0;
   for(const route of m.routes){inventory.updateRoute(route);if(++count%32===0)await new Promise(r=>setTimeout(r,0));}
   for(const delta of m.deltas||[])inventory.updateRouteDelta(delta);
   if(m.inline!==undefined)inventory.updateInline(m.inline);
   if(m.routeOrder)inventory.setRouteOrder(m.routeOrder);
   revision=m.revision;const sources=[...inventory.occurrenceSources()],limit=m.cacheLimitBytes??0;csvCache.configure(sources,limit);
   const result=m.occurrenceCsv?await csvCache.encode(sources,{chunkRows:m.chunkRows,limit,yieldControl:()=>new Promise(r=>setTimeout(r,0))}):inventory.result({includeOccurrences:m.includeOccurrences===true});
   self.postMessage({id:m.id,revision,result},result.csvChunks||[]);
  }catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
 };
 tail=tail.then(run,run);
};
