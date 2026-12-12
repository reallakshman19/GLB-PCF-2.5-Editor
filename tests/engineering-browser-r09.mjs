import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,join,extname,relative,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const root=process.cwd(),deps=process.env.ENGINEERING_TEST_DEPS;
if(!deps)throw Error('ENGINEERING_TEST_DEPS required');
const {chromium}=await import(pathToFileURL(join(deps,'node_modules','playwright','index.mjs')).href);
const three=join(deps,'node_modules','three');
const productionHtml=await readFile(join(root,'index.html'),'utf8'),map=JSON.parse(productionHtml.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
map.imports.three='/__three/build/three.module.js';map.imports['three/addons/']='/__three/examples/jsm/';
const fullAppHtml=productionHtml.replace(/<script type="importmap">[\s\S]*?<\/script>/,'<script type="importmap">'+JSON.stringify(map)+'</script>');
const pageHtml='<!doctype html><html><head><meta charset="utf-8"><script type="importmap">'+JSON.stringify(map)+'</script></head><body><div id="canvas" style="position:relative;width:1000px;height:700px"></div></body></html>';
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/'||url.pathname==='/index.html'){res.setHeader('content-type','text/html');res.end(fullAppHtml);return;}
  if(url.pathname==='/__engineering-test'){res.setHeader('content-type','text/html');res.end(pageHtml);return;}
  const dep=url.pathname.startsWith('/__three/'),base=dep?three:root,name=decodeURIComponent(url.pathname.slice(dep?9:1)),file=resolve(base,name),rel=relative(base,file);
  if(rel.startsWith('..')||isAbsolute(rel))throw Error('Invalid path');
  const data=await readFile(file),mime={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.html':'text/html','.wasm':'application/wasm','.svg':'image/svg+xml'}[extname(file)]||'application/octet-stream';
  res.setHeader('content-type',mime);res.end(data);
 }catch{res.statusCode=404;res.end('Not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const address='http://127.0.0.1:'+server.address().port+'/__engineering-test';
console.log('R09_BROWSER_WORKSPACE '+root);
assert.match(root,/^D:\\/i,'Windows browser test must execute from D:');
let browser;
try{
 browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const context=await browser.newContext({viewport:{width:1100,height:800}});
 if(process.argv.includes('--three-edit-independent')){const {runIndependentThreeEdit}=await import('./three-edit-independent-browser.mjs');console.log('THREE_EDIT_INDEPENDENT '+JSON.stringify(await runIndependentThreeEdit(context,address)));await context.close();}else if(process.argv.includes('--three-edit-engineering')){const {runThreeEditEngineeringBrowser}=await import('./three-edit-engineering-browser.mjs');console.log('THREE_EDIT_ENGINEERING_BROWSER '+JSON.stringify(await runThreeEditEngineeringBrowser(context,address)));await context.close();}else if(process.argv.includes('--three-edit-scale')){const {runThreeEditScaleBrowser}=await import('./three-edit-scale-browser.mjs');console.log('THREE_EDIT_SCALE_BROWSER '+JSON.stringify(await runThreeEditScaleBrowser(context,address)));await context.close();}else if(process.argv.includes('--three-edit')){const {runThreeEditBrowser}=await import('./three-edit-browser.mjs');console.log('THREE_EDIT_BROWSER '+JSON.stringify(await runThreeEditBrowser(context,address)));await context.close();}else if(process.argv.includes('--engineering-css')){const {runEngineeringWorkspaceCss}=await import('./engineering-workspace-css-browser.mjs');const rows=await runEngineeringWorkspaceCss(context,address);console.log('ENGINEERING_WORKSPACE_CSS '+JSON.stringify(rows));await context.close();if(rows.some(r=>r.status==='FAIL'))process.exitCode=1;}else if(process.argv.includes('--uxml-toolbar')){const {runUxmlToolbarScale}=await import('./engineering-uxml-toolbar-scale.mjs');console.log('UXML_TOOLBAR_SCALE_SUMMARY '+JSON.stringify(await runUxmlToolbarScale(context,address)));await context.close();}else if(process.argv.includes('--uxml-journeys')){const {runUxmlJourneys}=await import('./engineering-uxml-journeys.mjs');const rows=await runUxmlJourneys(context,address);console.log('UXML_JOURNEY_SUMMARY '+JSON.stringify(rows));await context.close();if(rows.some(r=>r.status==='FAIL'))process.exitCode=1;}else if(process.argv.includes('--uxml-scale')){const {runUxmlInteractionScale}=await import('./engineering-uxml-interaction-scale.mjs');console.log('UXML_CANVAS_SCALE_SUMMARY '+JSON.stringify(await runUxmlInteractionScale(context,address)));await context.close();}else{
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(address);
 const result=await page.evaluate(async()=>{
  const {SceneRenderer}=await import('/js/renderer/scene-renderer.js');
  // Use the actual piping geometry and symbol modules, without loading the
  // unrelated DXF/PCF import UI in this renderer-focused fixture.
  const {buildMesh,buildLabel}=await import('/domains/piping/geometry-builder.js');
  const {buildSupportSymbol}=await import('/domains/piping/symbol-library.js');
  const domain={name:'piping',buildMesh,buildLabel,buildSymbol:c=>c.type==='SUPPORT'?buildSupportSymbol(c):null};
  const {createRouteEngine}=await import('/editor/route-engine.js');
  const {RouteGroupReconciler}=await import('/js/renderer/route-group-reconciler.js');
  const {toThree}=await import('/geometry/pipe-geometry.js');
  const {EngineeringProjectClient}=await import('/runtime/engineering/project-client.js');
  const profiles=[],renderer=new SceneRenderer(document.getElementById('canvas')),engine=createRouteEngine({liveAuthority:{},onProfile:p=>profiles.push(p)}),reconcile=new RouteGroupReconciler();
  function require(v,m){if(!v)throw Error(m);}
  const points=Array.from({length:1001},(_,i)=>({x:(i%100)*1000,y:Math.floor(i/100)*2000,z:0}));
  const rid=engine.createPolyline(points,{size:'150',schedule:'40'});
  const components=engine.getDerivedComponents(),pipes=components.filter(c=>c.type==='PIPE').length;
  renderer.applyVisualProfile('3d');
  const t0=performance.now();renderer.loadComponents(components,{...domain,name:'unbatched-test'},true);renderer.renderNow();
  const unbatched={ms:performance.now()-t0,calls:renderer._renderer.info.render.calls};
  const t1=performance.now();renderer.loadComponents(components,domain,true);renderer.renderNow();
  const batched={ms:performance.now()-t1,calls:renderer._renderer.info.render.calls,pages:renderer._pipeBatches.pages.size,pipes:renderer._pipeBatches.size,allocated:[...renderer._pipeBatches.pages].reduce((n,p)=>n+p.allocated,0)};
  require(batched.pipes===pipes,'Not all authored pipes batched');require(batched.calls<unbatched.calls,'Draw call count not reduced');
  renderer.setView('plan');renderer.renderNow();renderer._scene.updateMatrixWorld(true);renderer._camera.updateMatrixWorld(true);
  const target=components.find(c=>c.type==='PIPE'),v=toThree(target.geometry.origin),ndc=renderer.projectWorldToNdc(v.x,v.y,v.z),hit=renderer.pick(ndc.x,ndc.y);
  require(hit?.comp?.id===target.id,'Instance picking mismatch: '+hit?.comp?.id);renderer.highlight(hit.mesh);
  require(renderer._pipeBatches.selected.has(target.id),'Instance selection missing');
  reconcile.reset(engine.getState().model);const route=engine.getActiveRoute(),node=route.nodes[500];
  async function editOnce(n,dz){
   const start=performance.now();await engine.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:rid,nodeId:n,dx:0,dy:0,dz}}]);
   const committed=performance.now(),diff=reconcile.diff(engine.getState().model),projected=performance.now();
   renderer.reconcileComponents(diff,domain,{allComponents:engine.getDerivedComponents()});const reconciled=performance.now();renderer.renderNow();
   return {ms:performance.now()-start,transaction:profiles.at(-1),projectionMs:projected-committed,reconciliationMs:reconciled-projected,renderMs:performance.now()-reconciled,updated:diff.updated.length,added:diff.added.length,removed:diff.removedIds.length};
  }
  const edit=await editOnce(node.id,250);require(edit.updated>0&&edit.transaction.authority==='worker','Live worker pipe update missing');
  const warm=[];for(let i=0;i<7;i++)warm.push(await editOnce(node.id,i%2?250:-250));
  const views=[];
  for(const profile of ['draft2d','stick']){
   renderer.applyVisualProfile(profile);
   const comps=engine.getDerivedComponents(),t=performance.now();
   renderer.loadComponents(comps,{...domain,name:'unbatched-test'},true);renderer.renderNow();
   const old={ms:performance.now()-t,calls:renderer._renderer.info.render.calls},t1=performance.now();
   renderer.loadComponents(comps,domain,true);renderer.renderNow();
   const next={ms:performance.now()-t1,calls:renderer._renderer.info.render.calls,pages:renderer._pipeBatches.pages.size,pipes:renderer._pipeBatches.size};
   require(next.pipes===pipes&&next.calls<old.calls,profile+' batching mismatch');
   renderer.setView('plan');renderer.renderNow();renderer._scene.updateMatrixWorld(true);renderer._camera.updateMatrixWorld(true);
   const comp=comps.find(c=>c.type==='PIPE'),p=toThree(comp.geometry.origin),ndc=renderer.projectWorldToNdc(p.x,p.y,p.z),picked=renderer.pick(ndc.x,ndc.y);
   require(picked?.comp?.id===comp.id,profile+' picking mismatch '+picked?.comp?.id);renderer.highlight(picked.mesh);
   require(renderer._pipeBatches.selected.has(comp.id),profile+' selection missing');
   views.push({profile,old,next});
  }
  renderer.renderNow();await new Promise(r=>setTimeout(r,150));const f=renderer._engineeringFrames;
  await new Promise(r=>setTimeout(r,250));const idleFrames=renderer._engineeringFrames-f;
  require(idleFrames<=1,'Idle authored scene redraws continuously: '+idleFrames);
  // Actual standalone binary GLB, decoded from its project reference record.
  const THREE=renderer.getThree(),{GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js'),{captureGlbReference,glbReferenceBytes}=await import('/core/engineering/glb-reference.js');
  const source=new THREE.Group(),box=new THREE.Mesh(new THREE.BoxGeometry(1,2,3),new THREE.MeshStandardMaterial({color:0x4488aa}));box.position.set(10,2,3);box.name='equipment';source.add(box);
  const binary=await new Promise((resolve,reject)=>new GLTFExporter().parse(source,resolve,reject,{binary:true}));
  const reference=await captureGlbReference(new File([binary],'equipment.glb',{type:'model/gltf-binary'}));require(glbReferenceBytes(reference).length===binary.byteLength,'GLB bytes changed');
  await renderer.loadReferenceGLB(reference);const root=renderer._glbReference.root;
  require(root&&root.parent===renderer._meshGroup,'GLB reference missing');
  renderer.applyVisualProfile('3d');require(renderer._glbReference.root===root&&root.parent===renderer._meshGroup,'Reference lost during profile change');
  renderer.setTheme('DraftLight');require(root.parent===renderer._meshGroup,'Reference lost during theme change');
  const refIds=[...renderer._compIndex.keys()].filter(id=>id.startsWith('glb-ref:'));require(refIds.length===1,'Reference selection identity not namespaced');
  const {captureSolidContactSnapshot,solidSnapshotTransfers}=await import('/js/renderer/engineering-solid-snapshot.js');
  // A pipe crossing the exact reference box, plus a separated control pipe.
  const modelPoint=(x,y,z)=>({x:z*1000,y:x*1000,z:y*1000});
  const makePipe=(id,a,b)=>({id,type:'PIPE',attributes:{SOURCE:'route-engine'},geometry:{ep1:a,ep2:b,bore:150}});
  const {EngineeringGeometryClient}=await import('/runtime/engineering/geometry-client.js');
  const geometryClient=new EngineeringGeometryClient();
  const fitting={id:'worker-reducer',type:'REDUCER',geometry:{ep1:{x:20000,y:0,z:0},ep2:{x:20500,y:0,z:0},odMm:200,wallThicknessMm:10,reducerSmallOdMm:100,reducerSmallWallThicknessMm:5},attributes:{},metadata:{}};
  const actualDomain={...domain,name:'piping'};
  try{
   const direct=await captureSolidContactSnapshot([fitting],actualDomain,null),remote=await captureSolidContactSnapshot([fitting],actualDomain,null,{geometryClient});
   require(remote.entities.length===1&&remote.geometries.length===1&&!remote.warnings.length,'Geometry worker did not generate fitting: '+JSON.stringify({warnings:remote.warnings,excluded:remote.excluded}));
   require(remote.geometries[0].positions instanceof Float64Array&&remote.geometries[0].indices instanceof Uint32Array,'Worker did not return typed geometry');
   require(JSON.stringify(Array.from(remote.geometries[0].positions))===JSON.stringify(Array.from(direct.geometries[0].positions)),'Worker geometry differs from production renderer');
   require(JSON.stringify(remote.entities[0].parts)===JSON.stringify(direct.entities[0].parts),'Worker transforms differ');
   console.log('B3_GEOMETRY_WORKER_PARITY '+JSON.stringify({vertices:remote.geometries[0].positions.length/3,indices:remote.geometries[0].indices.length}));
   renderer.applyVisualProfile('3d');renderer.setEngineeringGeometryClient(geometryClient);
   const revised={...fitting,geometry:{...fitting.geometry,ep2:{x:20750,y:0,z:0}}},deleted={...fitting,id:'deleted-before-reply'};
   renderer.addComponent(fitting,domain,false);renderer.replaceComponent(revised,domain,false);renderer.addComponent(deleted,domain,false);renderer.removeComponentById(deleted.id);
   const deadline=performance.now()+15000;while(renderer._liveFittings.pending.size&&performance.now()<deadline)await new Promise(r=>setTimeout(r,10));
   const live=[...(renderer._componentRoots.roots.get(fitting.id)||[])].find(n=>n.isMesh),expected=domain.buildMesh(revised,'NavisDark',{visualProfile:'3d'});
   require(live?.userData.engineeringGeometrySource==='worker','Live renderer did not use actual worker geometry');require(renderer._compIndex.get(fitting.id)===revised&&!renderer._compIndex.has(deleted.id),'Stale fitting identity published');
   // Local-origin buffers are intentionally reusable; compare exact local
   // production topology and normals, then compare transformed world vertices
   // within the original Float32 coordinate representation's rounding bound.
   const {translatedFittingShape}=await import('/geometry/translated-fitting-shape.js');
   const {normalizeRuntimeSettings}=await import('/core/engineering/runtime-settings.js');
   const shape=translatedFittingShape(revised,normalizeRuntimeSettings()),local=domain.buildMesh(shape.component,'NavisDark',{visualProfile:'3d'});
   require(JSON.stringify(Array.from(live.geometry.attributes.position.array))===JSON.stringify(Array.from(local.geometry.attributes.position.array)),'Live worker local vertex mismatch');
   require(JSON.stringify(Array.from(live.geometry.index.array))===JSON.stringify(Array.from(local.geometry.index.array)),'Live worker index mismatch');
   require(live.geometry.attributes.normal.array.every((v,i)=>Math.abs(v-local.geometry.attributes.normal.array[i])<1e-5),'Live worker normal mismatch');
   live.updateMatrixWorld(true);expected.updateMatrixWorld(true);
   const vector=new THREE.Vector3(),target=new THREE.Vector3(),position=live.geometry.attributes.position,world=expected.geometry.attributes.position;
   require(position.count===world.count,'World vertex count mismatch');let maxWorldError=0;
   for(let i=0;i<position.count;i++){
    vector.fromBufferAttribute(position,i).applyMatrix4(live.matrixWorld);target.fromBufferAttribute(world,i).applyMatrix4(expected.matrixWorld);
    for(const k of ['x','y','z']){const error=Math.abs(vector[k]-target[k]),bound=Math.max(1,Math.abs(target[k]))*2**-22;maxWorldError=Math.max(maxWorldError,error);require(error<=bound,'Live worker transformed vertex mismatch: '+error+' > '+bound);}
   }
   const twin={...revised,id:'worker-reducer-twin',geometry:{...revised.geometry,ep1:{x:40000,y:1000,z:0},ep2:{x:40750,y:1000,z:0}}};
   renderer.addComponent(twin,domain,false);const twinDeadline=performance.now()+15000;while(renderer._liveFittings.pending.size&&performance.now()<twinDeadline)await new Promise(r=>setTimeout(r,10));
   const twinMesh=[...(renderer._componentRoots.roots.get(twin.id)||[])].find(n=>n.isMesh);require(twinMesh?.geometry===live.geometry,'Translated fitting did not reuse actual mesh geometry');
   const {createRuntimeSettings}=await import('/core/engineering/runtime-settings.js');const renderSettings=createRuntimeSettings();renderSettings.update({fittingOverviewThresholdPx:0,fittingDetailInstancing:0});const previousSettings=renderer._engineeringSettings;renderer._engineeringSettings=renderSettings;renderer.highlight(null);renderer.renderNow();const individualCalls=renderer._renderer.info.render.calls;
   renderSettings.update({fittingDetailInstancing:1});renderer.renderNow();const instanceView=renderer._componentRoots.overview.instances;require(instanceView.entries.has(revised.id)&&instanceView.entries.has(twin.id),'Actual physical fitting instance publication missing');const a=instanceView.entries.get(revised.id),z=instanceView.entries.get(twin.id);require(a.page===z.page&&a.page.mesh.geometry===live.geometry,'Actual fitting physical buffer not shared');const instancedCalls=renderer._renderer.info.render.calls;require(instancedCalls<individualCalls,'Detailed instancing did not reduce real draw calls');renderer.highlightEntityIds([twin.id]);renderer.renderNow();require(!instanceView.entries.has(twin.id)&&instanceView.entries.has(revised.id)&&twinMesh.layers.mask===1,'Selected fitting was not independently restored');renderer.highlightEntityIds([]);renderer.renderNow();require(instanceView.entries.has(twin.id),'Deselected fitting not returned to instance batch');console.log('IR_DETAIL_INSTANCING '+JSON.stringify({individualCalls,instancedCalls,instances:instanceView.entries.size,pages:instanceView.pages.size}));
   renderer._engineeringSettings=previousSettings;
   let disposals=0;live.geometry.addEventListener('dispose',()=>disposals++);renderer.removeComponentById(twin.id);require(disposals===0,'Removing one occurrence disposed live shared geometry');
   console.log('PERF01_LIVE_SHARED_GEOMETRY '+JSON.stringify({vertices:position.count,maxWorldError,shared:true,removedTwinWithoutDisposal:true}));
   local.geometry.dispose();local.material.dispose();expected.geometry.dispose();expected.material.dispose();
   const exportPending={...fitting,id:'pending-export'};renderer.addComponent(exportPending,domain,false);renderer._liveFittings.flushLocal();
   require(renderer._componentRoots.roots.get(exportPending.id)?.size>0&&!renderer._liveFittings.pending.size,'Export drain lost fitting');
   renderer.removeComponentById(fitting.id);renderer.removeComponentById(exportPending.id);renderer.setEngineeringGeometryClient(null);
   const unavailable=new EngineeringGeometryClient({workerFactory:()=>{throw Error('Worker unavailable in this environment');}});
   try{
    renderer.setEngineeringGeometryClient(unavailable);const fallback={...fitting,id:'worker-denial'};renderer.addComponent(fallback,domain,false);
    const until=performance.now()+15000;while(renderer._liveFittings.pending.size&&performance.now()<until)await new Promise(r=>setTimeout(r,10));
    const recovered=[...(renderer._componentRoots.roots.get(fallback.id)||[])].find(n=>n.isMesh);
    require(recovered?.geometry.userData.physicalWall&&renderer._liveFittings.stats.local===1,'Real local fitting fallback failed on worker denial');renderer.removeComponentById(fallback.id);
   }finally{renderer.setEngineeringGeometryClient(null);unavailable.dispose();}
   console.log('B4_LIVE_GEOMETRY '+JSON.stringify({worker:true,staleDiscarded:true,exportFallback:true}));

  }finally{geometryClient.dispose();}
  const snapshot=await captureSolidContactSnapshot([makePipe('crossing',modelPoint(8,2,3),modelPoint(12,2,3)),makePipe('clear',modelPoint(8,8,3),modelPoint(12,8,3))],domain,root);
  const solidWorker=new Worker('/runtime/engineering/solid-contact-worker.js',{type:'module'});
  let contactResult;
  try{contactResult=await new Promise((resolve,reject)=>{solidWorker.onmessage=({data:m})=>m.error?reject(Error(m.error)):resolve(m.result);solidWorker.onerror=e=>reject(Error(e.message));solidWorker.postMessage({id:1,snapshot},solidSnapshotTransfers(snapshot));});}finally{solidWorker.terminate();}
  require(contactResult.rows.some(x=>x.otherId==='crossing'||x.entityId==='crossing'),'Actual pipe/equipment surface contact missing');
  require(!contactResult.rows.some(x=>x.otherId==='clear'||x.entityId==='clear'),'Separated equipment contact false positive');
  const crossed=contactResult.rows.find(x=>x.otherId==='crossing'||x.entityId==='crossing');require(crossed.intersectionVolumeM3===null||crossed.intersectionVolumeM3>0,'Convex crossing volume is nonpositive');
  renderer.clearReferenceGLB();require(!root.parent,'Reference not detached');require(renderer._pipeBatches.size===pipes,'Reference removal destroyed authored pipes');
  box.geometry.dispose();box.material.dispose();renderer.dispose();engine.dispose();
  // Independent actual IndexedDB project worker; restore after browser reload.
  const small=createRouteEngine(),id=small.startRoute({x:0,y:0,z:0});small.addToPoint(id,{x:0,y:0,z:1000});
  small.setReference(reference);
  let saved;const ready=new Promise(r=>saved=r),client=new EngineeringProjectClient({onStatus:s=>{if(s.state==='saved'||s.state==='warning')saved?.(s);}});
  client.sync(small.getState());const status=await Promise.race([ready,new Promise(r=>setTimeout(()=>r({state:'timeout'}),15000))]);
  require(status.state==='saved','Recovery write failed: '+JSON.stringify(status));
  small.moveNode(id,small.getActiveRoute().nodes[1].id,{dz:1000});
  const second=new Promise(r=>saved=r);client.sync(small.getState());const portable=await client.serialize(small.getState());require(client.ioWorker&&client.ioWorker!==client.worker,'File I/O shares recovery worker');require(JSON.parse(portable).model.routes[0].nodes.at(-1).z===2000,'Independent save snapshot differs');const secondStatus=await second;require(secondStatus.state==='saved','Compact recovery write failed');
  small.undo();const third=new Promise(r=>saved=r);client.sync(small.getState());require((await third).state==='saved','Undo recovery write failed');
  const projectId=client.projectId;client.dispose();small.dispose();
  return {unbatched,batched,edit,warm,views,idleFrames,contactResult,projectId,referenceBytes:binary.byteLength};
 });
 await page.reload();
 const recovery=await page.evaluate(async projectId=>{
  const {EngineeringProjectClient}=await import('/runtime/engineering/project-client.js');
  const {createRouteEngine}=await import('/editor/route-engine.js');
  const client=new EngineeringProjectClient(),restored=await client.load(projectId),e=createRouteEngine();
  const {openProjectDb}=await import('/runtime/engineering/project-db.js'),{glbReferenceBytes}=await import('/core/engineering/glb-reference.js');
  const db=await openProjectDb(),tx=db.transaction(['assets','records'],'readonly');
  const read=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  const [asset,record]=await Promise.all([read(tx.objectStore('assets').get([projectId,'source-glb'])),read(tx.objectStore('records').get([projectId,'reference','source']))]);db.close();
  if(!(asset.bytes instanceof ArrayBuffer)||record.value.base64||record.value.assetId!=='source-glb')throw Error('Reference not stored as independent binary asset');
  const recovered=glbReferenceBytes(restored.project.model.reference),raw=new Uint8Array(asset.bytes);
  if(raw.length!==recovered.length||raw.some((v,i)=>v!==recovered[i]))throw Error('Binary asset recovery differs from stored bytes');
  e.replaceProject(restored.project);const before=e.getActiveRoute().nodes.at(-1).z,redo=e.redo(),after=e.getActiveRoute().nodes.at(-1).z;client.dispose();e.dispose();return {before,redo,after,warnings:restored.warnings,reference:restored.project.model.reference?.name,binaryBytes:raw.length};
 },result.projectId);
 assert.equal(recovery.before,1000);assert.equal(recovery.redo,true);assert.equal(recovery.after,2000);assert.equal(recovery.reference,'equipment.glb');assert.equal(recovery.binaryBytes,result.referenceBytes);assert.deepEqual(errors,[]);
 console.log('R10_BROWSER '+JSON.stringify({...result,recovery,chromiumVersion:browser.version()}));
 const labels=await page.evaluate(async()=>{
  const {SceneRenderer}=await import('/js/renderer/scene-renderer.js'),{buildMesh,buildLabel}=await import('/domains/piping/geometry-builder.js'),{buildSupportSymbol}=await import('/domains/piping/symbol-library.js'),{createRuntimeSettings}=await import('/core/engineering/runtime-settings.js');
  const renderer=new SceneRenderer(document.getElementById('canvas')),settings=createRuntimeSettings(),domain={name:'piping',buildMesh,buildLabel,buildSymbol:c=>c.type==='SUPPORT'?buildSupportSymbol(c):null};renderer.setEngineeringGeometryClient(null,settings);
  const {CadGripOverlay}=await import('/js/renderer/cad-grip-overlay.js'),grip=new CadGripOverlay(renderer.getThree());renderer.addOverlayGroup(grip.group,{cadOnly:true});
  const supports=Array.from({length:100},(_,i)=>({id:'label-'+i,type:'SUPPORT',geometry:{origin:{x:0,y:0,z:0}},attributes:{'SUPPORT_NAME':'S'+i},metadata:{}}));
  const note={id:'authored-note',type:'MESSAGE-SQUARE',geometry:{origin:{x:0,y:0,z:0}},attributes:{},metadata:{squareText:'authored note'}};
  const require=(ok,msg)=>{if(!ok)throw Error(msg);};
  try{renderer.loadComponents([...supports,note],domain,false);renderer.renderNow();const lp=renderer._labelPublication;
   require(!grip.group.parent.visible&&!renderer.hasPipingOverlays(),'CAD overlay changed piping frame policy');
   const preview=new (renderer.getThree().Group)();preview.visible=false;renderer.addOverlayGroup(preview,{cadOnly:true});renderer._isCadMode=true;renderer._syncCadOverlays();require(preview.parent.visible&&!preview.visible,'CAD owner activation overrides tool visibility');renderer._isCadMode=false;renderer._syncCadOverlays();renderer.removeOverlayGroup(preview);require(!preview.parent,'CAD preview owner not released');
   require(lp.supports.size===100&&lp.active.size===1,'Support label virtualization lost authored labels or failed grouping');
   require(renderer._labelGroup.children.some(x=>x.element?.textContent==='authored note'),'Explicit annotation removed');
   // The preceding overlay mode/ownership changes invalidate presentation.
   renderer.renderNow();const passes=lp.stats.passes;renderer.renderNow();require(lp.stats.passes===passes&&lp.stats.skipped>0,'Unchanged label publication repeated');
   renderer.highlightEntityIds(['label-99']);renderer.renderNow();require(lp.active.has(lp.supports.get('label-99')),'Selected support label not restored');
   settings.update({supportLabelSpacingPx:0});renderer.renderNow();require(lp.active.size===100,'Show all policy lost labels');
   settings.update({supportLabelSpacingPx:24});renderer.setLabelsVisible(false);require(lp.active.size===0,'Hide labels failed');renderer.setLabelsVisible(true);require(lp.active.size>=1,'Restore labels failed');
   renderer.removeComponentById('label-98');require(!lp.supports.has('label-98'),'Detached label ownership leak');renderer.clear();require(lp.supports.size===0&&renderer._labelGroup.children.length===0,'Label clear leak');return {...lp.stats};
  }finally{renderer.removeOverlayGroup(grip.group);grip.destroy();renderer.dispose();}
 });console.log('IR_LABEL_PUBLICATION '+JSON.stringify(labels));
 const newGeometry=await page.evaluate(async()=>{
  const {SceneRenderer}=await import('/js/renderer/scene-renderer.js'),{buildMesh,buildLabel}=await import('/domains/piping/geometry-builder.js'),{EngineeringGeometryClient}=await import('/runtime/engineering/geometry-client.js'),{captureSolidContactSnapshot}=await import('/js/renderer/engineering-solid-snapshot.js');
  const renderer=new SceneRenderer(document.getElementById('canvas')),client=new EngineeringGeometryClient(),domain={name:'piping',buildMesh,buildLabel,buildSymbol:()=>null};
  const fixtures=[{id:'blind-live',type:'BLIND-FLANGE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:0,y:0,z:30},flangeOdMm:300,flangeThicknessMm:30,flangeBoltCircleMm:240,flangeBoltHoleMm:20,flangeBoltCount:8,flangeBoltClockDeg:0},attributes:{},metadata:{}},{id:'elliptic-live',type:'VALVE',geometry:{ep1:{x:0,y:1000,z:0},ep2:{x:300,y:1000,z:0},faceToFaceMm:300,valveProfile:'ELLIPTICAL_SECTIONED',valveSectionClockDeg:45,valveSections:'0,200,160,100,80;150,240,180,110,90;300,200,160,100,80',valveTrimSections:'50,60,40;250,60,40'},attributes:{},metadata:{}}];
  try{
   renderer.applyVisualProfile('3d');renderer.setEngineeringGeometryClient(client);renderer.loadComponents(fixtures,domain,true);const deadline=performance.now()+15000;
   while((renderer._liveFittings.running||renderer._liveFittings.pending.size)&&performance.now()<deadline)await new Promise(r=>setTimeout(r,10));
   const result=[];for(const c of fixtures){const mesh=[...(renderer._componentRoots.roots.get(c.id)||[])].find(n=>n.isMesh);if(!mesh?.geometry.userData.physicalWall||mesh.userData.engineeringGeometrySource!=='worker')throw Error('New authored physical fitting did not publish: '+c.id);result.push({id:c.id,vertices:mesh.geometry.attributes.position.count,triangles:mesh.geometry.index.count/3,basis:mesh.geometry.userData.geometryBasis});}
   const direct=await captureSolidContactSnapshot(fixtures,domain,null),remote=await captureSolidContactSnapshot(fixtures,domain,null,{geometryClient:client});
   if(remote.entities.length!==2||remote.geometries.length!==2||remote.warnings.length)throw Error('New physical snapshot failed');
   for(let i=0;i<2;i++)if(JSON.stringify(Array.from(remote.geometries[i].positions))!==JSON.stringify(Array.from(direct.geometries[i].positions))||JSON.stringify(Array.from(remote.geometries[i].indices))!==JSON.stringify(Array.from(direct.geometries[i].indices)))throw Error('New geometry worker/renderer mismatch');
   return result;
  }finally{renderer.dispose();client.dispose();}
 });console.log('C01_C04_LIVE_GEOMETRY '+JSON.stringify(newGeometry));
 const jacketRun=await page.evaluate(async()=>{
  const {SceneRenderer}=await import('/js/renderer/scene-renderer.js'),{buildMesh,buildLabel}=await import('/domains/piping/geometry-builder.js'),{EngineeringGeometryClient}=await import('/runtime/engineering/geometry-client.js'),{createRuntimeSettings}=await import('/core/engineering/runtime-settings.js'),{buildInsulationExport}=await import('/js/renderer/engineering-insulation-solid.js'),{exportSceneToGLB}=await import('/js/glb/exportSceneToGLB.js'),{captureSolidContactSnapshot}=await import('/js/renderer/engineering-solid-snapshot.js');
  const renderer=new SceneRenderer(document.getElementById('canvas')),settings=createRuntimeSettings(),client=new EngineeringGeometryClient({settings}),domain={name:'piping',buildMesh,buildLabel,buildSymbol:()=>null};
  const c={id:'valve-jacket-browser',type:'VALVE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:300,y:0,z:0},faceToFaceMm:300,valveProfile:'ELLIPTICAL_SECTIONED',valveSectionClockDeg:0,valveSections:'0,200,160,100,80;300,200,160,100,80'},attributes:{'INSULATION-THICKNESS':20},metadata:{}};
  try{
   settings.update({showPipeInsulation:1,fittingOverviewThresholdPx:0});renderer.applyVisualProfile('3d');renderer.setEngineeringGeometryClient(client,settings);renderer.loadComponents([c],domain,true);
   const deadline=performance.now()+15000;while((renderer._liveFittings.running||renderer._liveFittings.pending.size)&&performance.now()<deadline)await new Promise(r=>setTimeout(r,10));
   renderer.renderNow();const entry=renderer._componentRoots.overview.entries.get(c.id),jacket=entry?.jacket;
   if(!jacket||jacket.parent!==renderer._scene||renderer._meshGroup.children.some(n=>n===jacket))throw Error('Physical jacket display/export ownership mismatch');
   const snapshot=await captureSolidContactSnapshot([c],domain,null,{geometryClient:client,policy:settings.get()});
   if(snapshot.entities.length!==2||snapshot.entities.filter(e=>e.type==='INSULATION').length!==1)throw Error('Jacket snapshot duplication');
   const exportJacket=buildInsulationExport([c],settings.get());let glb;try{glb=await exportSceneToGLB([renderer._meshGroup,exportJacket.group]);}finally{exportJacket.dispose();}
   const buffer=await glb.arrayBuffer(),view=new DataView(buffer),json=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,view.getUint32(12,true))));const jackets=json.nodes.filter(n=>n.extras?.insulationOwnerId===c.id);
   if(jackets.length!==1)throw Error('Expected one physical jacket in GLB; found '+jackets.length);
   const vertices=jacket.geometry.attributes.position.count;renderer.removeComponentById(c.id);if(jacket.parent)throw Error('Removed fitting retained display jacket');
   return {vertices,triangles:jacket.geometry.index.count/3,exportedJackets:jackets.length,analysisJackets:snapshot.entities.filter(e=>e.type==='INSULATION').length};
  }finally{renderer.dispose();client.dispose();}
 });console.log('C05_LIVE_JACKET '+JSON.stringify(jacketRun));
 const solidRun=await page.evaluate(async()=>{
  const {SceneRenderer}=await import('/js/renderer/scene-renderer.js'),{buildMesh,buildLabel}=await import('/domains/piping/geometry-builder.js'),{captureSolidContactSnapshot,solidSnapshotTransfers}=await import('/js/renderer/engineering-solid-snapshot.js'),{createRouteEngine}=await import('/editor/route-engine.js'),{attachSolidContactAction}=await import('/js/ui/engineering-solid-contact-panel.js'),{exportSceneToGLB}=await import('/js/glb/exportSceneToGLB.js');
  const {EngineeringWorkScheduler}=await import('/runtime/engineering/work-scheduler.js'),{createRuntimeSettings}=await import('/core/engineering/runtime-settings.js');const settings=createRuntimeSettings();settings.update({maxWorkers:1});const scheduler=new EngineeringWorkScheduler({settings});
  const engine=createRouteEngine({liveAuthority:{scheduler,settings}}),renderer=new SceneRenderer(document.getElementById('canvas')),domain={name:'piping',buildMesh,buildLabel,buildSymbol:()=>null},host=document.createElement('div');document.body.append(host);
  const make=(id,x)=>({id,type:'SUPPORT',geometry:{origin:{x,y:0,z:0},supportProfile:'BOX_ASSEMBLY',supportPlateAzimuthDeg:0,supportAssemblySections:'0,0,0,200,200,200'},attributes:{},metadata:{}});
  const source=[make('support-a',0),make('support-b',100)];
  let dispose;const wait=async predicate=>{const until=performance.now()+15000;while(!predicate()&&performance.now()<until)await new Promise(r=>setTimeout(r,20));if(!predicate())throw Error('Derived solid UI publication timed out: '+host.textContent);};
  try{
   await engine.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:source},meta:{source:'browser-test'}});
   dispose=attachSolidContactAction(host,{scheduler,settings,getSnapshot:current=>captureSolidContactSnapshot(engine.getInlineComponents(),domain,null,{isCurrent:current}),getModel:()=>engine.getState().model,isCurrent:()=>true,commitSolid:(component,isCurrent)=>engine.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[component]},meta:{source:'solid-boolean'}},{isCurrent})});
   host.querySelector('button').click();await wait(()=>[...host.querySelectorAll('button')].some(b=>b.textContent==='Add derived solid'&&!b.disabled));
   [...host.querySelectorAll('button')].find(b=>b.textContent==='Add derived solid').click();await wait(()=>engine.getInlineComponents().length===3);
   const c=engine.getInlineComponents()[2];if(c.type!=='DERIVED-SOLID')throw Error('Wrong derived object type');
   renderer.applyVisualProfile('3d');renderer.loadComponents(engine.getInlineComponents(),domain,true);renderer.renderNow();const root=[...renderer._componentRoots.roots.get(c.id)].find(n=>n.isMesh);if(!root?.geometry.userData.physicalSolid)throw Error('Derived solid not physical in real viewer');
   const blob=await exportSceneToGLB([renderer._meshGroup]),buf=await blob.arrayBuffer(),view=new DataView(buf),json=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,view.getUint32(12,true))));if(!json.nodes.some(n=>n.extras?.compId===c.id))throw Error('Derived solid missing GLB export');
   if(!await engine.undoAsync()||engine.getInlineComponents().length!==2||!await engine.redoAsync()||engine.getInlineComponents().length!==3)throw Error('Derived solid history failed');
   return {operands:2,derived:1,triangles:root.geometry.index.count/3,glbBytes:blob.size,schedulerCapacity:scheduler.snapshot().capacity};
  }finally{dispose?.();host.remove();renderer.dispose();engine.dispose();scheduler.dispose();}
 });console.log('C10_LIVE_DERIVED_SOLID '+JSON.stringify(solidRun));
 const transformRun=await page.evaluate(async()=>{
  const {createRouteEngine}=await import('/editor/route-engine.js'),{appendDerivedSolidEditor}=await import('/js/ui/derived-solid-editor.js'),{derivedSolidVolume}=await import('/core/engineering/derived-solid.js');
  const e=createRouteEngine({liveAuthority:{}}),host=document.createElement('div');document.body.append(host);
  const c={id:'E-browser-solid',type:'DERIVED-SOLID',geometry:{origin:{x:1e9,y:0,z:0},solidMesh:{version:1,operation:'union',operands:['A','B'],positionsMm:[0,0,0,100,0,0,0,100,0,0,0,100],indices:[0,2,1,0,1,3,1,2,3,0,3,2],basis:'browser fixture'}},attributes:{}};
  try{await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[c]}});appendDerivedSolidEditor(host,c,e);
   const fields=()=>[...host.querySelectorAll('input')],button=host.querySelector('button'),wait=async pred=>{const until=performance.now()+15000;while(!pred()&&performance.now()<until)await new Promise(r=>setTimeout(r,10));if(!pred())throw Error('Derived transform UI timeout: '+host.textContent);};
   fields().slice(0,3).forEach((n,i)=>n.value=[12,34,56][i]);button.click();await wait(()=>!button.disabled&&e.getInlineComponents()[0].geometry.origin.y===34);
   const mode=host.querySelector('select');mode.value='rotate';mode.dispatchEvent(new Event('change'));fields().forEach((n,i)=>n.value=[1,2,3,60][i]);button.click();await wait(()=>!button.disabled&&e.getState().history.undoStack.length===3);
   const g=e.getInlineComponents()[0].geometry,volume=derivedSolidVolume(g.solidMesh);if(Math.abs(volume-1/6000)>1e-12||g.origin.x!==1e9+12)throw Error('Derived rotation volume or anchor changed');
   if(!await e.undoAsync()||!await e.redoAsync())throw Error('Derived transform undo/redo failed');return {origin:g.origin,volumeM3:volume,operands:g.solidMesh.operands};
  }finally{host.remove();e.dispose();}
 });console.log('E01_DERIVED_TRANSFORM '+JSON.stringify(transformRun));

 const supportUI=await page.evaluate(async()=>{
  const {createRouteEngine}=await import('/editor/route-engine.js'),{appendSupportAssemblyEditor}=await import('/js/ui/support-assembly-editor.js'),{componentQuantities}=await import('/core/engineering/engineering-quantities.js');
  const e=createRouteEngine({liveAuthority:{}}),host=document.createElement('div');document.body.append(host);
  try{const id=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{size:'100'}),route=e.getActiveRoute();
   await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{routeId:id,segmentId:route.segments[0].id,id:'S-ui',component:'SUPPORT',stationMm:250,supportType:'REST',supportName:'S-ui',supportPlateAzimuthDeg:0}}]);
   const c=e.getDerivedComponents().find(c=>c.id==='S-ui');appendSupportAssemblyEditor(host,c,e);host.querySelector('details').open=true;
   const buttons=()=>[...host.querySelectorAll('button')];buttons().find(n=>n.textContent==='Add assembly part').click();buttons().find(n=>n.textContent==='Add assembly part').click();
   const partRows=()=>[...host.querySelectorAll('tbody tr')],setGeometry=(row,values)=>[...row.querySelectorAll('input')].slice(0,6).forEach((n,i)=>n.value=values[i]);
   setGeometry(partRows()[0],[0,0,-10,200,100,20]);setGeometry(partRows()[1],[0,0,-50,40,40,100]);buttons().find(n=>n.textContent==='Apply support assembly').click();
   const deadline=performance.now()+15000;let next;while(performance.now()<deadline){next=e.getDerivedComponents().find(c=>c.id==='S-ui');if(next.geometry.supportProfile==='BOX_ASSEMBLY')break;await new Promise(r=>setTimeout(r,20));}
   const q=componentQuantities(next);if(q.metalVolumeM3===null||Math.abs(q.metalVolumeM3-.000528)>1e-12||next.metadata.restraints.length!==1)throw Error('Support assembly UI failed: '+host.textContent);
   const material=(row,name,density)=>{const m=row.querySelector('[aria-label="Material"]'),d=row.querySelector('[aria-label="Density (kg/m³)"]');m.value=name;d.value=density;m.dispatchEvent(new Event('input'));d.dispatchEvent(new Event('input'));};
   setGeometry(partRows()[0],[0,0,0,100,100,100]);setGeometry(partRows()[1],[100,0,0,100,100,100]);material(partRows()[0],'CS',7850);material(partRows()[1],'AL',2700);
   const history=e.getState().history.undoStack.length;buttons().find(n=>n.textContent==='Apply support assembly').click();
   const end=performance.now()+15000;while(e.getState().history.undoStack.length===history&&performance.now()<end)await new Promise(r=>setTimeout(r,20));
   const heterogeneous=e.getDerivedComponents().find(c=>c.id==='S-ui'),mass=componentQuantities(heterogeneous).dryMassKg;
   if(mass===null||Math.abs(mass-10.55)>1e-10||heterogeneous.metadata.restraints.length!==1)throw Error('Heterogeneous support UI failed: '+host.textContent);
   return {parts:2,metalVolumeM3:q.metalVolumeM3,restraints:next.metadata.restraints.length,heterogeneousMassKg:mass};
  }finally{host.remove();e.dispose();}
 });console.log('C08_SUPPORT_EDITOR '+JSON.stringify(supportUI));



 const propertyPages=await page.evaluate(async()=>{
  const {createRouteEngine}=await import('/editor/route-engine.js'),{attachPropertySchema}=await import('/js/ui/engineering-property-schema.js'),{createRuntimeSettings}=await import('/core/engineering/runtime-settings.js');const engine=createRouteEngine(),settings=createRuntimeSettings();settings.update({propertyEditorPageSize:10});const anchor=document.createElement('button');document.body.append(anchor);let dispose;
  try{await engine.executeNetwork({type:'setPropertySchema',rows:Array.from({length:35},(_,i)=>({key:'property'+i,label:'Property '+i,type:'text',unit:'',appliesTo:'ANY'}))});dispose=attachPropertySchema(anchor,engine,()=>{},settings);anchor.nextElementSibling.click();const d=document.querySelector('dialog'),body=d.querySelector('tbody'),jump=d.querySelector('[aria-label="Definitions page"]'),change=(input,value)=>{input.value=value;input.dispatchEvent(new Event('input'));};if(body.rows.length!==10)throw Error('Property table exceeds configured page size');change(body.rows[0].querySelector('[aria-label="label"]'),'First edited');jump.value='4';jump.dispatchEvent(new Event('change'));if(body.rows.length!==5)throw Error('Last property page incorrect');change(body.rows[4].querySelector('[aria-label="label"]'),'Last edited');jump.value='1';jump.dispatchEvent(new Event('change'));if(body.rows[0].querySelector('[aria-label="label"]').value!=='First edited')throw Error('Page navigation discarded edit');const apply=[...d.querySelectorAll('button')].find(n=>n.textContent==='Apply property definitions');apply.click();const deadline=performance.now()+10000;while(engine.getState().model.propertySchema[34].label!=='Last edited'&&performance.now()<deadline)await new Promise(r=>setTimeout(r,10));const rows=engine.getState().model.propertySchema;if(rows.length!==35||rows[0].label!=='First edited'||rows[34].label!=='Last edited')throw Error('Property page publication lost off-page rows');return {authored:rows.length,mounted:body.rows.length};}finally{dispose?.();anchor.remove();engine.dispose();}
 });console.log('IR_PROPERTY_PAGES '+JSON.stringify(propertyPages));
 // Scale exercise: many bounded routes rather than a single giant route.
 for(const size of [10000,50000,100000]){
  const metrics=await page.evaluate(async size=>{
   const {SceneRenderer}=await import('/js/renderer/scene-renderer.js');
   const {buildMesh,buildLabel}=await import('/domains/piping/geometry-builder.js');
   const {createRouteEngine}=await import('/editor/route-engine.js');
   const {RouteGroupReconciler}=await import('/js/renderer/route-group-reconciler.js');
   const domain={name:'piping',buildMesh,buildLabel,buildSymbol:()=>null};
   const profiles=[],engine=createRouteEngine({liveAuthority:{},onProfile:p=>profiles.push(p)}),renderer=new SceneRenderer(document.getElementById('canvas')),reconcile=new RouteGroupReconciler();
   try{
    const routes=Array.from({length:size/1000},(_,r)=>({id:'r'+r,spec:{size:'150'},nodes:Array.from({length:1001},(_,i)=>({id:'n'+i,x:i*100,y:r*1000,z:0})),segments:Array.from({length:1000},(_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE',orientation:'HORIZONTAL'})),engineering:[]}));
    const active=routes.at(-1).id,t=performance.now();engine.replaceProject({model:{routes,components:[],guides:[]},selection:{activeRouteId:active,ids:[active]}});
    renderer.applyVisualProfile('stick');const comps=engine.getDerivedComponents(),projectionMs=performance.now()-t,t1=performance.now();renderer.loadComponents(comps,domain,true);renderer.renderNow();
    const loadMs=performance.now()-t1,calls=renderer._renderer.info.render.calls,pages=renderer._pipeBatches.pages.size;
    if(renderer._pipeBatches.size!==size)throw Error('Scale fixture lost pipes');
    reconcile.reset(engine.getState().model);const ht=performance.now();await engine.warmActiveRoute();const hydrationMs=performance.now()-ht;
    const timings=[];for(let i=0;i<5;i++){
     const t=performance.now();await engine.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:active,nodeId:'n500',dz:i%2?-50:50}}]);const p=performance.now();
     const diff=reconcile.diff(engine.getState().model);renderer.reconcileComponents(diff,domain,{allComponents:engine.getDerivedComponents()});const d=performance.now();renderer.renderNow();timings.push({ms:performance.now()-t,transactionMs:p-t,reconcileMs:d-p,updated:diff.updated.length,profile:profiles.at(-1)});
     if(!diff.updated.length)throw Error('Scale edit not reconciled');
    }
    return {size,projectionMs,loadMs,calls,pages,hydrationMs,timings,heapBytes:performance.memory?.usedJSHeapSize??null};
   }finally{renderer.dispose();engine.dispose();}
  },size);
  console.log('R10_SCALE '+JSON.stringify(metrics));
 }
 // Same-process matched cold-authority comparison. Alternating order reduces
 // run-order bias; no new timing threshold and no change to the normal fixture.
 const hydrationComparison=await page.evaluate(async()=>{
  const {LiveEngineeringAuthorityClient}=await import('/runtime/engineering/live-authority-client.js');
  const size=50000,routes=Array.from({length:50},(_,r)=>({id:'m'+r,nodes:Array.from({length:1001},(_,i)=>({id:'n'+i,x:i*100,y:r*1000,z:0})),segments:Array.from({length:1000},(_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'})),engineering:[]}));
  const state={model:{routes,components:[],guides:[]},selection:{ids:[]},history:{contractVersion:'1',undoStack:[],redoStack:[]}},samples=[];
  for(let i=0;i<3;i++)for(const pacing of i%2?['ack','timer']:['timer','ack']){
   const client=new LiveEngineeringAuthorityClient({hydrationPacing:pacing});const start=performance.now();
   try{const result=await client.request(state);if(!result.ready||!result.timing.hydrationBatchCount)throw Error('Matched hydration comparison incomplete');samples.push({pacing,totalMs:performance.now()-start,...result.timing});}finally{client.dispose();}
  }
  return {size,samples};
 });
 console.log('R16_MATCHED_HYDRATION '+JSON.stringify(hydrationComparison));
 // Real production app shell (not the renderer-only fixture).
 const full=await context.newPage(),appErrors=[],failedRequests=[];
 full.on('pageerror',e=>appErrors.push(e.message));
 full.on('requestfailed',req=>failedRequests.push({url:req.url(),reason:req.failure()?.errorText}));
 const start=Date.now();
 try{
  await full.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded',timeout:60000});
  await full.waitForFunction(()=>Boolean(window.__viewerShell?.renderer&&window.__viewerShell?.getRouteEngine?.()),{},{timeout:60000});
  const bootMs=Date.now()-start;await full.locator('#hifi-btn-piping').click();
   // Exercise the actual modeless settings UI and durable browser storage.
   await full.getByRole('button',{name:'Runtime settings',exact:true}).click();
   const settingsDialog=full.getByRole('dialog').filter({hasText:'Engineering runtime settings'});
   const capacity=settingsDialog.getByLabel('Maximum concurrent engineering jobs');
   const original=await capacity.inputValue();
   await capacity.fill('2');await settingsDialog.getByRole('button',{name:'Apply',exact:true}).click();
   const saved=await full.evaluate(()=>JSON.parse(localStorage.getItem('engineering.runtime.settings.v1')));
   if(saved.maxWorkers!==2)throw Error('Runtime UI setting not persisted');
   await settingsDialog.getByRole('button',{name:'Close',exact:true}).click();
   await full.getByRole('button',{name:'Runtime settings',exact:true}).click();
   if(await capacity.inputValue()!=='2')throw Error('Runtime setting lost on reopening');
   await capacity.fill(original);await settingsDialog.getByRole('button',{name:'Apply',exact:true}).click();
   await settingsDialog.getByRole('button',{name:'Close',exact:true}).click();
   console.log('F02_RUNTIME_SETTINGS_UI '+JSON.stringify({stored: saved.maxWorkers,restored: Number(original)}));
   await full.getByRole('button',{name:'Project defaults',exact:true}).click();
   const defaultsDialog=full.getByRole('dialog').filter({hasText:'Project engineering defaults'});
   await defaultsDialog.getByLabel('Nominal pipe size').fill('150');
   await defaultsDialog.getByLabel('Outside diameter (mm)').fill('168.3');
   await defaultsDialog.getByLabel('Wall thickness (mm)').fill('7.11');
   await defaultsDialog.getByRole('button',{name:'Apply project defaults'}).click();
   await full.waitForFunction(()=>window.__viewerShell.getRouteEngine().getProjectDefaults().odMm===168.3);
   await defaultsDialog.getByRole('button',{name:'Close',exact:true}).click();
   await full.getByRole('button',{name:'Project defaults',exact:true}).click();
   if(await defaultsDialog.getByLabel('Outside diameter (mm)').inputValue()!=='168.3')throw Error('Project default not retained');
   await defaultsDialog.getByLabel('Nominal pipe size').fill('');
   await defaultsDialog.getByLabel('Outside diameter (mm)').fill('');
   await defaultsDialog.getByLabel('Wall thickness (mm)').fill('');
   await defaultsDialog.getByRole('button',{name:'Apply project defaults'}).click();
   await full.waitForFunction(()=>Object.keys(window.__viewerShell.getRouteEngine().getProjectDefaults()).length===0);
   await defaultsDialog.getByRole('button',{name:'Close',exact:true}).click();
   console.log('F05_PROJECT_DEFAULTS_UI '+JSON.stringify({configuredOd:168.3,cleared:true}));
  const app=await full.evaluate(async()=>{
   const e=window.__viewerShell.getRouteEngine(),r=window.__viewerShell.renderer,debugStart=window.__debugRenderCount?.()||0;
   const points=Array.from({length:1001},(_,i)=>({x:i*100,y:0,z:0})),id='full-ui-route';
   await e.executePrepared([{type:'ROUTE_POLYLINE_CREATE',payload:{routeId:id,points,spec:{size:'150'}}}]);
   const node=e.getRoutes().find(v=>v.id===id).nodes[500].id,times=[];
   for(let i=0;i<5;i++){const t=performance.now();await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:node,dz:i%2?-50:50}}]);const commitMs=performance.now()-t,profile=e.getLastProfile();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);times.push({commitMs,publishedFrameMs:performance.now()-t,profile});}
   const debugHiddenRenders=(window.__debugRenderCount?.()||0)-debugStart;
   if(debugHiddenRenders)throw Error('Hidden Debug view rendered '+debugHiddenRenders+' times');
   if(r._pipeBatches.size!==1000)throw Error('Full app did not render authored pipes');
   const before=e.getRoutes().find(v=>v.id===id).nodes[500].z;
   if(!await e.undoAsync()||!await e.redoAsync()||e.getRoutes().find(v=>v.id===id).nodes[500].z!==before)throw Error('Full app history failed');
   return {times,debugHiddenRenders,pipeCount:r._pipeBatches.size,before};
  });
  await full.locator('#hifi-btn-toggle-stick').click();await full.locator('#hifi-btn-mode-3d').click();
  await full.locator('#hifi-tab-debug').click();await full.waitForFunction(()=>window.__debugRenderCount?.()>0);
  await full.locator('#hifi-tab-viewer').click();
  assert.deepEqual(appErrors,[]);console.log('R11_FULL_APP '+JSON.stringify({bootMs,...app,failedRequests}));
  const selectionRun=await full.evaluate(async()=>{
   const shell=window.__viewerShell,e=shell.getRouteEngine(),c={id:'E-selected-solid',type:'DERIVED-SOLID',geometry:{origin:{x:1000,y:2000,z:3000},solidMesh:{version:1,operation:'union',operands:['a','b'],positionsMm:[0,0,0,100,0,0,0,100,0,0,0,100],indices:[0,2,1,0,1,3,1,2,3,0,3,2],basis:'selection fixture'}},attributes:{}};
   await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[c]}});shell.selectComponent(e.getDerivedComponents().find(x=>x.id===c.id),null,'browser-selection-falsifier');
   await e.executeAsync({type:'TRANSFORM_DERIVED_SOLID',payload:{id:c.id,operation:'translate',delta:{x:20,y:0,z:0}}});
   const selected=()=>window.__viewerShell.getSelectedComponent?.()||window.__viewerShell.selectedComponent;
   if(selected()?.geometry.origin.x!==1020||!shell.renderer._selectedEntityIds.includes(c.id)||!shell.renderer._highlighter.hasEntityId(c.id))throw Error('Selected record stale after mutation: '+JSON.stringify({origin:selected()?.geometry.origin,selectedIds:shell.renderer._selectedEntityIds,highlighted:[...shell.renderer._highlighter.entityIds()],domain:shell.getDomain()?.name}));
   await e.undoAsync();if(selected()?.geometry.origin.x!==1000)throw Error('Selected record stale after undo');
   await e.redoAsync();if(selected()?.geometry.origin.x!==1020)throw Error('Selected record stale after redo');
   await e.executeAsync({type:'DELETE_COMPONENT',payload:{id:c.id}});if(selected()||shell.renderer._selectedEntityIds.includes(c.id))throw Error('Removed selected record retained');
   return {mutation:true,undo:true,redo:true,delete:true};
  });console.log('E01_FULL_SELECTION '+JSON.stringify(selectionRun));

  // Exercise the real viewer inspector controls, after the timed workload.
  const uiFixture=await full.evaluate(async()=>{
   const shell=window.__viewerShell,e=shell.getRouteEngine(),a='browser-join-A',b='browser-join-B';
   for(const [id,points] of [[a,[{x:0,y:10000,z:0},{x:1000,y:10000,z:0}]],[b,[{x:1000,y:10000,z:0},{x:2000,y:10000,z:0}]]])await e.executePrepared([{type:'ROUTE_POLYLINE_CREATE',payload:{routeId:id,points,spec:{size:'100'}}}]);
   const ra=e.getRoutes().find(r=>r.id===a),rb=e.getRoutes().find(r=>r.id===b),pipe=e.getDerivedComponents().find(c=>c.attributes?.ROUTE_ID===a&&c.attributes?.SEGMENT_ID===ra.segments[0].id);
   shell.selectComponent(pipe,null,'browser-engineering-inspector');return {a,b,aEnd:ra.nodes.at(-1).id,bStart:rb.nodes[0].id};
  });
  await full.getByText('Connections and component operations',{exact:true}).click();
  const network=full.getByText('Connected network',{exact:true}).locator('..');
  await network.locator('select').nth(0).selectOption(uiFixture.aEnd);
  await network.getByRole('button',{name:'Find nearby pipe ends',exact:true}).click();
  const target=network.locator('select').nth(1);
  await target.locator('option').filter({hasText:'browser-join'}).first().waitFor({state:'attached'});
  const match=await target.locator('option').evaluateAll(opts=>opts.find(o=>o.textContent.includes('browser-join'))?.value);
  if(match===undefined)throw Error('No actual indexed endpoint in join UI');
  await target.selectOption(match);await network.getByRole('button',{name:'Join selected routes',exact:true}).click();
  await full.waitForFunction(({a,b})=>{const routes=window.__viewerShell.getRouteEngine().getRoutes();return !routes.some(r=>r.id===b)&&routes.find(r=>r.id===a)?.segments.length===2;},uiFixture);
  await network.getByRole('button',{name:'Add waypoint',exact:true}).click();
  const waypoint=network.getByRole('button',{name:'Remove waypoint',exact:true}).locator('..');
  await waypoint.getByLabel('X',{exact:true}).fill('500');
  await waypoint.getByLabel('Y',{exact:true}).fill('10100');
  await waypoint.getByLabel('Z',{exact:true}).fill('0');
  await network.getByRole('button',{name:'Replace pipe span',exact:true}).click();
  await full.waitForFunction(({a})=>{const r=window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id===a);return r.segments.length===3&&r.nodes.some(n=>n.x===500&&n.y===10100&&n.z===0);},uiFixture);
  const verified=await full.evaluate(async({a,b})=>{const e=window.__viewerShell.getRouteEngine();const undoSpan=await e.undoAsync(),undoJoin=await e.undoAsync();return {undoSpan,undoJoin,restored:e.getRoutes().filter(r=>[a,b].includes(r.id)).length};},uiFixture);
  assert.deepEqual(verified,{undoSpan:true,undoJoin:true,restored:2});assert.deepEqual(appErrors,[]);
  console.log('F01_JOIN_SPAN_UI '+JSON.stringify({joined:true,replaced:true,...verified}));
 }catch(e){console.log('R11_FULL_APP_FAILURE '+JSON.stringify({error:e.message,appErrors,failedRequests:failedRequests.slice(0,12)}));throw e;}
 finally{await full.close();}
 const {runLinkedOverviewBrowser}=await import('./engineering-ir44-linked-browser.mjs');console.log('IR44_LINKED_BROWSER '+JSON.stringify(await runLinkedOverviewBrowser(page)));
 const {runFullOverviewBrowser}=await import('./engineering-ir45-full-overview-browser.mjs');console.log('IR45_FULL_OVERVIEW '+JSON.stringify(await runFullOverviewBrowser(context,address)));
 const {runIr47DesignerBrowser}=await import('./engineering-ir47-designer-browser.mjs');console.log('IR47_DESIGNER '+JSON.stringify(await runIr47DesignerBrowser(context,address)));
 const {runIr48LifecycleBrowser}=await import('./engineering-ir48-lifecycle-browser.mjs');console.log('IR48_LIFECYCLE '+JSON.stringify(await runIr48LifecycleBrowser(context,address)));
 const {runConnectedEquipmentRecovery}=await import('./engineering-ir49-connected-equipment-browser.mjs');console.log('IR49_CONNECTED_RECOVERY '+JSON.stringify(await runConnectedEquipmentRecovery(context,address)));
 const {runIrNativeExchange}=await import('./engineering-ir-native-exchange-browser.mjs');console.log('IR_NATIVE_BROWSER '+JSON.stringify(await runIrNativeExchange(page)));
 const {runDesignerCatalogueBrowser}=await import('./engineering-cat02-browser.mjs');console.log('CAT02_BROWSER '+JSON.stringify(await runDesignerCatalogueBrowser(context,address)));
 const {runClassBranchPreviewBrowser}=await import('./engineering-cm-a12-browser.mjs');console.log('CM_A12_CLASS_BRANCH_BROWSER '+JSON.stringify(await runClassBranchPreviewBrowser(context,address)));
 const cm11=await context.newPage();try{await cm11.goto(address);const {runCm11OccurrenceScale}=await import('./engineering-cm11-occurrence-scale.mjs');console.log('CM11_OCCURRENCE_SCALE '+JSON.stringify(await runCm11OccurrenceScale(cm11)));}finally{await cm11.close();}
 const {runCm20RecoveryReads}=await import('./engineering-cm20-recovery-reads.mjs');console.log('CM20_RECOVERY_READS '+JSON.stringify(await runCm20RecoveryReads(context,address)));
 const {runCm22ContactBrowser}=await import('./engineering-cm22-contact-browser.mjs');console.log('CM22_CONTACT_UI '+JSON.stringify(await runCm22ContactBrowser(context,address)));
 const {runLafeaExportBrowser}=await import('./engineering-lafea-export-browser.mjs');console.log('LAFEA_UI_DOWNLOAD '+JSON.stringify(await runLafeaExportBrowser(context,address)));
 const {runCm10SourceDeliverables}=await import('./engineering-cm10-native-browser.mjs');console.log('CM10_NATIVE_SOURCE '+JSON.stringify(await runCm10SourceDeliverables(page)));
 const {runCm15OccurrenceDownload}=await import('./engineering-cm15-mto-browser.mjs');console.log('CM15_OCCURRENCE_DOWNLOAD '+JSON.stringify(await runCm15OccurrenceDownload(context,address)));
 const {runCmA5CatalogueBrowser}=await import('./engineering-cm-a5-browser.mjs');console.log('CM_A5_CATALOGUE_BROWSER '+JSON.stringify(await runCmA5CatalogueBrowser(context,address)));
 const scale=await context.newPage();try{await scale.goto(address);const large=await scale.evaluate(async()=>{const {runLargeInventoryBenchmark}=await import('/tests/engineering-b3-browser-scale.mjs');return runLargeInventoryBenchmark();});console.log('B3_LARGE_INVENTORY '+JSON.stringify(large));}finally{await scale.close();}
 const {runConcurrentRecovery,runMeshAssetRecovery}=await import('./engineering-b4-recovery-browser.mjs');console.log('D02_MESH_ASSET_RECOVERY '+JSON.stringify(await runMeshAssetRecovery(page)));console.log('B4_CONCURRENT_RECOVERY '+JSON.stringify(await runConcurrentRecovery(context,address)));
 const {runBatchCApplication}=await import('./engineering-batch-c-browser.mjs');console.log('C04_LIVE_UI '+JSON.stringify(await runBatchCApplication(context,address)));
 const {runConnectedNativeExchange}=await import('./engineering-connected-native-browser.mjs');console.log('CONNECTED_NATIVE '+JSON.stringify(await runConnectedNativeExchange(page)));
 const {runIntelligentDxfBrowser}=await import('./engineering-ir17-dxf-browser.mjs');console.log('IR17_DXF_UI '+JSON.stringify(await runIntelligentDxfBrowser(context,address)));
 const {runIndustrialNativeExchange}=await import('./engineering-ir13-industrial-browser.mjs');console.log('IR13_INDUSTRIAL_SUMMARY '+JSON.stringify(await runIndustrialNativeExchange(page)));
 const fileTransport=await page.evaluate(async()=>{const {EngineeringProjectClient}=await import('/runtime/engineering/project-client.js'),{serializeEngineeringExport}=await import('/formats/engineering/export-snapshot.js'),{industrialNativeModels}=await import('/tests/engineering-ir13-industrial-fixtures.mjs');const snapshot={model:industrialNativeModels()[0].model},client=new EngineeringProjectClient(),results=[];try{for(const kind of ['pcf','dxf','uxml']){try{const result=await client.exportFile(kind,snapshot,{parts:kind==='pcf'});const expected=serializeEngineeringExport(kind,snapshot).text,actual=result.blob?await result.blob.text():result.fileParts?await new Blob(result.fileParts).text():new TextDecoder().decode(result.bytes);const canonicalXml=text=>{const d=new DOMParser().parseFromString(text,'application/xml'),h=d.querySelector('Header');if(!h||d.querySelector('parsererror'))throw Error('Invalid UXML');const data=JSON.parse(h.getAttribute('data'));delete data.createdAt;h.setAttribute('data',JSON.stringify(data));return new XMLSerializer().serializeToString(d);};results.push({kind,transport:result.transport,byteEqual:actual===expected,semanticEqual:kind==='uxml'?canonicalXml(actual)===canonicalXml(expected):actual===expected,byteLength:result.blob?.size??result.bytes?.byteLength??result.fileParts?.reduce((n,p)=>n+p.byteLength,0)});}catch(e){results.push({kind,transport:'error',message:e.message});}}const pending=client.exportFile('pcf',snapshot,{parts:true});client.dispose();try{await pending;results.push({kind:'dispose',rejected:false});}catch(e){results.push({kind:'dispose',rejected:true,message:e.message});}return results;}finally{client.dispose();}});console.log('IR15_FILE_TRANSPORT '+JSON.stringify(fileTransport));
 const {runFullApplicationScale}=await import('./engineering-b4-full-scale.mjs');console.log('B4_FULL_SCALE '+JSON.stringify(await runFullApplicationScale(context,address)));
 const {runMixedApplicationScale}=await import('./engineering-c07-mixed-scale.mjs');console.log('C07_MIXED_SUMMARY '+JSON.stringify(await runMixedApplicationScale(context,address)));
 await context.close();}
}finally{await browser?.close();await new Promise(r=>server.close(r));}
