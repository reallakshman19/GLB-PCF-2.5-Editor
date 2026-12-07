import {prepareRouteCommand} from '../../editor/scoped-route-command.js';

/** Pure preparation tasks, never mutations. A failed or slow worker may safely
 * be replaced by the same local function. One in-flight request and FIFO edits.
 */
export class RoutePreparationClient{
  constructor({workerFactory=()=>new Worker(new URL('./route-preparation-worker.js',import.meta.url),{type:'module'}),timeoutMs=5000,onWarning=()=>{}}={}){
    this.factory=workerFactory;this.timeoutMs=timeoutMs;this.warn=onWarning;
    this.queue=[];this.current=null;this.seq=0;this.closed=false;this.worker=null;
  }
  prepare(capture){
    if(this.closed)return Promise.reject(Error('Route preparation closed'));
    return new Promise((resolve,reject)=>{this.queue.push({capture,resolve,reject});this.pump();});
  }
  pump(){
    if(this.closed||this.current||!this.queue.length)return;
    const job=this.current=this.queue.shift();job.id=++this.seq;
    try{
      if(!this.worker){
        const w=this.factory();this.worker=w;
        w.onmessage=({data:m})=>{if(this.worker!==w||this.current?.id!==m.id)return;this.finish(m.error?Error(m.error):null,m.result);};
        w.onerror=e=>{if(this.worker===w)this.fallback(e.message||'Worker failed');};
        w.onmessageerror=()=>{if(this.worker===w)this.fallback('Worker message failed');};
      }
      this.timer=setTimeout(()=>this.fallback('Route preparation timed out'),this.timeoutMs);
      this.worker.postMessage({id:job.id,capture:job.capture});
    }catch(e){this.fallback(e.message);}
  }
  finish(error,result){
    clearTimeout(this.timer);
    const job=this.current;this.current=null;if(!job)return;
    if(error)job.reject(error);else job.resolve(result);
    queueMicrotask(()=>this.pump());
  }
  fallback(reason){
    if(!this.current)return;
    this.worker?.terminate();this.worker=null;
    try{this.warn(reason);}catch{}
    try{this.finish(null,prepareRouteCommand(this.current.capture));}catch(e){this.finish(e);}
  }
  dispose(){
    this.closed=true;clearTimeout(this.timer);this.worker?.terminate();this.worker=null;
    const jobs=[this.current,...this.queue].filter(Boolean);this.current=null;this.queue=[];
    for(const job of jobs)job.reject(Error('Route preparation closed'));
  }
}
