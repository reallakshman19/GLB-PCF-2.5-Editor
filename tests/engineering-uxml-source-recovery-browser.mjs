// Actual Chromium IndexedDB + production worker. Three independent durable
// source ownership journeys: save/resume, old format migration, source removal.
export async function runUxmlSourceRecovery(page){
 return page.evaluate(async()=>{
  const {createRouteEngine}=await import('/editor/route-engine.js'),{EngineeringProjectClient}=await import('/runtime/engineering/project-client.js'),{openProjectDb,persistProjectDelta}=await import('/runtime/engineering/project-db.js'),{projectChangeSet}=await import('/core/engineering/project-format.js'),{createRuntimeSettings}=await import('/core/engineering/runtime-settings.js');
  const {cegToUxmlXml,uxmlToCeg}=await import('/formats/uxml/ceg-uxml-bridge.js'),{hydrateEditableUxml}=await import('/formats/uxml/editable-uxml-import.js'),{serializeEngineeringUxmlFile}=await import('/formats/engineering/export-uxml.js');
  const assert=(v,m)=>{if(!v)throw Error(m);},settings=createRuntimeSettings();settings.update({recoveryBatchRecords:100});
  const fixture=await (await fetch('/tests/fixtures/phase08-editor-native-ceg.json')).json();
  const source=hydrateEditableUxml(uxmlToCeg(cegToUxmlXml(fixture),{skipCatalogueEnrichment:true}),'uxml-recovery').project;
  const engine=createRouteEngine({liveAuthority:{settings}}),client=new EngineeringProjectClient({settings,timeoutMs:120000}),db=await openProjectDb(),rows=[];
  const wait=async n=>{const until=performance.now()+120000;while(client.ack<n&&performance.now()<until){if(client.failed)throw Error(client.recoveryWarning||'Recovery failed');await new Promise(r=>setTimeout(r,20));}assert(client.ack===n,'Missing recovery revision '+n);};
  const get=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  const inspect=async id=>{const t=db.transaction(['projects','records'],'readonly'),[meta,records]=await Promise.all([get(t.objectStore('projects').get(id)),get(t.objectStore('records').index('project').getAll(id))]);return {meta,records:records.filter(r=>r.kind==='uxml-source')};};
  const ordered=v=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])])):v;
  const equal=(a,b)=>JSON.stringify(ordered(a))===JSON.stringify(ordered(b));
  try{
   engine.replaceProject(source);client.sync(engine.getState());await wait(1);const first=await inspect(client.projectId),initial=await client.load(client.projectId);
   assert(first.records.length>1&&!first.meta.extra.uxmlSource,'Source not separately stored');assert(equal(initial.project.model.uxmlSource,source.model.uxmlSource),'Source changed after recovery');
   client.resume(initial);engine.replaceProject(initial.project,{takeUxmlSourceOwnership:true});
   const route=engine.getRoutes()[0];await engine.executeAsync({type:'SET_ENGINEERING_PROPERTY',payload:{routeId:route.id,segmentId:route.segments[0].id,key:'isonote',value:'RECOVERED'}});
   client.sync(engine.getState());await wait(2);const second=await inspect(client.projectId),restored=await client.load(client.projectId);
   assert(equal(first.records,second.records),'Local edit rewrote immutable source');assert(equal(restored.project.model.uxmlSource,source.model.uxmlSource),'Source identity lost');
   const xml=await serializeEngineeringUxmlFile({model:restored.project.model}).blob.text(),doc=new DOMParser().parseFromString(xml,'application/xml'),items=[...doc.querySelectorAll('Components > Item')].map(n=>JSON.parse(n.getAttribute('data')));
   assert(items.some(c=>c.id==='P1'&&c.derived.engineeringAttributes.ISONOTE==='RECOVERED'),'Recovered export identity/edit lost');rows.push({journey:'save/resume/edit',revision:2,sourceRecords:second.records.length});
   // Legacy metadata-only source as written by the previous actual storage contract.
   const oldId=crypto.randomUUID(),delta=projectChangeSet(undefined,source.model);
   await persistProjectDelta(db,{projectId:oldId,baseRevision:0,revision:1,name:source.name,selection:source.selection,order:delta.order,extra:{...delta.extra,uxmlSource:source.model.uxmlSource},changes:delta.changes.filter(c=>c.kind!=='uxml-source')});
   const legacy=await client.load(oldId);assert(equal(legacy.project.model.uxmlSource,source.model.uxmlSource),'Legacy source unreadable');
   client.resume(legacy);engine.replaceProject(legacy.project,{takeUxmlSourceOwnership:true});const r=engine.getRoutes()[0];await engine.executeAsync({type:'SET_ENGINEERING_PROPERTY',payload:{routeId:r.id,segmentId:r.segments[0].id,key:'isonote',value:'MIGRATED'}});
   client.sync(engine.getState());await wait(2);const migrated=await inspect(oldId),m=await client.load(oldId);assert(migrated.records.length>1&&!migrated.meta.extra.uxmlSource&&equal(m.project.model.uxmlSource,source.model.uxmlSource),'Legacy migration lost source');rows.push({journey:'legacy migration',revision:2,sourceRecords:migrated.records.length});
   engine.replaceProject({model:{routes:[],components:[],guides:[],connections:[]},selection:{ids:[]}});client.sync(engine.getState());await wait(3);const removed=await inspect(oldId),empty=await client.load(oldId);assert(removed.records.length===0&&!empty.project.model.uxmlSource,'Deleted source retained');rows.push({journey:'source removal',revision:3,sourceRecords:0});
   return rows;
  }finally{client.dispose();engine.dispose();db.close();}
 });
}
