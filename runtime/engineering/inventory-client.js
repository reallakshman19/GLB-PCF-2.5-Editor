import {encodeOccurrenceCsv} from '../../formats/engineering/export-mto-csv.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
import {routeAppendChange} from '../../core/engineering/route-append-change.js';
import {localRouteChange} from '../../core/engineering/route-dependencies.js';
import {routeRecordDelta} from '../../core/engineering/route-record-delta.js';
import {EngineeringInventory} from '../../core/engineering/inventory.js';
// Demand-driven derived worker: no scanning or polling on each model edit.
// Route contributions persist between report requests; only changed routes
// are transferred. A failed report never changes the editing authority.
export class EngineeringInventoryClient{
 constructor({scheduler=null,settings=null,workerFactory=()=>new Worker(new URL('./inventory-worker.js',import.meta.url),{type:'module'}),timeoutMs=30000,service='inventory',createLocal=()=>new EngineeringInventory()}={}){
  this.scheduler=scheduler;this.settings=settings;this.factory=workerFactory;this.service=service;this.createLocal=createLocal;this.connections=null;this.timeoutMs=timeoutMs;this.worker=null;this.routes=new Map();this.inline=null;this.revision=0;this.seq=0;this.closed=false;this.tail=Promise.resolve();this.pending=null;this.idleTimer=null;this.requests=0;
 }
 report(model,{includeOccurrences=false,occurrenceCsv=false,signal}={}){
  const snapshot={routes:model.routes||[],components:model.components||[],connections:model.connections||[]};
  clearTimeout(this.idleTimer);this.idleTimer=null;this.requests++;
  const run=()=>this.run(snapshot,{includeOccurrences,occurrenceCsv,signal});
  const p=this.tail.then(run,run).finally(()=>{this.requests--;if(!this.requests&&!this.closed)this.scheduleIdle();});this.tail=p.then(()=>undefined,()=>undefined);return p;
 }
 async run(snapshot,{includeOccurrences=false,occurrenceCsv=false,signal}={}){
  if(this.closed)throw Error('Inventory closed');if(signal?.aborted)throw new DOMException('Inventory export cancelled','AbortError');
  const chunkRows=this.settings?.get().inventoryCsvChunkRows??RUNTIME_SETTINGS.inventoryCsvChunkRows.initial,cacheMiB=this.settings?.get().inventoryOccurrenceCacheMiB??RUNTIME_SETTINGS.inventoryOccurrenceCacheMiB.initial;
  const next=new Map(snapshot.routes.map(r=>[r.id,r]));
  const changed=[...next.values()].filter(r=>this.routes.get(r.id)!==r),routes=[],deltas=[];
  for(const route of changed){const before=this.routes.get(route.id);if(this.service==='inventory'&&(localRouteChange(before,route)||routeAppendChange(before,route)))deltas.push(routeRecordDelta(before,route));else routes.push(route);}
  const removed=[...this.routes.keys()].filter(id=>!next.has(id)),order=[...next.keys()],oldOrder=[...this.routes.keys()],routeOrder=order.length!==oldOrder.length||order.some((id,i)=>id!==oldOrder[i])?order:undefined;
  try{
   const limit=this.settings?.get().inventoryBatchRecords??20000,batches=[];let group=[],records=0;
   // Initial transfers are sliced on whole route boundaries. A single long
   // route retains its atomic topology, while unrelated routes yield leases.
   if(this.service==='inventory'){
    for(const route of routes){const n=route.nodes.length+route.segments.length+(route.engineering?.length||0);
     if(group.length&&records+n>limit){batches.push(group);group=[];records=0;}group.push(route);records+=n;}
    if(group.length||!batches.length)batches.push(group);
   }else batches.push(routes);
   let result,revision=this.revision;
   for(let i=0;i<batches.length;i++){
    const first=i===0,last=i===batches.length-1,message={id:++this.seq,baseRevision:revision,revision:revision+1,includeOccurrences:last&&includeOccurrences,occurrenceCsv:last&&occurrenceCsv,chunkRows,cacheLimitBytes:cacheMiB*1048576,routeOrder:last?routeOrder:undefined,routes:batches[i],deltas:last?deltas:[],removed:first?removed:[],inline:last&&this.inline!==snapshot.components?snapshot.components:undefined,connections:last&&this.connections!==snapshot.connections?snapshot.connections:undefined};
    result=await this.dispatch(message,signal);revision=message.revision;
   }
   this.routes=next;this.inline=snapshot.components;this.connections=snapshot.connections;this.revision=revision;
   return {...result,source:'worker',revision:this.revision,transport:{fullRoutes:routes.length,deltaRoutes:deltas.length},transferBatches:batches.length};
  }catch(e){
   this.reset();
   if(this.closed||signal?.aborted||e.name==='AbortError')throw e;
   // Cooperative fallback only for explicit report request; never on pointer
   // interaction. Slice by routes so editing can continue.
   const inv=this.createLocal();
   for(let i=0;i<snapshot.routes.length;i++){if(this.closed)throw Error('Inventory closed');if(signal?.aborted)throw new DOMException('Inventory export cancelled','AbortError');inv.updateRoute(snapshot.routes[i]);if(i%16===15)await new Promise(r=>setTimeout(r,0));}
   inv.updateInline(snapshot.components);inv.updateConnections?.(snapshot.connections);const result=occurrenceCsv?await encodeOccurrenceCsv(inv.occurrences(),{chunkRows,signal,yieldControl:()=>new Promise(r=>setTimeout(r,0))}):await inv.result({includeOccurrences,yieldControl:()=>new Promise(r=>setTimeout(r,0))});return {...result,source:'local fallback',warning:e.message};
  }
 }
 dispatch(message,signal){
  return new Promise((resolve,reject)=>{
   if(signal?.aborted){reject(new DOMException('Inventory export cancelled','AbortError'));return;}
   const job={resolve,reject,signal};this.pending=job;
   job.abort=()=>{if(this.pending!==job)return;job.cancel?.();this.finish(new DOMException('Inventory export cancelled','AbortError'));this.reset();};signal?.addEventListener('abort',job.abort,{once:true});
   const start=release=>{
    job.release=release;
    if(this.pending!==job){release();return;}
    try{
     if(!this.worker){
      const w=this.factory();this.worker=w;
      w.onmessage=({data:m})=>{if(this.worker!==w||this.pending!==job&&this.pending?.messageId!==m.id)return;const p=this.pending;if(!p||p.messageId!==m.id)return;if(m.error||m.revision!==p.revision)this.finish(Error(m.error||'Inventory revision mismatch'));else this.finish(null,m.result);};
      w.onerror=e=>{if(this.worker===w)this.finish(Error(e.message||'Inventory worker failed'));};
      w.onmessageerror=()=>{if(this.worker===w)this.finish(Error('Inventory message failed'));};
     }
     job.messageId=message.id;job.revision=message.revision;
     job.timer=setTimeout(()=>this.finish(Error('Inventory worker timed out')),this.settings?.get().inventoryTimeoutMs??this.timeoutMs);
     this.worker.postMessage(message);
    }catch(e){this.finish(e);}
   };
   try{job.cancel=this.scheduler?this.scheduler.acquire({priority:5,background:true,service:this.service},start):(start(()=>{}),null);}catch(e){this.finish(e);}
  });
 }
 finish(error,result){const p=this.pending;if(!p)return;this.pending=null;clearTimeout(p.timer);p.signal?.removeEventListener('abort',p.abort);p.release?.();error?p.reject(error):p.resolve(result);}
 scheduleIdle(){clearTimeout(this.idleTimer);this.idleTimer=null;const ms=this.settings?.get().inventoryWorkerIdleMs??RUNTIME_SETTINGS.inventoryWorkerIdleMs.initial;if(ms===0){this.reset();return;}this.idleTimer=setTimeout(()=>{if(!this.requests&&!this.pending)this.reset();},ms);this.idleTimer?.unref?.();}
 reset(){clearTimeout(this.idleTimer);this.idleTimer=null;this.worker?.terminate();this.worker=null;this.routes.clear();this.inline=null;this.connections=null;this.revision=0;}
 dispose(){this.closed=true;clearTimeout(this.idleTimer);const p=this.pending;this.pending=null;if(p){clearTimeout(p.timer);p.signal?.removeEventListener('abort',p.abort);p.cancel?.();p.release?.();p.reject(Error('Inventory closed'));}this.reset();}
}
