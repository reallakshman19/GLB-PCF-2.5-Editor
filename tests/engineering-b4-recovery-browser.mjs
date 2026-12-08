// Two actual browser tabs share IndexedDB, not a simulated storage adapter.
export async function runConcurrentRecovery(context,address){
 const a=await context.newPage(),b=await context.newPage();
 const setup=async page=>{
  await page.goto(address);
  await page.evaluate(async()=>{
   const {EngineeringProjectClient}=await import('/runtime/engineering/project-client.js'),{createRouteEngine}=await import('/editor/route-engine.js');
   const {createRuntimeSettings}=await import('/core/engineering/runtime-settings.js');const settings=createRuntimeSettings();settings.update({recoveryBatchRecords:100});
   const statuses=[],engine=createRouteEngine(),client=new EngineeringProjectClient({settings,onStatus:s=>statuses.push(s)});
   const wait=async predicate=>{const until=performance.now()+20000;while(performance.now()<until){if(predicate())return;await new Promise(r=>setTimeout(r,10));}throw Error('Recovery status timeout '+JSON.stringify(statuses.slice(-5)));};
   window.session={engine,client,statuses,wait};
  });
 };
 try{
  await setup(a);await setup(b);
  const first=await a.evaluate(async()=>{const {engine,client,wait}=window.session,id=engine.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{size:'100'});client.sync(engine.getState());await wait(()=>client.ack===1);return {id,projectId:client.projectId};});
  await b.evaluate(async({projectId})=>{const {engine,client}=window.session,loaded=await client.load(projectId);client.resume(loaded);engine.replaceProject(loaded.project);},first);
  await a.evaluate(async()=>{const {engine,client,wait}=window.session,r=engine.getActiveRoute();await engine.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:r.id,nodeId:r.nodes[1].id,dz:100}}]);client.sync(engine.getState());await wait(()=>client.ack===2);});
  const fork=await b.evaluate(async({projectId})=>{const {engine,client,wait,statuses}=window.session,r=engine.getActiveRoute();await engine.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:r.id,nodeId:r.nodes[1].id,dz:250}}]);client.sync(engine.getState());await wait(()=>client.projectId!==projectId&&client.ack===1);const saved=await client.load(client.projectId);return {forkId:client.projectId,warning:statuses.some(s=>s.recoveryWarning),lineage:saved.recovery.lineage,z:saved.project.model.routes[0].nodes[1].z,history:saved.project.history.undoStack.length};},first);
  const original=await a.evaluate(async({projectId})=>{const saved=await window.session.client.load(projectId);return {z:saved.project.model.routes[0].nodes[1].z,revision:saved.recovery.revision};},first);
  if(original.z!==100||original.revision!==2||fork.z!==250||!fork.warning||fork.lineage.parentProjectId!==first.projectId||fork.lineage.parentRevision!==1||fork.history<1)throw Error('Concurrent recovery lost data '+JSON.stringify({original,fork}));
  const streamed=await a.evaluate(async()=>{const {engine,client,wait}=window.session;client.fork('streamed-recovery');const id='streamed-route',nodes=Array.from({length:251},(_,i)=>({id:'n'+i,x:i*100,y:0,z:0})),segments=Array.from({length:250},(_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'}));engine.replaceProject({model:{routes:[{id,nodes,segments,engineering:[],spec:{size:'100'}}],components:[],guides:[]},selection:{activeRouteId:id,ids:[]}});client.sync(engine.getState());await wait(()=>client.ack===1);const saved=await client.load(client.projectId);if(saved.project.model.routes[0].segments.length!==250||saved.project.model.routes[0].nodes[250].x!==25000)throw Error('Streamed recovery mismatch');return {revision:saved.recovery.revision,nodes:saved.project.model.routes[0].nodes.length,segments:saved.project.model.routes[0].segments.length};});
  return {original,fork,streamed};
 }finally{for(const page of [a,b]){await page.evaluate(()=>{window.session?.client.dispose();window.session?.engine.dispose();}).catch(()=>{});await page.close();}}
}

export async function runMeshAssetRecovery(page){
 return page.evaluate(async()=>{
  const {EngineeringProjectClient}=await import('/runtime/engineering/project-client.js'),{createRouteEngine}=await import('/editor/route-engine.js'),{openProjectDb,persistProjectDelta}=await import('/runtime/engineering/project-db.js'),{createRuntimeSettings}=await import('/core/engineering/runtime-settings.js');
  const settings=createRuntimeSettings();settings.update({recoveryMeshChunkValues:128});const e=createRouteEngine(),client=new EngineeringProjectClient({settings}),m={version:1,operation:'union',operands:['a','b'],positionsMm:[],indices:[],basis:'asset fixture'};
  for(let i=0;i<30;i++){const x=i*300,k=i*4;m.positionsMm.push(x,0,0,x+100,0,0,x,100,0,x,0,100);m.indices.push(...[0,2,1,0,1,3,1,2,3,0,3,2].map(j=>j+k));}
  const c={id:'asset-solid',type:'DERIVED-SOLID',geometry:{origin:{x:0,y:0,z:0},solidMesh:m},attributes:{}};
  const equalMesh=(a,b)=>['version','operation','basis','operands','positionsMm','indices'].every(k=>JSON.stringify(a[k])===JSON.stringify(b[k]));
  const wait=async n=>{const until=performance.now()+20000;while(client.ack<n&&performance.now()<until)await new Promise(r=>setTimeout(r,10));if(client.ack!==n)throw Error('Mesh asset recovery revision mismatch');};
  const db=await openProjectDb();
  async function inspect(){const t=db.transaction(['projects','assets'],'readonly'),get=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});const [meta,all]=await Promise.all([get(t.objectStore('projects').get(client.projectId)),get(t.objectStore('assets').getAll())]);return {counts:Object.values(meta.meshAssetCounts),assets:all.filter(a=>a.projectId===client.projectId&&a.id.startsWith('mesh-sha256-')).length};}
  try{
   await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[c]}});client.sync(e.getState());await wait(1);const first=await inspect();if(first.assets!==1||first.counts[0]!==2)throw Error('Mesh asset ownership mismatch '+JSON.stringify(first));
   const readHistory=db.transaction('records','readonly'),read=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}),stored=await read(readHistory.objectStore('records').index('project').getAll(client.projectId)),audit=stored.find(r=>r.kind==='history').value.command.payload.components[0].geometry.solidMesh;if(audit.positionsMm||!audit.meshAssetId)throw Error('Historical command duplicates binary mesh');
   await e.undoAsync();client.sync(e.getState());await wait(2);const undo=await inspect();if(undo.assets!==1||undo.counts[0]!==1)throw Error('History asset lost');
   const saved=await client.load(client.projectId);e.replaceProject(saved.project);if(!await e.redoAsync()||!equalMesh(e.getInlineComponents()[0].geometry.solidMesh,m))throw Error('Recovered mesh redo mismatch');
   client.sync(e.getState());await wait(3);const redo=await inspect();if(redo.assets!==1||redo.counts[0]!==2)throw Error('Redo duplicates mesh asset');
   const transaction=db.transaction('assets','readwrite'),store=transaction.objectStore('assets'),get=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}),all=await get(store.getAll()),asset=all.find(a=>a.projectId===client.projectId&&a.id.startsWith('mesh-sha256-')),original=asset.bytes.slice(0);new Uint8Array(asset.bytes)[10]^=1;store.put(asset);await new Promise((resolve,reject)=>{transaction.oncomplete=resolve;transaction.onerror=()=>reject(transaction.error);});
   const damaged=await client.load(client.projectId);if(!damaged.warnings.some(w=>w.includes('corrupt mesh asset'))||damaged.project.model.components.length!==1||damaged.project.history)throw Error('Corrupt asset recovery did not preserve component provenance');
   const repair=db.transaction('assets','readwrite');repair.objectStore('assets').put({...asset,bytes:original});await new Promise((resolve,reject)=>{repair.oncomplete=resolve;repair.onerror=()=>reject(repair.error);});
   let conflict=false;try{await persistProjectDelta(db,{projectId:client.projectId,baseRevision:1,revision:2,changes:[{kind:'components',id:'asset-solid',value:null}]});}catch(e){conflict=/another session/.test(e.message);}if(!conflict||(await inspect()).assets!==1)throw Error('Stale asset transaction affected acknowledged recovery');
   e.replaceProject({model:{routes:[],components:[],guides:[]},selection:{ids:[]}});client.sync(e.getState());await wait(4);const removed=await inspect();if(removed.assets!==0||removed.counts.length)throw Error('Unowned asset retained');
   // Real history-only damage: a deleted mesh remains owned only by the
   // historical stack, while another live mesh must survive recovery.
   client.fork('history-only-corruption');
   await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[c]}});
   await e.executeAsync({type:'DELETE_COMPONENT',payload:{id:c.id}});
   const different={...c,id:'current-mesh',geometry:{...c.geometry,solidMesh:{...m,positionsMm:m.positionsMm.map(v=>v*2)}}};
   await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[different]}});client.sync(e.getState());await wait(1);
   const portable=await client.serialize(e.getState()),portableRaw=JSON.parse(portable),round=await client.parse(portable);if(portableRaw.version!==2||portableRaw.meshAssets.length!==2||!equalMesh(round.project.model.components[0].geometry.solidMesh,different.geometry.solidMesh))throw Error('Compact portable worker roundtrip failed');
   const prior=await inspect();if(prior.assets!==2)throw Error('History-only asset fixture incomplete');
   const tr=db.transaction(['records','assets'],'readwrite'),live=await get(tr.objectStore('records').get([client.projectId,'components',different.id])),allAssets=await get(tr.objectStore('assets').getAll()),historyAsset=allAssets.find(a=>a.projectId===client.projectId&&a.id.startsWith('mesh-sha256-')&&!live.assetIds.includes(a.id));
   new Uint8Array(historyAsset.bytes)[10]^=1;tr.objectStore('assets').put(historyAsset);await new Promise((resolve,reject)=>{tr.oncomplete=resolve;tr.onerror=()=>reject(tr.error);});
   const recovered=await client.load(client.projectId);if(recovered.project.history||!equalMesh(recovered.project.model.components[0].geometry.solidMesh,different.geometry.solidMesh))throw Error('History-only corruption changed live mesh');
   client.resume(recovered);e.replaceProject(recovered.project);client.sync(e.getState());await wait(2);
   const pruned=await inspect();if(pruned.assets!==1||pruned.counts[0]!==1)throw Error('Dropped history still owns mesh asset '+JSON.stringify(pruned));
   return {first,undo,redo,removed,vertices:m.positionsMm.length/3,indices:m.indices.length,corruptionWarning:true,staleWritePreserved:true,historyOnlyCorruption:{prior,pruned}};
  }finally{db.close();e.dispose();client.dispose();}
 });
}
