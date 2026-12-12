import {uxmlSourceChanges,UXML_SOURCE_KIND} from '../../core/engineering/uxml-recovery-records.js';
import {packMeshChanges,hydrateMeshRecords} from '../../core/engineering/project-mesh-assets.js';
import {glbReferenceBytes,binaryGlbReference} from '../../core/engineering/glb-reference.js';
import {applyRouteRecordDelta} from '../../core/engineering/route-record-delta.js';
import {assembleProject} from '../../core/engineering/project-format.js';
const DB='engineering-2.5d-projects-v1';
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
const done=t=>new Promise((resolve,reject)=>{t.oncomplete=()=>resolve();t.onabort=t.onerror=()=>reject(t.error||Error('Project storage transaction failed'));});
export async function openProjectDb(factory=globalThis.indexedDB){
 if(!factory)throw Error('Browser project storage unavailable');
 const request=factory.open(DB,2);
 request.onupgradeneeded=event=>{
  const db=request.result;
  if(event.oldVersion<1){db.createObjectStore('projects',{keyPath:'id'});const records=db.createObjectStore('records',{keyPath:['projectId','kind','id']});records.createIndex('project','projectId');db.createObjectStore('journal',{keyPath:['projectId','revision']});}
  if(event.oldVersion<2)db.createObjectStore('assets',{keyPath:['projectId','id']});
 };
 const db=await new Promise((resolve,reject)=>{let rejected=false;request.onsuccess=()=>{if(rejected)request.result.close();else resolve(request.result);};request.onerror=()=>reject(request.error);request.onblocked=()=>{rejected=true;reject(Error('Project database upgrade is blocked by another open connection'));};});db.onversionchange=()=>db.close();return db;
}
// Acknowledgement means all changed records, metadata and journal entry
// committed atomically. Per-project revision rejects conflicting writers.
export async function persistProjectDelta(db,message){
 const packed=await packMeshChanges(message.changes);
 const t=db.transaction(['projects','records','journal','assets'],'readwrite'),completion=done(t);
 // prevent early rejection becoming an unhandled promise before the request settles
 completion.catch(()=>{});
 try{
  const metaStore=t.objectStore('projects'),recordStore=t.objectStore('records'),journal=t.objectStore('journal'),assets=t.objectStore('assets');
  const previous=await req(metaStore.get(message.projectId));
  if((previous?.revision||0)!==message.baseRevision)throw Error('Project revision changed in another session');
  if(message.revision<=message.baseRevision)throw Error('Invalid project revision');
  const changes=packed.changes.slice();
  if(previous?.extra?.uxmlSource&&!changes.some(c=>c.kind===UXML_SOURCE_KIND))for(const change of uxmlSourceChanges(undefined,previous.extra.uxmlSource))changes.push(change);
  // A recovered project can intentionally omit an unreadable history stack.
  // The previous durable manifest, not the client's incomplete baseline,
  // owns its old records. Remove dropped owners in the same transaction.
  if(Object.hasOwn(message,'historyManifest')){
   const ids=manifest=>[...(Array.isArray(manifest?.undo)?manifest.undo:[]),...(Array.isArray(manifest?.redo)?manifest.redo:[])];
   const wanted=new Set(ids(message.historyManifest)),explicit=new Set(changes.filter(c=>c.kind==='history').map(c=>c.id));
   for(const id of new Set(ids(previous?.historyManifest)))if(!wanted.has(id)&&!explicit.has(id))changes.push({kind:'history',id,value:null});
  }
  const assetCounts=new Map(Object.entries(previous?.meshAssetCounts||{}));
  for(const c of changes){
   if(c.kind==='components'||c.kind==='history'){
    const old=previous&&assetCounts.size?await req(recordStore.get([message.projectId,c.kind,c.id])):null;
    for(const id of old?.assetIds||[])assetCounts.set(id,(assetCounts.get(id)||0)-1);
    for(const id of c.assetIds||[])assetCounts.set(id,(assetCounts.get(id)||0)+1);
   }
   if(c.kind==='reference'&&c.id==='source'){
    const assetId='source-glb';
    if(c.value?.kind==='glb'){
     const bytes=glbReferenceBytes(c.value);assets.put({projectId:message.projectId,id:assetId,name:c.value.name,bytes:bytes.buffer});
     recordStore.put({projectId:message.projectId,kind:'reference',id:'source',value:{kind:'glb',name:c.value.name,assetId,byteLength:bytes.byteLength}});
    }else{assets.delete([message.projectId,assetId]);if(c.value===null)recordStore.delete([message.projectId,c.kind,c.id]);else recordStore.put({projectId:message.projectId,...c});}
   }else if(c.routeDelta){
    if(c.kind!=='routes')throw Error('Invalid recovery route delta');
    const old=await req(recordStore.get([message.projectId,c.kind,c.id]));
    if(!old?.value)throw Error('Missing recovery base route');
    recordStore.put({projectId:message.projectId,kind:c.kind,id:c.id,value:applyRouteRecordDelta(old.value,c.routeDelta)});
   }else if(c.value===null)recordStore.delete([message.projectId,c.kind,c.id]);
   else recordStore.put({projectId:message.projectId,...c});
  }
  for(const [id,count] of assetCounts){if(count<=0){assets.delete([message.projectId,id]);assetCounts.delete(id);}else if(!(previous?.meshAssetCounts?.[id]>0)){const bytes=packed.assets.get(id);if(!bytes)throw Error('Missing new mesh asset');assets.put({projectId:message.projectId,id,bytes});}}
  const meta={meshAssetCounts:Object.fromEntries(assetCounts),id:message.projectId,revision:message.revision,name:message.name,order:message.order,extra:message.extra,selection:message.selection,historyManifest:message.historyManifest,recoveryLineage:message.recoveryLineage??previous?.recoveryLineage??null,updatedAt:Date.now()};
  metaStore.put(meta);
  journal.put({projectId:message.projectId,revision:message.revision,baseRevision:message.baseRevision,at:meta.updatedAt,changes:changes.map(({kind,id,value})=>({kind,id,removed:value===null}))});
  const prune=message.revision-200;if(prune>0)journal.delete(IDBKeyRange.bound([message.projectId,0],[message.projectId,prune]));
  await completion;return {revision:meta.revision,updatedAt:meta.updatedAt};
 }catch(e){try{t.abort();}catch{}await completion.catch(()=>{});throw e;}
}
export async function listProjects(db){
 const t=db.transaction('projects','readonly'),completion=done(t);completion.catch(()=>{});
 const rows=await req(t.objectStore('projects').getAll());await completion;
 return rows.map(({id,name,revision,updatedAt,recoveryLineage})=>({id,name,revision,updatedAt,recoveryLineage:recoveryLineage??null})).sort((a,b)=>b.updatedAt-a.updatedAt);
}
export async function loadProject(db,id,onProgress=()=>{}){
 const started=performance.now(),progress=(phase,details={})=>onProgress({phase,elapsedMs:performance.now()-started,...details});
 progress('snapshot-read');
 const t=db.transaction(['projects','records','assets'],'readonly'),completion=done(t);completion.catch(()=>{});
 // Schedule dependent asset reads as soon as metadata resolves, without
 // awaiting source/history getAll. Preserve the single snapshot transaction.
 const assets=t.objectStore('assets'),metaRead=req(t.objectStore('projects').get(id)),recordsRead=req(t.objectStore('records').index('project').getAll(id)),referenceRead=req(assets.get([id,'source-glb']));
 const meshRead=metaRead.then(meta=>Promise.all(Object.keys(meta?.meshAssetCounts||{}).map(key=>req(assets.get([id,key])))));
 const [meta,rawRecords,asset,meshAssets]=await Promise.all([metaRead,recordsRead,referenceRead,meshRead]);await completion;
 if(!meta)throw Error('Saved engineering project not found');
 progress('asset-hydration',{revision:meta.revision,recordCount:rawRecords.length,meshAssets:meshAssets.length});
 const hydrated=await hydrateMeshRecords(rawRecords,meshAssets.filter(Boolean)),records=hydrated.records;
 const reference=records.find(r=>r.kind==='reference'&&r.id==='source');let warning;
 if(reference?.value?.assetId){try{if(!asset?.bytes||asset.bytes.byteLength!==reference.value.byteLength)throw Error('Missing or incomplete binary reference asset');reference.value=binaryGlbReference(reference.value.name,asset.bytes);}catch(e){reference.value=null;warning='GLB reference unavailable; authored project retained: '+e.message;}}
 progress('model-assembly',{revision:meta.revision,recordCount:records.length});
 const result=assembleProject(meta,records);if(warning)result.warnings.push(warning);result.warnings.push(...hydrated.warnings);return {...result,recovery:{projectId:meta.id,revision:meta.revision,lineage:meta.recoveryLineage??null}};
}
