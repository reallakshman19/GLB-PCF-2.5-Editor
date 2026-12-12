// Bounded reusable physical workers for stateless jobs. Stateful authority,
// recovery and spatial services retain their ownership and are not pooled.
export class StatelessEngineeringPool{
 constructor({factory,scheduler=null,settings=null,limit=2,idleMs=30000,timeoutMs=10000,service='engineering-file-io',capacityKey='maxIoWorkers',idleKey='ioWorkerIdleMs',timeoutKey='ioTimeoutMs',background=false,priority=1}={}){
  this.factory=factory;this.scheduler=scheduler;this.settings=settings;this.limit=limit;this.idleMs=idleMs;this.timeoutMs=timeoutMs;this.service=service;this.capacityKey=capacityKey;this.idleKey=idleKey;this.timeoutKey=timeoutKey;this.background=background;this.priority=priority;
  this.slots=new Set();this.queue=[];this.reserved=new Set();this.seq=0;this.closed=false;
  this.unsubscribe=settings?.subscribe?.(()=>{this.trim();this.pump();});
 }
 capacity(){return Math.max(1,Math.min(this.settings?.get()?.[this.capacityKey]??this.limit,this.scheduler?.capacity??Infinity));}
 get firstWorker(){return [...this.slots][0]?.worker||null;}
 snapshot(){return {workers:this.slots.size,busy:[...this.slots].filter(s=>s.job).length,queued:this.queue.length+this.reserved.size,capacity:this.capacity()};}
 run(type,payload={},transfer=[],options={}){
  if(this.closed)return Promise.reject(Error('Engineering worker pool closed'));
  if(options.signal?.aborted)return Promise.reject(new DOMException('Engineering file operation cancelled','AbortError'));
  return new Promise((resolve,reject)=>{const job={id:++this.seq,type,payload,transfer,resolve,reject,options,queuedAt:performance.now()};job.abort=()=>this.abort(job);options.signal?.addEventListener('abort',job.abort,{once:true});this.queue.push(job);this.pump();});
 }
 detach(job){job.options.signal?.removeEventListener('abort',job.abort);}
 abort(job){
  const error=new DOMException('Engineering file operation cancelled','AbortError'),slot=[...this.slots].find(s=>s.job===job);
  if(slot){this.finish(slot,error,null,true);return;}
  const index=this.queue.indexOf(job);if(index>=0)this.queue.splice(index,1);else if(this.reserved.delete(job))job.cancel?.();else return;
  this.detach(job);job.reject(error);this.pump();
 }
 transportError(message){const e=Error(message);e.engineeringTransport=true;return e;}
 trim(){
  for(const s of [...this.slots])if(!s.job&&this.slots.size>this.capacity())this.retire(s);
 }
 retire(s){clearTimeout(s.idleTimer);s.worker.terminate();this.slots.delete(s);}
 createSlot(){
  const worker=this.factory(),s={worker,job:null,idleTimer:null};this.slots.add(s);
  worker.onmessage=({data:m})=>{const job=s.job;if(!job||job.id!==m.id)return;if(m.progress){job.lastPhase=m.progress.phase;try{job.options.onProgress?.(m.progress);}catch{}return;}this.finish(s,m.error?Error(m.error):null,m.result,false,m.timing);};
  worker.onerror=e=>this.finish(s,this.transportError(e.message||'Engineering stateless worker failed'),null,true);
  worker.onmessageerror=()=>this.finish(s,this.transportError('Engineering stateless message failed'),null,true);
  return s;
 }
 pump(){
  if(this.closed||this.pumping)return;
  this.pumping=true;
  try{while(this.queue.length&&this.snapshot().busy+this.reserved.size<this.capacity()){
   const job=this.queue.shift();this.reserved.add(job);
   const dispatch=release=>{
    const reserved=this.reserved.delete(job);if(!reserved||this.closed||job.options.signal?.aborted){release();this.detach(job);job.reject(job.options.signal?.aborted?new DOMException('Engineering file operation cancelled','AbortError'):Error('Engineering worker pool closed'));return;}
    let s;
    try{
     s=[...this.slots].find(x=>!x.job)||this.createSlot();clearTimeout(s.idleTimer);s.job=job;job.release=release;job.dispatchedAt=performance.now();
     job.timer=setTimeout(()=>this.finish(s,this.transportError('Engineering stateless worker timed out ('+this.service+' / '+job.type+'; elapsed '+Math.round(performance.now()-job.dispatchedAt)+' ms'+(job.lastPhase?'; phase '+job.lastPhase:'')+')'),null,true),job.options.timeoutMs??this.settings?.get()?.[this.timeoutKey]??this.timeoutMs);
     const posting=performance.now();s.worker.postMessage({...job.payload,type:job.type,id:job.id},job.transfer);job.postMs=performance.now()-posting;
    }catch(e){if(s?.job===job)this.finish(s,this.transportError(e.message),null,true);else{release();this.detach(job);job.reject(e);this.pump();}}
   };
   try{if(this.scheduler){const background=job.options.background??this.background,priority=job.options.priority??this.priority;if(!background&&job.options.markInteractive!==false)this.scheduler.markInteractive();job.cancel=this.scheduler.acquire({priority,background,service:this.service},dispatch);}else dispatch(()=>{});}
   catch(e){this.reserved.delete(job);this.detach(job);job.reject(e);}
  }}finally{this.pumping=false;}
 }
 finish(s,error,result,retire=false,workerTiming=null){
  const job=s.job;if(!job){if(retire&&this.slots.has(s))this.retire(s);return;}
  s.job=null;clearTimeout(job.timer);this.detach(job);
  if(job.options.onTiming){const received=performance.now();try{job.options.onTiming({queueMs:job.dispatchedAt-job.queuedAt,transportMs:received-job.dispatchedAt,postMs:job.postMs??0,workerMs:workerTiming?.workerMs??null,replyDelayMs:Number.isFinite(workerTiming?.replyAt)?Math.max(0,performance.timeOrigin+received-workerTiming.replyAt):null});}catch{}}
  const idle=this.settings?.get()?.[this.idleKey]??this.idleMs;
  if(retire||this.closed||this.slots.size>this.capacity()||idle===0&&!this.queue.length&&!this.reserved.size)this.retire(s);
  else{s.idleTimer=setTimeout(()=>{if(!s.job&&this.slots.has(s))this.retire(s);},idle);s.idleTimer?.unref?.();}
  job.release?.();error?job.reject(error):job.resolve(result);this.pump();
 }
 dispose(){
  if(this.closed)return;this.closed=true;this.unsubscribe?.();const error=Error('Engineering worker pool closed');
  for(const j of this.queue){this.detach(j);j.reject(error);}this.queue=[];
  for(const j of this.reserved){this.detach(j);j.cancel?.();j.reject(error);}this.reserved.clear();
  for(const s of [...this.slots]){if(s.job)this.finish(s,error,null,true);else this.retire(s);}
 }
}
