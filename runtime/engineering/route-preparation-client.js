import {prepareAuxiliaryCommand} from '../../editor/auxiliary-engineering-command.js';
import {applyRouteRecordDelta} from '../../core/engineering/route-record-delta.js';
import {prepareRouteCommand} from '../../editor/scoped-route-command.js';
import {prepareNetworkTransaction,networkPreparationInput,restoreNetworkPreparationResult} from '../../core/engineering/network-transaction.js';

/** Pure preparation tasks, never mutations. A failed or slow worker may safely
 * be replaced by the same local function. One in-flight request and FIFO edits.
 */
export class RoutePreparationClient{
  constructor({workerFactory=()=>new Worker(new URL('./route-preparation-worker.js',import.meta.url),{type:'module'}),timeoutMs=5000,onWarning=()=>{},scheduler=null,settings=null}={}){
    this.settings=settings;this.factory=workerFactory;this.timeoutMs=timeoutMs;this.warn=onWarning;this.scheduler=scheduler;
    this.queue=[];this.current=null;this.seq=0;this.closed=false;this.worker=null;this.cached=new WeakMap();
  }
  warm(route){
    if(!route||this.closed||this.current||this.queue.length)return Promise.resolve(false);
    if(this.cached.has(route))return Promise.resolve(true);
    return new Promise((resolve,reject)=>{this.queue.push({capture:{id:route.id,original:route,commands:[]},prime:true,resolve,reject});this.pump();});
  }
  prepare(capture){
    if(this.closed)return Promise.reject(Error('Route preparation closed'));
    // A queued idle warm-up must not sit ahead of an interactive mutation.
    if(this.current?.prime&&!this.current.release){const j=this.current;this.current=null;j.cancelLease?.();j.resolve(false);}
    return new Promise((resolve,reject)=>{this.queue.push({capture,resolve,reject});this.pump();});
  }
  pump(){
    if(this.closed||this.current||!this.queue.length)return;
    const job=this.current=this.queue.shift();job.id=++this.seq;
    const dispatch=release=>{
    job.release=release;
    try{
      if(!this.worker){
        const w=this.factory();this.worker=w;
        w.onmessage=({data:m})=>{
          if(this.worker!==w||this.current?.id!==m.id)return;
          const job=this.current;
          if(job.prime){if(!m.error&&m.cacheToken!=null)this.cached.set(job.capture.original,m.cacheToken);this.finish(null,!m.error&&m.cacheToken!=null);return;}
          if(m.error==='Preparation cache miss'&&!job.retried){
            // Eviction is normal, not a worker failure. Re-send exact source.
            job.retried=true;try{w.postMessage({id:job.id,capture:job.capture,reuseToken:null});}catch(e){this.fallback(e.message);}return;
          }
          if(m.error==='Preparation cache miss'){this.fallback(m.error);return;}
          if(m.error){this.finish(Error(m.error));return;}
          try{
            const result=m.result?.routeDelta?{id:m.result.id,warnings:m.result.warnings,route:applyRouteRecordDelta(job.capture.original,m.result.routeDelta)}:restoreNetworkPreparationResult(job.capture,m.result);
            if(result?.route&&m.cacheToken!=null)this.cached.set(result.route,m.cacheToken);
            this.finish(null,result);
          }catch(e){this.fallback(e.message);}
        };
        w.onerror=e=>{if(this.worker===w)this.fallback(e.message||'Worker failed');};
        w.onmessageerror=()=>{if(this.worker===w)this.fallback('Worker message failed');};
      }
      this.timer=setTimeout(()=>this.fallback('Route preparation timed out'),this.settings?.get().preparationTimeoutMs??this.timeoutMs);
      const token=job.capture.original?this.cached.get(job.capture.original):null;
      this.worker.postMessage({id:job.id,prime:job.prime===true,capture:token!=null?{...job.capture,original:null}:networkPreparationInput(job.capture),reuseToken:token??null});
    }catch(e){this.fallback(e.message);}
    };
    try{if(this.scheduler){if(!job.prime)this.scheduler.markInteractive();job.cancelLease=this.scheduler.acquire({priority:job.prime?5:0,background:job.prime===true,service:'route-preparation'},dispatch);}else dispatch(()=>{});}catch(e){this.fallback(e.message);}
  }
  finish(error,result){
    clearTimeout(this.timer);
    const job=this.current;this.current=null;if(!job)return;
    job.release?.();
    if(error)job.reject(error);else job.resolve(result);
    queueMicrotask(()=>this.pump());
  }
  fallback(reason){
    if(!this.current)return;
    this.worker?.terminate();this.worker=null;this.cached=new WeakMap();
    try{this.warn(reason);}catch{}
    if(this.current.prime){this.finish(null,false);return;}
    try{const capture=this.current.capture;this.finish(null,capture.kind==='network'?prepareNetworkTransaction(capture):capture.kind==='auxiliary'?prepareAuxiliaryCommand(capture):prepareRouteCommand(capture));}catch(e){this.finish(e);}
  }
  dispose(){
    this.closed=true;clearTimeout(this.timer);this.worker?.terminate();this.worker=null;this.cached=new WeakMap();
    const jobs=[this.current,...this.queue].filter(Boolean);this.current=null;this.queue=[];
    for(const job of jobs){job.cancelLease?.();job.release?.();job.reject(Error('Route preparation closed'));}
  }
}
