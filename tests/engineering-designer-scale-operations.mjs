// Production renderer, catalogue, worker transactions and full-model export.
import {toThree} from '../geometry/pipe-geometry.js';
import {catalogueReplacement} from '../data/catalogue/replacement.js';
import {createDiscoveryIndex} from '../data/catalogue/discovery.js';
import {EngineeringProjectClient} from '../runtime/engineering/project-client.js';
import {parsePcfText} from '../js/vendor/parsePcfText.js';
import {normalizePcfModel} from '../js/vendor/normalizePcfModel.js';
const stats=a=>{const v=[...a].sort((a,b)=>a-b);return {n:v.length,p50:v[Math.ceil(v.length*.5)-1],p95:v[Math.ceil(v.length*.95)-1],max:v.at(-1)};};
const require=(v,m)=>{if(!v)throw Error(m);};
export async function runDesignerScaleOperations({shell,engine:e,renderer:r,count,samples,library,valve,probe}){
 const now=()=>performance.now(),frame=()=>new Promise(requestAnimationFrame),out=[],rid=e.getRoutes()[0].id,other=e.getRoutes()[1],pipeId='route:'+rid+':seg:s100',fittingId='designer-scale-fitting';
 await probe('beforeDesigner');const timings={pick:[],search:[],preview:[],replace:[],export:[]};
 r.applyVisualProfile('draft2d');r.setView('plan');
 const p=e.getDerivedComponents().find(c=>c.id===pipeId),v=toThree(p.geometry.origin),THREE=r.getThree(),center=new THREE.Vector3(v.x,v.y,v.z);
 r.fitBox(new THREE.Box3(center.clone().addScalar(-1),center.clone().addScalar(1)),.04,{preserveOrientation:true});r.renderNow();r._camera.updateMatrixWorld(true);
 for(let i=0;i<samples;i++){const ndc=r.projectWorldToNdc(v.x,v.y,v.z),t=now(),hit=r.pick(ndc.x,ndc.y);timings.pick.push(now()-t);require(hit?.comp?.id===pipeId,'Scale real renderer pick mismatch '+hit?.comp?.id);r.highlight(hit.mesh);}
 out.push('renderer pick');
 const {runSelectionScale}=await import('./engineering-cm11-selection-scale.mjs'),selectionScale=await runSelectionScale({renderer:r,routeId:rid,probe});
 const valves=await library.loadFamily('VALVE'),flanges=await library.loadFamily('FLANGE'),index=createDiscoveryIndex(valves);
 for(let i=0;i<samples;i++){const t=now(),rows=index({text:'gate class 150 raised face',size:'DN 100'});timings.search.push(now()-t);require(rows.length,'Scale catalogue search empty');}out.push('catalogue lookup');
 const candidates=valves.filter(x=>x.size==='100'&&x.length>0&&x.length<600&&x.subtype==='GATE');
 valve=valve?.length>0&&valve.length<600?valve:candidates[0];const flange=flanges.find(x=>x.size==='100'&&x.subtype==='WN'&&x.length>0&&x.length<600&&Math.abs(x.length-valve?.length)>1e-6);
 require(valve&&flange,'Real dimensioned valve and flange records required');
 const attrs={ROUTE_ID:rid,ENGINEERING_ATTACHMENT_ID:fittingId,SIZE:'100'},fields=catalogueReplacement(valve,{type:'VALVE',attributes:attrs}).payload.fields;
 let t=now();await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{...fields,component:'VALVE',routeId:rid,id:fittingId,segmentId:'s100',stationMm:500}}]);const insertMs=now()-t;out.push('hosted source insertion');
 require(e.getRoutes()[0].engineering.some(x=>x.id===fittingId&&x.ports?.runIn&&x.ports?.runOut),'Scale insertion lost physical ports');
 for(let i=0;i<samples;i++){
  const target=i%2?valve:flange,current=e.getRoutes()[0].engineering.find(x=>x.id===fittingId),replacement=catalogueReplacement(target,{type:current.type,attributes:attrs}).payload;
  const cmd={type:'REPLACE_PIPE_FITTING',payload:{...replacement,placementMode:'centre'}};
  t=now();const preview=await e.previewFitting(cmd);timings.preview.push(now()-t);require(preview.geometryStatus==='SPAN_MATCHED','Scale preview unresolved '+preview.warnings.join('; '));
  t=now();await e.executePrepared([cmd]);timings.replace.push(now()-t);
  require(e.getRoutes()[1]===other&&e.getRoutes()[0].engineering.find(x=>x.id===fittingId).payload.catalogueRecordId===target.id,'Replacement changed unrelated route or lost identity');await frame();
 }
 out.push('physical replacement preview','worker replacement');await probe('afterReplacement');
 require(await e.undoAsync(),'Scale undo missing');require(e.getRoutes()[0].engineering.find(x=>x.id===fittingId).payload.catalogueRecordId===flange.id,'Scale undo lost prior source');require(await e.redoAsync(),'Scale redo missing');out.push('undo and redo');
 const client=new EngineeringProjectClient({timeoutMs:120000});
 try{
  // Full native PCF export is materially heavier than edits. Three measured
  // samples per size, not a fabricated P95 from a single run.
  const exportBytes=[],parseMs=[];await probe('beforeNativeExport');
  for(let i=0;i<3;i++){t=now();const result=await client.export('pcf',{model:e.getState().model});timings.export.push(now()-t);require(result.text?.length>0,'Native export empty');exportBytes.push(new TextEncoder().encode(result.text).byteLength);await probe('nativeExport'+i+'Returned');if(i===2){const pStart=now(),parsed=normalizePcfModel(parsePcfText(result.text)).components;parseMs.push(now()-pStart);require(parsed.filter(x=>x.type==='PIPE').length===count+1,'Native export lost pipe spans');require(parsed.some(x=>x.attributes?.['CATALOGUE-RECORD-ID']===valve.id),'Native export lost replaced source identity');await probe('afterNativeVerificationParse');}}
  // Alternate paired order on the same immutable snapshot and worker pool.
  const paired=[],snapshot={model:e.getState().model},hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).map(n=>n.toString(16).padStart(2,'0')).join('');
  for(let i=0;i<10;i++){const pair={};for(const mode of [['text','bytes','parts'],['bytes','parts','text'],['parts','text','bytes']][i%3]){let transportTiming=null;const onTiming=t=>transportTiming=t;const start=now(),result=mode==='text'?await client.export('pcf',snapshot,{onTiming}):await client.exportFile('pcf',snapshot,{onTiming,parts:mode==='parts'}),blob=new Blob(mode==='parts'?result.fileParts: [mode==='bytes'?result.bytes:result.text],{type:result.mime});pair[mode]={ms:now()-start,bytes:blob.size,sha256:await hash(blob),transport:result.transport??'unknown',fallback:result.transport!=='worker',transportError:result.transportError??null,transportTiming};await probe('paired'+i+mode);}
   require(pair.text.sha256===pair.bytes.sha256&&pair.text.bytes===pair.bytes.bytes&&pair.text.sha256===pair.parts.sha256&&pair.text.bytes===pair.parts.bytes,'Paired export native bytes differ');paired.push(pair);if(pair.text.fallback||pair.bytes.fallback||pair.parts.fallback)console.log('IR14_EXPORT_FALLBACK '+JSON.stringify({count,i,text:pair.text.transportError,bytes:pair.bytes.transportError}));}
  const cancelled=new AbortController(),activeExport=client.exportFile('pcf',snapshot,{signal:cancelled.signal});let settled=false;activeExport.then(()=>{settled=true;},()=>{settled=true;});
  while(!client.ioPool.snapshot().busy&&!settled)await new Promise(resolve=>setTimeout(resolve,0));
  require(!settled,'Native file cancellation completed before dispatch');cancelled.abort();let cancelledActive=false;try{await activeExport;}catch(e){cancelledActive=e.name==='AbortError';}
  require(cancelledActive,'Native file cancellation was not observed');require(client.ioPool.snapshot().busy===0,'Cancelled file worker retained a busy lease');
  const preCancelled=new AbortController();preCancelled.abort();let cancelledQueued=false;try{await client.exportFile('pcf',snapshot,{signal:preCancelled.signal});}catch(e){cancelledQueued=e.name==='AbortError';}
  require(cancelledQueued,'Pre-cancelled native job was not rejected');
  const recovered=await client.exportFile('pcf',snapshot);require(recovered.transport==='worker'&&await hash(new Blob([recovered.bytes]))===paired.at(-1).bytes.sha256,'Native export recovery changed file');await probe('nativeCancellationRecovered');
  // Independent native export survives cancellation of another actual worker.
  // Third queued export is cancelled before dispatch; no local retry.
  const isolated=new EngineeringProjectClient({timeoutMs:120000,settings:{get:()=>({maxIoWorkers:2,ioWorkerIdleMs:0})}});
  let isolation=false;try{
   const a=new AbortController(),q=new AbortController(),first=isolated.exportFile('pcf',snapshot,{signal:a.signal,parts:true}),survivor=isolated.exportFile('pcf',snapshot,{parts:true}),queued=isolated.exportFile('pcf',snapshot,{signal:q.signal,parts:true});
   first.catch(()=>{});queued.catch(()=>{});require(isolated.ioPool.snapshot().busy===2&&isolated.ioPool.snapshot().queued===1,'Concurrent native worker fixture did not dispatch');
   q.abort();a.abort();const [cancelled,waiting]=await Promise.allSettled([first,queued]);require(cancelled.status==='rejected'&&cancelled.reason.name==='AbortError'&&waiting.status==='rejected'&&waiting.reason.name==='AbortError','Cancellation isolation failed');
   const surviving=await survivor;require(surviving.transport==='worker'&&await hash(new Blob(surviving.fileParts))===paired.at(-1).text.sha256,'Unrelated worker file changed after cancellation');require(isolated.ioPool.snapshot().workers===0&&isolated.ioPool.snapshot().busy===0&&isolated.ioPool.snapshot().queued===0,'Idle native worker retained resources');isolation=true;
  }finally{isolated.dispose();}
  out.push('full model native PCF export and parse','native file cancellation and recovery','native parallel cancellation isolation');
  await probe('beforeProjectSave');t=now();const serialized=await client.serialize(e.getState()),parsed=await client.parse(serialized);const saveReloadMs=now()-t;require(parsed.project.model.routes[0].engineering.some(x=>x.id===fittingId&&x.payload.catalogueRecordId===valve.id),'Worker project reopen lost fitting');out.push('project serialize and reopen');
  await probe('afterNativeAndProject');return {workflows:out,selectionScale,insertMs,saveReloadMs,pick:stats(timings.pick),search:stats(timings.search),preview:stats(timings.preview),replace:stats(timings.replace),export:{n:timings.export.length,samplesMs:timings.export,max:Math.max(...timings.export),bytes:exportBytes,verificationParseMs:parseMs,paired,cancellation:{active:cancelledActive,preCancelled:cancelledQueued,recovered:true,isolation}}};
 }finally{client.dispose();}
}
