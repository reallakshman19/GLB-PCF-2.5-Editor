import {applyRouteRecordDelta} from '../../core/engineering/route-record-delta.js';
import {assembleProject} from '../../core/engineering/project-format.js';
const DB='engineering-2.5d-projects-v1';
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
const done=t=>new Promise((resolve,reject)=>{t.oncomplete=()=>resolve();t.onabort=t.onerror=()=>reject(t.error||Error('Project storage transaction failed'));});
export async function openProjectDb(factory=globalThis.indexedDB){
 if(!factory)throw Error('Browser project storage unavailable');
 const request=factory.open(DB,1);
 request.onupgradeneeded=()=>{
  const db=request.result;
  db.createObjectStore('projects',{keyPath:'id'});
  const records=db.createObjectStore('records',{keyPath:['projectId','kind','id']});records.createIndex('project','projectId');
  db.createObjectStore('journal',{keyPath:['projectId','revision']});
 };
 return req(request);
}
// Acknowledgement means all changed records, metadata and journal entry
// committed atomically. Per-project revision rejects conflicting writers.
export async function persistProjectDelta(db,message){
 const t=db.transaction(['projects','records','journal'],'readwrite'),completion=done(t);
 // prevent early rejection becoming an unhandled promise before the request settles
 completion.catch(()=>{});
 try{
  const metaStore=t.objectStore('projects'),recordStore=t.objectStore('records'),journal=t.objectStore('journal');
  const previous=await req(metaStore.get(message.projectId));
  if((previous?.revision||0)!==message.baseRevision)throw Error('Project revision changed in another session');
  if(message.revision<=message.baseRevision)throw Error('Invalid project revision');
  for(const c of message.changes){
   if(c.routeDelta){
    if(c.kind!=='routes')throw Error('Invalid recovery route delta');
    const old=await req(recordStore.get([message.projectId,c.kind,c.id]));
    if(!old?.value)throw Error('Missing recovery base route');
    recordStore.put({projectId:message.projectId,kind:c.kind,id:c.id,value:applyRouteRecordDelta(old.value,c.routeDelta)});
   }else if(c.value===null)recordStore.delete([message.projectId,c.kind,c.id]);
   else recordStore.put({projectId:message.projectId,...c});
  }
  const meta={id:message.projectId,revision:message.revision,name:message.name,order:message.order,extra:message.extra,selection:message.selection,historyManifest:message.historyManifest,updatedAt:Date.now()};
  metaStore.put(meta);
  journal.put({projectId:message.projectId,revision:message.revision,baseRevision:message.baseRevision,at:meta.updatedAt,changes:message.changes.map(({kind,id,value})=>({kind,id,removed:value===null}))});
  const prune=message.revision-200;if(prune>0)journal.delete(IDBKeyRange.bound([message.projectId,0],[message.projectId,prune]));
  await completion;return {revision:meta.revision,updatedAt:meta.updatedAt};
 }catch(e){try{t.abort();}catch{}await completion.catch(()=>{});throw e;}
}
export async function listProjects(db){
 const t=db.transaction('projects','readonly'),completion=done(t);completion.catch(()=>{});
 const rows=await req(t.objectStore('projects').getAll());await completion;
 return rows.map(({id,name,revision,updatedAt})=>({id,name,revision,updatedAt})).sort((a,b)=>b.updatedAt-a.updatedAt);
}
export async function loadProject(db,id){
 const t=db.transaction(['projects','records'],'readonly'),completion=done(t);completion.catch(()=>{});
 const [meta,records]=await Promise.all([req(t.objectStore('projects').get(id)),req(t.objectStore('records').index('project').getAll(id))]);await completion;
 if(!meta)throw Error('Saved engineering project not found');
 return assembleProject(meta,records);
}
