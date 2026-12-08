import {routeSegmentRecords,diffSpatialSegments,updateLocalSpatialSegments} from './spatial-segment-delta.js';
/**
 * One persistent derived worker. Only one message in flight; updates coalesce by
 * route ID and queries are latest-wins. No full model copies per pointer event.
 * Failure is advisory: the legacy route authority is never changed here.
 */
export class RouteSpatialClient {
  constructor({workerFactory=()=>new Worker(new URL('./spatial-worker.js',import.meta.url),{type:'module'}),onWarning=()=>{},scheduler=null,deferUpdates=false,settings=null}={}){
    this.onWarning=onWarning;this.scheduler=scheduler;this.settings=settings;this.deferUpdates=deferUpdates;this.latestRoutes=null;this.pendingRoutes=null;this.work={routeScans:0};this.syncTimer=null;this.revision=0;this.ack=0;this.sequence=0;
    this.routes=new Map();this.published=new Map();this.publishedRoutes=new Map();this.dirty=new Map();this.flight=null;this.waiting=null;this.closed=false;
    try{
      this.worker=workerFactory();
      this.worker.onmessage=e=>this.receive(e.data);
      this.worker.onerror=e=>this.fail(e.message||'Spatial worker failed');
      this.worker.onmessageerror=()=>this.fail('Spatial worker message failed');
    }catch(e){this.fail(e.message);}
  }
  sync(routes){
    if(this.closed)return;
    if(this.deferUpdates){
      if(this.latestRoutes===routes)return;
      this.latestRoutes=routes;this.pendingRoutes=routes;this.revision++;this.schedulePump();return;
    }
    this.collectRoutes(routes);
    if(this.dirty.size){this.revision++;this.pump();}
  }
  collectRoutes(routes){
    this.work.routeScans++;
    const next=new Map(routes.map(r=>[r.id,r]));
    for(const id of this.routes.keys())if(!next.has(id))this.dirty.set(id,null);
    for(const [id,r] of next)if(this.routes.get(id)!==r)this.dirty.set(id,r);
    this.routes=next;
  }
  schedulePump(){if(this.closed||this.syncTimer!==null||this.flight)return;this.syncTimer=setTimeout(()=>{this.syncTimer=null;this.pump();},this.settings?.get().spatialSyncDelayMs??0);}
  query(point,options={}){
    if(this.closed)return Promise.resolve(null);
    if(this.waiting)this.waiting.resolve(null);
    return new Promise(resolve=>{
      this.waiting={point:{...point},options:{...options},revision:this.revision,resolve};
      this.flight?.cancelLease?.promote?.();
      this.pump();
    });
  }
  pump(){
    if(this.syncTimer!==null){clearTimeout(this.syncTimer);this.syncTimer=null;}
    if(this.closed||this.flight)return;
    if(this.pendingRoutes!==null){const routes=this.pendingRoutes;this.pendingRoutes=null;this.collectRoutes(routes);}
    let message,job;
    if(this.dirty.size||this.ack!==this.revision){
      const upserts=[],removedSegments=[],removed=[];
      for(const [id,r] of this.dirty){
        if(!r){removed.push(id);this.published.delete(id);this.publishedRoutes.delete(id);continue;}
        const previous=this.published.get(id)||new Map();
        let delta=updateLocalSpatialSegments(this.publishedRoutes.get(id),r,previous);
        if(!delta){const next=routeSegmentRecords(r);delta=diffSpatialSegments(previous,next);this.published.set(id,next);}
        this.publishedRoutes.set(id,r);
        for(const item of delta.upserts)upserts.push(item);
        for(const item of delta.removedSegments)removedSegments.push(item);
      }
      this.dirty.clear();
      message={type:'update',baseRevision:this.ack,revision:this.revision,upserts,removedSegments,removed};
    }else if(this.waiting){
      job=this.waiting;this.waiting=null;
      if(job.revision!==this.revision){job.resolve(null);return;}
      message={type:'query',revision:this.revision,point:job.point,options:job.options};
    }else return;
    message.id=++this.sequence;
    this.flight={id:message.id,job,revision:message.revision};
    const flight=this.flight;
    const dispatch=release=>{
      flight.release=release;
      this.timer=setTimeout(()=>this.fail('Spatial worker request timed out'),this.settings?.get().spatialTimeoutMs??15000);
      try{this.worker.postMessage(message);}catch(e){this.fail(e.message);}
    };
    try{if(this.scheduler)flight.cancelLease=this.scheduler.acquire({priority:job||this.waiting?0:3,background:!job&&!this.waiting&&this.deferUpdates,service:'spatial'},dispatch);else dispatch(()=>{});}catch(e){this.fail(e.message);}
  }
  receive(m){
    const f=this.flight;if(!f||m.id!==f.id||this.closed)return;
    clearTimeout(this.timer);
    if(m.error||m.revision!==f.revision){this.fail(m.error||'Invalid spatial revision');return;}
    this.flight=null;this.ack=m.revision;f.release?.();
    if(f.job)f.job.resolve(f.revision===this.revision&&!this.waiting?{...m.result,revision:m.revision}:null);
    if(this.waiting||!this.deferUpdates)this.pump();else if(this.pendingRoutes!==null||this.dirty.size||this.ack!==this.revision)this.schedulePump();
  }
  fail(reason){
    if(this.closed)return;
    this.dispose();
    this.onWarning(reason);
  }
  dispose(){
    this.closed=true;clearTimeout(this.timer);clearTimeout(this.syncTimer);this.syncTimer=null;
    this.flight?.cancelLease?.();this.flight?.release?.();this.flight?.job?.resolve(null);this.waiting?.resolve(null);
    this.flight=null;this.waiting=null;this.latestRoutes=this.pendingRoutes=null;this.dirty.clear();this.routes.clear();this.published.clear();this.publishedRoutes.clear();
    this.worker?.terminate();this.worker=null;
  }
}
