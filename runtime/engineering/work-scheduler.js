import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
/**
 * Shared admission controller for independent engineering workers. It limits
 * concurrent CPU jobs, not the number of allocated worker objects. Each job
 * holds a lease until response/timeout/disposal. No polling while idle.
 */
export class EngineeringWorkScheduler{
  constructor({cores=globalThis.navigator?.hardwareConcurrency||4,memoryGB=globalThis.navigator?.deviceMemory||8,now=()=>Date.now(),settings=null}={}){
    this.hardwareCapacity=Math.max(1,Math.min(Math.floor(cores)-1,memoryGB<=2?1:memoryGB<=4?2:32));this.settings=settings;this.policy=normalizeRuntimeSettings(settings?.get());this.capacity=Math.min(this.hardwareCapacity,this.policy.maxWorkers);
    this.now=now;this.pending=[];this.active=new Map();this.nextId=0;this.closed=false;this.dispatching=false;this.interactiveUntil=0;this.wakeTimer=null;this.unsubscribe=settings?.subscribe(policy=>{this.policy=policy;this.capacity=Math.min(this.hardwareCapacity,policy.maxWorkers);this.pump();});
  }
  markInteractive(){this.interactiveUntil=this.now()+this.policy.interactiveWindowMs;}
  acquire({priority=1,background=false,idlePreferred=false,service='engineering'}={},start){
    if(this.closed)throw Error('Engineering scheduler closed');
    const job={id:++this.nextId,priority,background,idlePreferred,service,queued:this.now(),start};
    this.pending.push(job);this.pump();
    const cancel=()=>{const i=this.pending.indexOf(job);if(i>=0){this.pending.splice(i,1);this.pump();}else if(this.active.has(job.id))this.release(job.id);};
    // A derived update needed by a live query becomes foreground without
    // abandoning its queued work or disturbing an active lease.
    cancel.promote=()=>{if(!this.pending.includes(job))return false;job.background=false;job.priority=0;this.markInteractive();this.pump();return true;};
    return cancel;
  }
  release(id){if(this.active.delete(id))this.pump();}
  pump(){
    if(this.closed||this.dispatching)return;
    clearTimeout(this.wakeTimer);this.wakeTimer=null;this.dispatching=true;
    try{
      while(this.active.size<this.capacity&&this.pending.length){
        const now=this.now(),backgroundActive=[...this.active.values()].filter(j=>j.background).length;
        // Reserve one execution lane for interactive work on multi-core devices.
        const eligible=this.pending.filter(j=>!j.background||(backgroundActive<this.policy.maxBackground&&this.active.size<Math.max(1,this.capacity-this.policy.reservedWorkers)));
        const readyAt=j=>j.idlePreferred&&j.background?Math.min(this.interactiveUntil,j.queued+this.policy.backgroundMaxDelayMs):now;
        const candidates=eligible.filter(j=>readyAt(j)<=now);
        if(!candidates.length){
          if(eligible.length)this.wakeTimer=setTimeout(()=>{this.wakeTimer=null;this.pump();},Math.max(1,Math.min(...eligible.map(readyAt))-now));
          break;
        }
        const foreground=candidates.filter(j=>!j.background);
        const pool=foreground.length&&now<this.interactiveUntil?foreground:candidates;
        const score=j=>j.priority-Math.floor((now-j.queued)/this.policy.agingMs);
        pool.sort((a,b)=>score(a)-score(b)||a.id-b.id);
        const j=pool[0];this.pending.splice(this.pending.indexOf(j),1);this.active.set(j.id,j);
        try{j.start(()=>this.release(j.id));}catch(e){this.active.delete(j.id);throw e;}
      }
    }finally{this.dispatching=false;}
  }
  snapshot(){return {capacity:this.capacity,active:this.active.size,queued:this.pending.length,services:[...this.active.values()].map(j=>j.service)};}
  dispose(){this.closed=true;clearTimeout(this.wakeTimer);this.wakeTimer=null;this.unsubscribe?.();this.pending.length=0;this.active.clear();}
}
