import {localRouteChange} from '../../core/engineering/route-dependencies.js';
import {routeRecordDelta} from '../../core/engineering/route-record-delta.js';
import {EngineeringInventory} from '../../core/engineering/inventory.js';
// Demand-driven derived worker: no scanning or polling on each model edit.
// Route contributions persist between report requests; only changed routes
// are transferred. A failed report never changes the editing authority.
export class EngineeringInventoryClient{
 constructor({scheduler=null,settings=null,workerFactory=()=>new Worker(new URL('./inventory-worker.js',import.meta.url),{type:'module'}),timeoutMs=30000,service='inventory',createLocal=()=>new EngineeringInventory()}={}){
  this.scheduler=scheduler;this.settings=settings;this.factory=workerFactory;this.service=service;this.createLocal=createLocal;this.connections=null;this.timeoutMs=timeoutMs;this.worker=null;this.routes=new Map();this.inline=null;this.revision=0;this.seq=0;this.closed=false;this.tail=Promise.resolve();this.pending=null;
 }
 report(model){
  const snapshot={routes:model.routes||[],components:model.components||[],connections:model.connections||[]};
  const run=()=>this.run(snapshot);
  const p=this.tail.then(run,run);this.tail=p.catch(()=>{});return p;
 }
 async run(snapshot){
  if(this.closed)throw Error('Inventory closed');
  const next=new Map(snapshot.routes.map(r=>[r.id,r]));
  const changed=[...next.values()].filter(r=>this.routes.get(r.id)!==r),routes=[],deltas=[];
  for(const route of changed){const before=this.routes.get(route.id);if(this.service==='inventory'&&localRouteChange(before,route))deltas.push(routeRecordDelta(before,route));else routes.push(route);}
  const removed=[...this.routes.keys()].filter(id=>!next.has(id));
  const message={id:++this.seq,baseRevision:this.revision,revision:this.revision+1,routes,deltas,removed,inline:this.inline===snapshot.components?undefined:snapshot.components,connections:this.connections===snapshot.connections?undefined:snapshot.connections};
  try{
   const result=await this.dispatch(message);
   this.routes=next;this.inline=snapshot.components;this.connections=snapshot.connections;this.revision=message.revision;
   return {...result,source:'worker',revision:this.revision,transport:{fullRoutes:routes.length,deltaRoutes:deltas.length}};
  }catch(e){
   this.reset();
   if(this.closed)throw e;
   // Cooperative fallback only for explicit report request; never on pointer
   // interaction. Slice by routes so editing can continue.
   const inv=this.createLocal();
   for(let i=0;i<snapshot.routes.length;i++){if(this.closed)throw Error('Inventory closed');inv.updateRoute(snapshot.routes[i]);if(i%16===15)await new Promise(r=>setTimeout(r,0));}
   inv.updateInline(snapshot.components);inv.updateConnections?.(snapshot.connections);const result=await inv.result({yieldControl:()=>new Promise(r=>setTimeout(r,0))});return {...result,source:'local fallback',warning:e.message};
  }
 }
 dispatch(message){
  return new Promise((resolve,reject)=>{
   const job={resolve,reject};this.pending=job;
   const start=release=>{
    job.release=release;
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
 finish(error,result){const p=this.pending;if(!p)return;this.pending=null;clearTimeout(p.timer);p.release?.();error?p.reject(error):p.resolve(result);}
 reset(){this.worker?.terminate();this.worker=null;this.routes.clear();this.inline=null;this.connections=null;this.revision=0;}
 dispose(){this.closed=true;const p=this.pending;this.pending=null;if(p){clearTimeout(p.timer);p.cancel?.();p.release?.();p.reject(Error('Inventory closed'));}this.reset();}
}
