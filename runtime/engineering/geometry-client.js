import {StatelessEngineeringPool} from './stateless-engineering-pool.js';
import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
export class EngineeringGeometryClient{
 constructor({scheduler,settings,workerFactory=()=>new Worker(new URL('./solid-geometry-worker.js',import.meta.url),{type:'module'})}={}){
  this.settings=settings;this.pool=new StatelessEngineeringPool({factory:workerFactory,scheduler,settings,capacityKey:'maxGeometryWorkers',idleKey:'geometryWorkerIdleMs',timeoutKey:'geometryTimeoutMs',service:'solid-geometry',background:true,priority:4,timeoutMs:30000});
 }
 async *batches(components,{isCurrent=()=>true,render=false,interactive=false,visible=false,policy:capturedPolicy}={}){
  const policy=normalizeRuntimeSettings(capturedPolicy??this.settings?.get()),size=policy.geometryBatchSize,capacity=this.pool.capacity();
  // Bound in-flight snapshots. Never enqueue a full plant worth of jobs.
  for(let offset=0;offset<components.length;offset+=size*capacity){
   if(!isCurrent())throw Error('Geometry computation cancelled');
   const jobs=[],timings=[];for(let i=offset;i<Math.min(components.length,offset+size*capacity);i+=size){
    const index=jobs.length;const options={...(interactive?{background:false,priority:1}:visible?{background:false,priority:2,markInteractive:false}:{}),...(render?{onTiming:t=>{timings[index]=t;}}:{})};
    jobs.push(this.pool.run(render?'renderGeometry':'solidGeometry',{components:components.slice(i,i+size),policy},[],options));
   }
   const results=await Promise.allSettled(jobs);
   if(!isCurrent())throw Error('Geometry computation cancelled');
   for(let i=0;i<results.length;i++){const result=results[i],batch=components.slice(offset+i*size,offset+(i+1)*size);
    yield result.status==='fulfilled'?{records:result.value,components:batch,timing:timings[i]}:{components:batch,warning:String(result.reason?.message||result.reason),timing:timings[i]};
   }
  }
 }
 dispose(){this.pool.dispose();}
}
