import {authorityRecordCount,authorityHydrationPackets} from './authority-hydration.js';
// Exactly one live writer per epoch. The UI only publishes acknowledged
// receipts. A synchronous compatibility mutation explicitly relinquishes
// worker ownership; unacknowledged worker changes have no durable side effect.
const ownerId=()=>globalThis.crypto?.randomUUID?.()||'authority-'+Date.now()+'-'+Math.random();
function transportError(message){const e=Error(message);e.authorityTransport=true;return e;}
function seedFor(state){
 const {reference,...model}=state.model;
 return {...state,model,diagnostics:{metrics:{},deferMetrics:true,traces:[]}};
}
export class LiveEngineeringAuthorityClient{
 constructor({workerFactory=()=>new Worker(new URL('./live-authority-worker.js',import.meta.url),{type:'module'}),scheduler=null,timeoutMs=15000,maxHistory=200,onWarning=()=>{},hydrationChunkSize=2048,streamThreshold=4096}={}){
  this.hydrationChunkSize=hydrationChunkSize;this.streamThreshold=streamThreshold;this.factory=workerFactory;this.scheduler=scheduler;this.timeoutMs=timeoutMs;this.maxHistory=maxHistory;this.warn=onWarning;this.worker=null;this.owner=null;this.replica=null;this.revision=0;this.seq=0;this.pending=null;this.closed=false;
 }
 isOwner(state){return this.worker&&this.replica===state.model;}
 acknowledge(state){this.replica=state.model;}
 request(state,operation=null,{background=false}={}){
  if(this.closed)return Promise.reject(transportError('Engineering authority closed'));
  if(this.pending)return Promise.reject(transportError('Authority request already active'));
  if(this.worker&&this.replica!==state.model)this.relinquish('Engineering source changed');
  return new Promise((resolve,reject)=>{
   const id=++this.seq,job=this.pending={id,resolve,reject,release:null,cancel:null,timer:null};
   const dispatch=release=>{
    job.release=release;job.operation=operation;
    try{
     let seed;
     if(!this.worker){
      const w=this.worker=this.factory();this.owner=ownerId();this.revision=0;seed=seedFor(state);this.replica=state.model;
      if(authorityRecordCount(state)>this.streamThreshold){job.packets=authorityHydrationPackets(state,this.hydrationChunkSize);seed=undefined;}
      w.onmessage=({data:m})=>{
       if(this.worker!==w||this.pending?.id!==m.id||m.owner!==this.owner)return;
       if(m.hydrationAck){clearTimeout(job.timer);job.nextPacket=setTimeout(()=>this.sendHydration(job),0);return;}
       if(m.error){const e=Error(m.error);this.relinquish(e);return;}
       if(m.revision!==this.revision+(operationFor(this.pending)?1:0)){this.relinquish(transportError('Authority receipt revision mismatch'));return;}
       this.revision=m.revision;this.finish(null,m.result||{ready:true});
      };
      w.onerror=e=>{if(this.worker===w)this.relinquish(transportError(e.message||'Authority worker failed'));};
      w.onmessageerror=()=>{if(this.worker===w)this.relinquish(transportError('Authority message failed'));};
     }
     if(job.packets)this.sendHydration(job);else this.sendOperation(job,seed);
    }catch(e){this.relinquish(transportError(e.message));}
   };
   try{if(this.scheduler){if(!background)this.scheduler.markInteractive();job.cancel=this.scheduler.acquire({priority:background?5:0,background,service:'live-engineering-authority'},dispatch);}else dispatch(()=>{});}
   catch(e){this.relinquish(transportError(e.message));}
  });
 }
 sendOperation(job,seed){
  job.timer=setTimeout(()=>this.relinquish(transportError('Authority request timed out')),this.timeoutMs);
  this.worker.postMessage({id:job.id,owner:this.owner,expected:this.revision,seed,maxHistory:this.maxHistory,operation:job.operation});
 }
 sendHydration(job){
  if(this.pending!==job)return;
  try{const next=job.packets.next();if(next.done){job.packets=null;this.sendOperation(job);return;}
   job.timer=setTimeout(()=>this.relinquish(transportError('Authority hydration timed out')),this.timeoutMs);
   this.worker.postMessage({id:job.id,owner:this.owner,expected:0,hydrate:next.value,maxHistory:this.maxHistory});
  }catch(e){this.relinquish(transportError(e.message));}
 }
 finish(error,result){
  const p=this.pending;if(!p)return;this.pending=null;clearTimeout(p.timer);clearTimeout(p.nextPacket);p.cancel?.();p.release?.();error?p.reject(error):p.resolve(result);
 }
 relinquish(reason='Pipe changed during preparation; repeat the requested edit'){
  const e=reason instanceof Error?reason:Error(reason);this.worker?.terminate();this.worker=null;this.replica=null;this.owner=null;this.revision=0;this.finish(e);
 }
 async warm(state){
  if(this.closed||this.pending||this.isOwner(state))return false;
  const pending=this.request(state,null,{background:true});this.warming=pending.then(()=>true,()=>false);
  try{return await this.warming;}finally{this.warming=null;}
 }
 dispose(){this.closed=true;this.relinquish(transportError('Engineering authority disposed'));}
}
const operationFor=p=>p?.operation;
