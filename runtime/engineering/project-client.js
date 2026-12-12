import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
import {meshTransferRequired} from './recovery-mesh-transfer.js';
import {recoveryTransferCount,recoveryTransferPackets} from './recovery-transfer.js';
import {StatelessEngineeringPool} from './stateless-engineering-pool.js';
import {historyChangeSet} from '../../core/engineering/history-storage.js';
import {createProject,projectChangeSet,parseProject,serializeProject} from '../../core/engineering/project-format.js';
const uid=()=>globalThis.crypto?.randomUUID?.()||'project-'+Date.now()+'-'+Math.random();
export class EngineeringProjectClient{
 constructor({workerFactory=null,ioWorkerFactory=null,onStatus=()=>{},timeoutMs=10000,deferWrites=false,scheduler=null,settings=null}={}){
  this.factory=workerFactory||(()=>new Worker(new URL('./project-worker.js',import.meta.url),{type:'module'}));this.ioFactory=ioWorkerFactory||workerFactory||(()=>new Worker(new URL('./project-io-worker.js',import.meta.url),{type:'module'}));this.ioPool=new StatelessEngineeringPool({factory:this.ioFactory,scheduler,settings,timeoutMs});this.readPool=new StatelessEngineeringPool({factory:this.factory,scheduler,settings,timeoutMs,limit:1,service:'project-recovery-read',idleMs:RUNTIME_SETTINGS.projectReadIdleMs.initial,capacityKey:'maxRecoveryReadWorkers',idleKey:'projectReadIdleMs',timeoutKey:'projectTimeoutMs'});this.settings=settings;this.onStatus=onStatus;this.deferWrites=deferWrites;this.scheduler=scheduler;this.timer=null;this.timeoutMs=timeoutMs;this.pending=new Map();this.seq=0;this.closed=false;this.worker=null;
  this.projectId=uid();this.sessionId=uid();this.lineage=null;this.recoveryWarning=null;this.name='Piping project';this.ack=0;this.saved=null;this.latest=null;this.flight=false;this.failed=false;
 }
 get ioWorker(){return this.ioPool.firstWorker;}
 status(s){try{this.onStatus({...s,projectId:this.projectId,...(this.recoveryWarning?{recoveryWarning:this.recoveryWarning}:{})});}catch{}}
 request(type,payload={}){
  if(this.closed)return Promise.reject(Error('Project client closed'));
  if(['parse','serialize','export'].includes(type))return this.ioPool.run(type,payload);
  const slot='worker',pending=this.pending,policy=this.settings?.get();
  try{
   if(!this[slot]){
    const w=this.factory();this[slot]=w;
    w.onmessage=({data:m})=>{if(this[slot]!==w)return;const p=pending.get(m.id);if(!p)return;clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Error(m.error)):p.resolve(m.result);};
    w.onerror=e=>this.transportFailure(e.message||'Project worker unavailable');
    w.onmessageerror=()=>this.transportFailure('Project worker message failed');
   }
  }catch(e){return Promise.reject(e);}
  const id=++this.seq;
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>this.transportFailure('Project storage worker timed out'),policy?.projectTimeoutMs??this.timeoutMs);
   pending.set(id,{resolve,reject,timer});
   try{this[slot].postMessage({...payload,type,id});}catch(e){this.transportFailure(e.message);}
  });
 }
 transportFailure(reason){
  const slot='worker',pending=this.pending;
  this[slot]?.terminate();this[slot]=null;
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error(reason));}
  pending.clear();
 }
 sync(state){
  if(this.closed||!state?.model)return;
  if(this.latest?.model===state.model&&this.latest?.selection===state.selection&&this.latest?.history===state.history)return;
  this.latest=createProject(state,this.name);
  this.status({state:'pending'});this.failed=false;this.schedule();
 }
 schedule(){
  if(this.closed||this.flight||this.timer!==null||this.saved===this.latest)return;
  if(!this.deferWrites){this.pump();return;}
  this.timer=setTimeout(()=>{this.timer=null;this.pump();},this.settings?.get().recoveryDelayMs??50);
 }
 async persistRevision(message){
  const policy=this.settings?.get(),limit=policy?.recoveryBatchRecords??8192,meshLimit=policy?.recoveryMeshChunkValues??32768;
  if(recoveryTransferCount(message.changes)<=limit&&!meshTransferRequired(message.changes,meshLimit))return this.request('persist',message);
  const {changes,...header}=message,transferId=uid();
  try{
   await this.request('persistBegin',{transferId,header:{...header,changeCount:changes.length}});
   for(const packet of recoveryTransferPackets(changes,limit,meshLimit)){
    if(this.closed||this.projectId!==message.projectId)throw Error('Recovery snapshot changed during transfer');
    await this.request('persistPacket',{transferId,packet});
   }
   return await this.request('persistCommit',{transferId});
  }catch(e){try{if(!this.closed&&this.worker)await this.request('persistCancel',{transferId});}catch{}throw e;}
 }
 async pump(){
  if(this.closed||this.flight||this.failed||!this.latest||this.saved===this.latest)return;
  this.flight=true;
  let target=this.latest;const projectId=this.projectId,baseRevision=this.ack,saved=this.saved;
  try{
   const persist=async()=>{
    // Capture the newest immutable snapshot only once the background lease is
    // available. Encoding while waiting for a lease defeats admission control.
    if(this.closed||this.projectId!==projectId)return null;
    target=this.latest;
    const delta=projectChangeSet(saved?.model,target.model,{compact:true}),history=historyChangeSet(saved?.history,target.history,{compact:true});
    return this.persistRevision({projectId,baseRevision,revision:baseRevision+1,name:target.name,selection:target.selection,...delta,changes:[...delta.changes,...history.changes],historyManifest:history.manifest,recoveryLineage:this.lineage});
   };
   const result=this.scheduler?await new Promise((resolve,reject)=>{this.rejectLease=reject;this.cancelLease=this.scheduler.acquire({priority:5,background:true,idlePreferred:true,service:'project-recovery'},release=>{this.rejectLease=null;persist().then(resolve,reject).finally(release);});}):await persist();
   if(result&&this.projectId===projectId){this.ack=result.revision;this.saved=target;this.status({state:this.latest===target?'saved':'pending',revision:this.ack,updatedAt:result.updatedAt});}
  }catch(e){
   if(!this.closed&&this.projectId===projectId){
    // Unknown outcome: never replay to the same revision. New recovery copy
    // includes all current records and cannot overwrite the previous project.
    const conflict=/Project revision changed in another session/.test(e.message);
    this.lineage={parentProjectId:projectId,parentRevision:baseRevision,sessionId:this.sessionId,reason:conflict?'concurrent-edit':'uncertain-write'};
    this.projectId=uid();this.ack=0;this.saved=null;this.failed=!conflict;
    this.recoveryWarning=conflict?'Another session changed this recovery. Your edits are being saved as a separate copy.':'Recovery write not confirmed; next recovery will use a separate copy.';
    this.status({state:'warning',message:e.message});
    // Known revision conflicts cannot have written this transaction. Persist
    // the newest immutable snapshot immediately to its independent recovery.
    // Other storage failures remain advisory; explicit Save remains available.
   }
  }finally{this.flight=false;this.cancelLease=null;this.rejectLease=null;if(!this.failed&&!this.closed)this.schedule();}
 }
 retry(){this.failed=false;this.schedule();}
 async export(kind,snapshot,{onTiming,signal}={}){try{return await this.ioPool.run('export',{kind,snapshot},[],{onTiming,signal});}catch(e){if(this.closed||e.name==='AbortError'||signal?.aborted)throw e;const {serializeEngineeringExport}=await import('../../formats/engineering/export-snapshot.js');if(signal?.aborted)throw new DOMException('Engineering file operation cancelled','AbortError');return {...serializeEngineeringExport(kind,snapshot),transport:'local',transportError:e.message};}}
 // Transferable bytes are the file-publication path; the text API remains for parsers.
 async exportFile(kind,snapshot,{onTiming,signal,parts=false}={}){const timeoutMs=kind==='uxml'?(this.settings?.get()?.nativeUxmlTimeoutMs??Math.max(this.timeoutMs,RUNTIME_SETTINGS.nativeUxmlTimeoutMs.initial)):undefined;try{return await this.ioPool.run('exportFile',{kind,snapshot,parts,chunkBlocks:this.settings?.get().nativePcfChunkBlocks??RUNTIME_SETTINGS.nativePcfChunkBlocks.initial},[],{onTiming,signal,timeoutMs});}catch(e){if(this.closed||e.name==='AbortError'||signal?.aborted)throw e;if(kind==='uxml'){const {serializeEngineeringUxmlFile}=await import('../../formats/engineering/export-uxml.js');if(signal?.aborted)throw new DOMException('Engineering file operation cancelled','AbortError');const result=serializeEngineeringUxmlFile(snapshot);return {...result,transport:'local',transportError:e.message,warning:result.warning+'; file worker unavailable: '+e.message};}if(kind==='pcf'){const {serializeEngineeringPcfFile}=await import('../../formats/engineering/export-pcf.js');if(signal?.aborted)throw new DOMException('Engineering file operation cancelled','AbortError');const result=serializeEngineeringPcfFile(snapshot,this.settings?.get().nativePcfChunkBlocks??RUNTIME_SETTINGS.nativePcfChunkBlocks.initial,{parts});return {...result,transport:'local',transportError:e.message,warning:result.warning+'; file worker unavailable: '+e.message};}const {serializeEngineeringExport}=await import('../../formats/engineering/export-snapshot.js');if(signal?.aborted)throw new DOMException('Engineering file operation cancelled','AbortError');const {text,...metadata}=serializeEngineeringExport(kind,snapshot);return {...metadata,bytes:new TextEncoder().encode(text).buffer,transport:'local',transportError:e.message,warning:metadata.warning+'; file worker unavailable, encoded locally: '+e.message};}}

 // Transfer an owned copy, keeping the caller's original bytes for a
 // warning-bearing local retry if the file worker is unavailable.
 async embedGlb(buffer,state){
  const options={compact:(this.settings?.get().compactPortableProjects??1)===1},copy=buffer.slice(0);
  try{return {buffer:await this.ioPool.run('embedGlb',{buffer:copy,state,options},[copy])};}
  catch(e){const {embedEngineeringProject}=await import('../../formats/gltf/engineering-glb-project.js');return {buffer:embedEngineeringProject(buffer,state,options),warning:'GLB file worker unavailable; editable metadata encoded locally: '+e.message};}
 }
 async readGlb(buffer){
  const copy=buffer.slice(0);
  try{return await this.ioPool.run('readGlb',{buffer:copy},[copy]);}
  catch(e){const {readEngineeringProject}=await import('../../formats/gltf/engineering-glb-project.js'),result=readEngineeringProject(buffer);if(result)result.warnings.push('GLB file worker unavailable; editable metadata read locally: '+e.message);return result;}
 }
 // Reads are idempotent and isolated from the revision-owning write worker.
 // Only transport failures retry. Missing/corrupt records are not hidden.
 async readRecovery(type,payload={},options={}){
  const retries=this.settings?.get().projectReadRetries??RUNTIME_SETTINGS.projectReadRetries.initial;
  for(let attempt=0;;attempt++){
   try{return await this.readPool.run(type,{...payload,readOnly:true},[],{...options,onProgress:progress=>options.onProgress?.({...progress,attempt}),onTiming:timing=>options.onTiming?.({...timing,attempt})});}
   catch(e){if(this.closed||options.signal?.aborted||!e.engineeringTransport||attempt>=retries)throw e;options.onRetry?.({attempt:attempt+1,reason:e.message,type});}
  }
 }
 list(options){return this.readRecovery('list',{},options);}
 load(projectId,options){return this.readRecovery('load',{projectId},options);}
 async parse(text){try{return await this.request('parse',{text});}catch{return parseProject(text);}}
 async serialize(state){
  const project=createProject(state,this.name);
  const options={compact:(this.settings?.get().compactPortableProjects??1)===1};
  try{return await this.request('serialize',{project,options});}
  catch{return serializeProject(project,options);}
 }
 fork(name='Piping project',parent=null){this.projectId=uid();this.name=name;this.ack=0;this.saved=null;this.latest=null;this.failed=false;this.recoveryWarning=null;this.lineage=parent?{parentProjectId:parent.projectId,parentRevision:parent.revision,sessionId:this.sessionId,reason:'restore-copy'}:null;}
 resume({project,recovery}){if(!recovery?.projectId||!Number.isSafeInteger(recovery.revision))throw Error('Saved recovery identity missing');this.projectId=recovery.projectId;this.name=project.name;this.ack=recovery.revision;this.saved=project;this.latest=project;this.failed=false;this.recoveryWarning=null;this.lineage=recovery.lineage??null;}
 dispose(){this.closed=true;clearTimeout(this.timer);this.cancelLease?.();this.rejectLease?.(Error('Project client closed'));this.transportFailure('Project client closed');this.ioPool.dispose();this.readPool.dispose();}
}
