import {EngineeringInventory} from '../../core/engineering/inventory.js';
const inventory=new EngineeringInventory();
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
   revision=m.revision;self.postMessage({id:m.id,revision,result:inventory.result({includeOccurrences:m.includeOccurrences===true})});
  }catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
 };
 tail=tail.then(run,run);
};
