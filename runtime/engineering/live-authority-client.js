import {sourceOnlyModelField,engineeringAuthorityModel} from './source-only-model-fields.js';
import {publishedModelDelta} from '../../editor/published-model-delta.js';
import {historyChangeSet} from '../../core/engineering/history-storage.js';
import {authorityRecordCount,authorityHydrationBatches,packAuthorityHydrationBatch} from './authority-hydration.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
import {estimateTransportBytes,AuthorityTransportWindow} from './authority-transport-budget.js';
import {syncTransportBatches} from './authority-fragments.js';
// Exactly one live writer per epoch. The UI only publishes acknowledged
// receipts. A synchronous compatibility mutation explicitly relinquishes
// worker ownership; unacknowledged worker changes have no durable side effect.
const ownerId=()=>globalThis.crypto?.randomUUID?.()||'authority-'+Date.now()+'-'+Math.random();
function transportError(message){const e=Error(message);e.authorityTransport=true;return e;}
// Reference source bytes/descriptors remain in the UI/I/O ownership domain.
// Compare only the immutable engineering fields; never scan their records.
export function sameAuthorityModel(a,b){
 if(a===b)return true;if(!a||!b)return false;
 for(const k of Object.keys(a))if(!sourceOnlyModelField(k)&&(!Object.hasOwn(b,k)||a[k]!==b[k]))return false;
 for(const k of Object.keys(b))if(!sourceOnlyModelField(k)&&!Object.hasOwn(a,k))return false;
 return true;
}
function seedFor(state){
 const model=engineeringAuthorityModel(state.model);
 return {...state,model,diagnostics:{metrics:{},deferMetrics:true,traces:[]}};
}
export class LiveEngineeringAuthorityClient{
 constructor({workerFactory=()=>new Worker(new URL('./live-authority-worker.js',import.meta.url),{type:'module'}),scheduler=null,timeoutMs=15000,maxHistory=200,onWarning=()=>{},hydrationChunkSize=2048,streamThreshold=4096,hydrationPacing='ack',hydrationWindow=1,settings=null}={}){
  this.settings=settings;this.hydrationChunkSize=hydrationChunkSize;this.streamThreshold=streamThreshold;this.hydrationPacing=hydrationPacing;this.hydrationWindow=hydrationWindow;this.factory=workerFactory;this.scheduler=scheduler;this.timeoutMs=timeoutMs;this.maxHistory=maxHistory;this.warn=onWarning;this.worker=null;this.owner=null;this.replica=null;this.snapshot=null;this.revision=0;this.seq=0;this.pending=null;this.closed=false;this.retryAt=0;this.lastTransportError=null;this.lastWarmTiming=null;
 }
 retryAvailable(){return performance.now()>=this.retryAt;}
 isOwner(state){return this.worker&&sameAuthorityModel(this.replica,state.model);}
 acknowledge(state){this.replica=state.model;this.snapshot=state;}
 // An idle worker can retain its last acknowledged snapshot during an
 // explicit synchronous compatibility edit. No worker mutation is allowed
 // until the changed records and history manifest are synchronized.
 beforeCompatibilityMutation(){if(this.pending)this.relinquish();}
 syncEnvelope(state){
  if(!this.snapshot||this.snapshot===state)return null;
  if(sameAuthorityModel(this.snapshot.model,state.model)&&this.snapshot.history===state.history&&this.snapshot.selection===state.selection)return null;
  const strip=s=>({...s,model:engineeringAuthorityModel(s.model)});
  const delta=publishedModelDelta(strip(this.snapshot),strip(state)),history=this.snapshot.history===state.history?null:historyChangeSet(this.snapshot.history,state.history,{compact:true});
  if(!history&&this.snapshot.selection===state.selection&&!Object.keys(delta.collections).length&&!Object.keys(delta.fields).length&&!delta.unset.length)return null;
  return {delta,history};
 }
 request(state,operation=null,{background=false}={}){
  if(this.closed)return Promise.reject(transportError('Engineering authority closed'));
  if(this.pending)return Promise.reject(transportError('Authority request already active'));
  const queuedAt=performance.now();
  return new Promise((resolve,reject)=>{
   const id=++this.seq,job=this.pending={id,resolve,reject,release:null,cancel:null,timer:null,state,operation,background};
   const dispatch=release=>{
    const policy=this.settings?.get();job.timeoutMs=policy?.authorityTimeoutMs??this.timeoutMs;job.chunkSize=policy?.hydrationChunkSize??this.hydrationChunkSize;job.streamThreshold=policy?.hydrationThreshold??this.streamThreshold;job.window=this.hydrationPacing==='timer'?1:policy?.hydrationWindow??this.hydrationWindow;job.hydrationSliceMs=policy?.hydrationPublicationBudgetMs??RUNTIME_SETTINGS.hydrationPublicationBudgetMs.initial;job.messageBytes=(policy?.hydrationMessageKiB??RUNTIME_SETTINGS.hydrationMessageKiB.initial)*1024;job.inFlightBytes=(policy?.hydrationInFlightMiB??RUNTIME_SETTINGS.hydrationInFlightMiB.initial)*1024*1024;
    job.release=release;job.operation=operation;job.state=state;job.queueMs=performance.now()-queuedAt;job.dispatchedAt=performance.now();
    try{
     let seed;
     if(!this.worker){
      const w=this.worker=this.factory();this.owner=ownerId();this.revision=0;seed=seedFor(state);this.replica=state.model;this.snapshot=state;
      if(authorityRecordCount(state)>job.streamThreshold||estimateTransportBytes(seed,job.messageBytes+1)>job.messageBytes){this.beginTransport(job,authorityHydrationBatches(state,job.chunkSize,job.messageBytes),'hydrate');seed=undefined;}
      w.onmessage=({data:m})=>{
       if(this.worker!==w||this.pending?.id!==m.id||m.owner!==this.owner)return;
       if(m.hydrationAck){const p=this.pending;if(!p.packets||p.hydrationInFlight<1||m.hydrationSequence!==p.hydrationAckCount+1){this.relinquish(transportError('Authority hydration acknowledgement order mismatch'));return;}clearTimeout(p.timer);p.hydrationAckCount++;p.hydrationInFlight--;p.byteWindow.ack(m.hydrationSequence);p.hydrationWorkerMs+=m.hydrationWorkerMs??0;
        // A worker acknowledgment already yields to the browser task queue.
        // Avoid another timer-clamped task for every bounded batch.
        if(this.hydrationPacing==='timer')p.nextPacket=setTimeout(()=>this.sendHydration(p),0);else this.sendHydration(p);return;}
       if(m.error){const e=Error(m.error);this.relinquish(e);return;}
       if(m.revision!==this.revision+(operationFor(this.pending)?1:0)){this.relinquish(transportError('Authority receipt revision mismatch'));return;}
       const p=this.pending;this.retryAt=0;this.lastTransportError=null;this.revision=m.revision;if(!p.operation)this.acknowledge(p.state);this.finish(null,{...(m.result||{ready:true}),timing:{queueMs:p.queueMs,transportMs:performance.now()-p.dispatchedAt,workerMs:m.workerMs??null,hydrationMs:p.hydrationMs??0,hydrationBatchCount:p.transportStage==='sync'?0:p.hydrationBatchCount??0,hydrationPeak:p.transportStage==='sync'?0:p.hydrationPeak??0,syncBatchCount:p.transportStage==='sync'?p.hydrationBatchCount:0,syncTransferMs:p.syncTransferMs??0,transportPeakEstimatedBytes:p.byteWindow?.peak??0,transportOversizeMessages:p.byteWindow?.oversized??0,hydrationWorkerMs:p.hydrationWorkerMs??0,hydrationPostMs:p.hydrationPostMs??0,hydrationPackMs:p.hydrationPackMs??0,hydrationPackedNodes:p.hydrationPackedNodes??0,hydrationPackedSegments:p.hydrationPackedSegments??0,hydrationTransferredBytes:p.hydrationTransferredBytes??0,hydrationSendPassMaxMs:p.hydrationSendPassMaxMs??0,syncMs:m.syncMs??0,syncBuildMs:p.syncBuildMs??0,operationPostMs:p.operationPostMs??0,workerReceiveDelayMs:Number.isFinite(m.receivedAt)?m.receivedAt-p.operationSentAt:null,workerReplyDelayMs:Number.isFinite(m.replyAt)?performance.timeOrigin+performance.now()-m.replyAt:null,workerInitMs:m.initMs??null}});
      };
      w.onerror=e=>{if(this.worker===w)this.relinquish(transportError(e.message||'Authority worker failed'));};
      w.onmessageerror=()=>{if(this.worker===w)this.relinquish(transportError('Authority message failed'));};
     }
     if(job.packets)this.sendHydration(job);else this.sendOperation(job,seed);
    }catch(e){this.relinquish(transportError(e.message));}
   };
   try{if(this.scheduler){if(!background)this.scheduler.markInteractive();job.cancel=this.scheduler.acquire({priority:background?5:0,background,idlePreferred:background,service:'live-engineering-authority'},dispatch);}else dispatch(()=>{});}
   catch(e){this.relinquish(transportError(e.message));}
  });
 }
 beginTransport(job,packets,stage){
  job.packets=packets;job.transportStage=stage;job.transportStart=performance.now();job.byteWindow=new AuthorityTransportWindow(job.inFlightBytes);job.nextPacked=null;job.hydrationBatchCount=0;job.hydrationWorkerMs=0;job.hydrationPostMs=0;job.hydrationAckCount=0;job.hydrationInFlight=0;job.hydrationDone=false;job.hydrationPeak=0;job.hydrationPackMs=0;job.hydrationPackedNodes=0;job.hydrationPackedSegments=0;job.hydrationTransferredBytes=0;job.hydrationSendPassMaxMs=0;
 }
 sendOperation(job,seed){
  const syncStart=performance.now(),sync=!seed&&!job.syncStaged?this.syncEnvelope(job.state):null;if(!job.syncStaged)job.syncBuildMs=performance.now()-syncStart;
  if(sync&&estimateTransportBytes(sync,job.messageBytes+1)>job.messageBytes){this.beginTransport(job,syncTransportBatches(sync,job.chunkSize,job.messageBytes),'sync');this.sendHydration(job);return;}
  job.timer=setTimeout(()=>this.relinquish(transportError('Authority request timed out')),job.timeoutMs);
  job.operationSentAt=performance.timeOrigin+performance.now();
  const posted=performance.now();this.worker.postMessage({id:job.id,owner:this.owner,expected:this.revision,seed,sync,syncStaged:job.syncStaged===true,maxHistory:this.maxHistory,operation:job.operation,sentAt:job.operationSentAt});job.operationPostMs=performance.now()-posted;
 }
 sendHydration(job){
  if(this.pending!==job)return;
  try{
   clearTimeout(job.timer);
   // A bounded FIFO window avoids one round trip through the busy rendering
   // thread per record batch. The worker processes messages in sender order.
   const turnStart=performance.now();
   while(!job.hydrationDone&&job.hydrationInFlight<job.window){
    if(!job.nextPacked){
     const next=job.packets.next();if(next.done){job.hydrationDone=true;break;}
     const packStart=performance.now(),packed=packAuthorityHydrationBatch(next.value);job.nextPacked={packed,estimate:estimateTransportBytes(packed.packets)};job.hydrationPackMs+=performance.now()-packStart;
    }
    const {packed,estimate}=job.nextPacked;if(!job.byteWindow.canSend(estimate))break;job.nextPacked=null;
    const sequence=++job.hydrationBatchCount;job.hydrationInFlight++;job.byteWindow.sent(sequence,estimate);job.hydrationPeak=Math.max(job.hydrationPeak,job.hydrationInFlight);
    job.hydrationPackedNodes+=packed.packedNodes;job.hydrationPackedSegments+=packed.packedSegments;job.hydrationTransferredBytes+=packed.bytes;
    const postedAt=performance.now(),field=job.transportStage==='sync'?'syncBatch':'hydrateBatch';this.worker.postMessage({id:job.id,owner:this.owner,expected:this.revision,[field]:packed.packets,hydrationSequence:sequence,maxHistory:this.maxHistory},packed.transfer);job.hydrationPostMs+=performance.now()-postedAt;
    // A single transport message is indivisible. Bound further work in
    // this callback; an in-flight acknowledgment resumes the same stream.
    if(performance.now()-turnStart>=job.hydrationSliceMs)break;
   }
   job.hydrationSendPassMaxMs=Math.max(job.hydrationSendPassMaxMs,performance.now()-turnStart);
   if(job.hydrationDone&&!job.hydrationInFlight){job.packets=null;if(job.transportStage==='sync'){job.syncStaged=true;job.syncTransferMs=performance.now()-job.transportStart;}else job.hydrationMs=performance.now()-job.dispatchedAt;this.sendOperation(job);return;}
   job.timer=setTimeout(()=>this.relinquish(transportError('Authority hydration timed out')),job.timeoutMs);
  }catch(e){this.relinquish(transportError(e.message));}
 }
 finish(error,result){
  const p=this.pending;if(!p)return;this.pending=null;clearTimeout(p.timer);clearTimeout(p.nextPacket);p.cancel?.();p.release?.();error?p.reject(error):p.resolve(result);
 }
 relinquish(reason='Pipe changed during preparation; repeat the requested edit'){
  const e=reason instanceof Error?reason:Error(reason);if(e.authorityTransport&&!this.closed){this.lastTransportError=e.message;this.retryAt=performance.now()+(this.settings?.get().authorityRetryDelayMs??15000);try{this.warn(e.message);}catch{}}this.worker?.terminate();this.worker=null;this.replica=null;this.snapshot=null;this.owner=null;this.revision=0;this.finish(e);
 }
 // An identical queued or active seed is a dependency of the arriving edit,
 // not obsolete background work. Promote its existing scheduler lease.
 warmMatches(state){return !!this.pending&&!this.pending.operation&&sameAuthorityModel(this.pending.state.model,state.model)&&!!this.warming;}
 async warm(state,{foreground=false}={}){
  if(this.closed)return false;
  if(this.pending){
   if(!this.warmMatches(state))return false;
   if(foreground){this.pending.background=false;this.scheduler?.markInteractive();this.pending.cancel?.promote?.();}
   return this.warming;
  }
  // Warm means ready, not "a new transport was performed". Retain the
  // acknowledged timing object on an already-ready request.
  if(this.isOwner(state))return true;
  if(!this.retryAvailable())return false;
  const pending=this.request(state,null,{background:!foreground});
  const warm=pending.then(receipt=>{if(this.warming===warm)this.lastWarmTiming={complete:true,...receipt.timing};return true;},error=>{if(this.warming===warm)this.lastWarmTiming={complete:false,error:error.message};return false;});
  this.warming=warm;
  try{return await warm;}finally{if(this.warming===warm)this.warming=null;}
 }
 resetProject(){
  // Discard timing and promise ownership before rejecting the previous
  // generation so its asynchronous completion cannot replace new telemetry.
  this.warming=null;this.lastWarmTiming=null;this.retryAt=0;this.lastTransportError=null;
  this.relinquish();
 }
 dispose(){this.closed=true;this.relinquish(transportError('Engineering authority disposed'));}
}
const operationFor=p=>p?.operation;
