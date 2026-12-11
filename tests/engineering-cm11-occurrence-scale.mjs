// Actual worker paired row-object and transferable UTF-8 transport.
export async function runCm11OccurrenceScale(page){
 const cdp=await page.context().newCDPSession(page).catch(()=>null);
 await page.exposeFunction('__cm11Heap',async phase=>{try{return {phase,...(await cdp?.send('Runtime.getHeapUsage')||{unavailable:true})};}catch(e){return {phase,unavailable:true,reason:e.message};}});
 try{return await page.evaluate(async()=>{
  const {mixedFullApplicationModel}=await import('/tests/engineering-ir19-mixed-model.mjs'),{EngineeringInventoryClient}=await import('/runtime/engineering/inventory-client.js'),{inventoryCsv,OCCURRENCE_COLUMNS}=await import('/formats/engineering/export-mto-csv.js'),{copyRouteNodes}=await import('/editor/route-copy-on-write.js');
  const result=[],hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).map(x=>x.toString(16).padStart(2,'0')).join(''),heap=phase=>window.__cm11Heap(phase);
  for(const count of [10000,50000,100000]){
   const {model}=mixedFullApplicationModel(count),client=new EngineeringInventoryClient({timeoutMs:120000}),pairs=[],memory=[await heap('before')];try{
    const initial=await client.report(model);if(initial.source!=='worker'||initial.componentCount<count)throw Error('Initial occurrence scale coverage');
    memory.push(await heap('grouped'));let last=model;
    for(let i=0;i<10;i++){const first=copyRouteNodes(last.routes[0],['n500'],n=>({...n,z:n.z===0?50:0}));last={...last,routes:[first,...last.routes.slice(1)]};const pair={};
     for(const mode of i%2?['bytes','rows']:['rows','bytes']){const t=performance.now(),r=await client.report(last,mode==='bytes'?{occurrenceCsv:true}:{includeOccurrences:true});if(r.source!=='worker')throw Error('Unexpected inventory fallback '+r.warning);const blob=mode==='bytes'?new Blob(r.csvChunks):new Blob([inventoryCsv(r,OCCURRENCE_COLUMNS)]);pair[mode]={ms:performance.now()-t,bytes:blob.size,hash:await hash(blob),count:mode==='bytes'?r.occurrenceCount:r.occurrenceRows.length,transport:r.transport};}
     if(pair.rows.hash!==pair.bytes.hash||pair.rows.count!==pair.bytes.count)throw Error('Paired occurrence bytes differ');pairs.push(pair);
    }memory.push(await heap('paired'));const controller=new AbortController(),cancel=client.report(last,{occurrenceCsv:true,signal:controller.signal});let settled=false;cancel.then(()=>{settled=true;},()=>{settled=true;});while(!client.pending?.messageId&&!settled)await new Promise(resolve=>setTimeout(resolve,0));if(settled)throw Error('Cancellation witness completed before dispatch');controller.abort();let cancelled=false;try{await cancel;}catch(e){cancelled=e.name==='AbortError';}if(!cancelled)throw Error('Cancellation not observed');const recovered=await client.report(last);if(recovered.source!=='worker'||recovered.componentCount!==pairs.at(-1).bytes.count)throw Error('Recovery mismatch');memory.push(await heap('recovered'));const idleSettings={get:()=>({inventoryWorkerIdleMs:0})},idle=new EngineeringInventoryClient({settings:idleSettings,timeoutMs:120000});try{const first=await idle.report(last);if(idle.worker!==null||idle.routes.size!==0||idle.revision!==0)throw Error('Idle inventory retained snapshot');const reopened=await idle.report(last,{occurrenceCsv:true});if(reopened.source!=='worker'||reopened.occurrenceCount!==first.componentCount||idle.worker!==null)throw Error('Idle recovery mismatch');}finally{idle.dispose();}result.push({count,pairs,memory,cancelled,idleRelease:true});
   }finally{client.dispose();}
  }return result;
 });}finally{await cdp?.detach().catch(()=>{});}
}
