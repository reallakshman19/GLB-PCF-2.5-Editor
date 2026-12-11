import assert from 'node:assert/strict';
// Real IndexedDB read contention, not a fake storage worker. A read retry
// must not retire a concurrent revision-owning writer or rewrite a snapshot.
export async function runCm20RecoveryReads(context,address){
 const page=await context.newPage();try{await page.goto(address);return await page.evaluate(async()=>{
  const {EngineeringProjectClient}=await import('/runtime/engineering/project-client.js'),{openProjectDb}=await import('/runtime/engineering/project-db.js'),{createRouteEngine}=await import('/editor/route-engine.js');
  const settings={get:()=>({projectTimeoutMs:500,projectReadRetries:1,projectReadIdleMs:0,maxRecoveryReadWorkers:1})},writer=new EngineeringProjectClient({timeoutMs:30000}),reader=new EngineeringProjectClient({settings}),e=createRouteEngine(),db=await openProjectDb();
  const require=(v,m)=>{if(!v)throw Error(m);},wait=async test=>{const start=performance.now();while(!test()){if(performance.now()-start>30000)throw Error('Real recovery write not acknowledged');await new Promise(r=>setTimeout(r,10));}};
  let release=false,lock;
  try{
   e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{size:'100',odMm:114.3,wallThicknessMm:6});writer.sync(e.getState());await wait(()=>writer.ack===1);
   const owner=writer.worker,id=writer.projectId,original=await reader.load(id);require(original.recovery.revision===1,'Original read missing');
   // Keep a real overlapping readwrite transaction active with IDB requests
   // until the first reader transport timeout; release before retry dispatch.
   lock=db.transaction(['projects','records','assets'],'readwrite');const done=new Promise((resolve,reject)=>{lock.oncomplete=resolve;lock.onabort=lock.onerror=()=>reject(lock.error||Error('Contention transaction aborted'));});done.catch(()=>{});
   const keep=()=>{if(release)return;const r=lock.objectStore('projects').get(id);r.onsuccess=keep;};keep();
   const retries=[],loaded=await reader.load(id,{onRetry:info=>{retries.push(info);release=true;}});await done;require(retries.length===1,'Expected one genuine read transport retry');require(loaded.recovery.revision===1&&loaded.project.model.routes[0].nodes[1].x===1000,'Retry changed committed snapshot');require(writer.worker===owner&&writer.ack===1,'Read failure disturbed write authority');require(reader.readPool.snapshot().workers===0,'Reader not retired after load');
   let missingRetries=0,missing=false;try{await reader.load(id+'-not-present',{onRetry:()=>missingRetries++});}catch(err){missing=/not found/.test(err.message);}require(missing&&missingRetries===0,'Missing project was retried or fabricated');
   const route=e.getActiveRoute();await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:route.id,nodeId:route.nodes[1].id,dz:125}}]);writer.sync(e.getState());await wait(()=>writer.ack===2);const saved=await reader.load(id);require(saved.recovery.revision===2&&saved.project.model.routes[0].nodes[1].z===125,'Writer recovery revision lost');
   const list=await reader.list();require(list.some(x=>x.id===id&&x.revision===2),'Recovery listing differs');return {realIndexedDb:true,retries:retries.length,missingRetries,writeWorkerPreserved:true,revision:saved.recovery.revision,readerReleased:reader.readPool.snapshot().workers===0};
  }finally{release=true;try{lock?.abort();}catch{}db.close();reader.dispose();writer.dispose();e.dispose();}
 });}finally{await page.close();}
}
