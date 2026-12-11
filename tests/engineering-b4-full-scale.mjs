import {sampleChromiumProcesses} from './engineering-ir19-process-memory.mjs';
// The actual full application (not a substitute renderer) owns the routes,
// spatial index, history, recovery and WebGL scene for these scale samples.
export async function runFullApplicationScale(context,address,samples=30){
 const page=await context.newPage(),errors=[],heapSamples=[];let cdp=null,browserCdp=null;page.on('pageerror',e=>errors.push(e.message));
 try{
  cdp=await context.newCDPSession(page).catch(()=>null);browserCdp=await context.browser()?.newBrowserCDPSession().catch(()=>null);
  await page.exposeFunction('__designerHeapProbe',async phase=>{try{const h=await cdp?.send('Runtime.getHeapUsage');const sample={phase,...(h||{unavailable:true})};if(/beforeDesigner|afterReplacement|beforeNativeExport|afterNativeAndProject|lifecycle/.test(phase)){sample.chromiumProcesses=await sampleChromiumProcesses(browserCdp);sample.workerHeapSamples=await Promise.all(page.workers().map(async w=>{const url=w.url();try{const heap=await Promise.race([w.evaluate(()=>globalThis.performance?.memory?.usedJSHeapSize??null),new Promise(resolve=>setTimeout(()=>resolve(null),1000))]);return {url,heapBytes:heap,available:Number.isFinite(heap)};}catch(e){return {url,available:false,reason:e.message};}}));}heapSamples.push(sample);}catch(e){heapSamples.push({phase,unavailable:true,reason:e.message});}});
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>Boolean(window.__viewerShell?.renderer&&window.__viewerShell?.getRouteEngine?.()),{},{timeout:60000});
  await page.locator('#hifi-btn-piping').click();
  if(!Number.isInteger(samples)||samples<30||samples%2)throw Error('Use an even sample count of at least 30');
  const result=await page.evaluate(async(samples)=>{
   const shell=window.__viewerShell,e=shell.getRouteEngine(),r=shell.renderer,out=[];
   const frame=()=>new Promise(requestAnimationFrame),now=()=>performance.now(),heap=()=>performance.memory?.usedJSHeapSize??null;
   const stats=values=>{const a=[...values].sort((a,b)=>a-b);return {n:a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};};
   const gl=r._renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
   const environment={userAgent:navigator.userAgent,cores:navigator.hardwareConcurrency,webgl:gl.getParameter(gl.VERSION),gpuVendor:ext?gl.getParameter(ext.UNMASKED_VENDOR_WEBGL):null,gpuRenderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null};
   for(const count of [10000,50000,100000]){
    const {mixedFullApplicationModel}=await import('/tests/engineering-ir19-mixed-model.mjs'),{model,loops,branches}=mixedFullApplicationModel(count),routes=model.routes;
    r.applyVisualProfile('draft2d');let t=now();e.replaceProject({model,selection:{activeRouteId:routes[0].id,ids:[routes[0].id]}});r.renderNow();const load2dMs=now()-t;
    if(r._pipeBatches.size!==count)throw Error('Full application 2D pipe count mismatch');
    t=now();r.applyVisualProfile('3d');r.renderNow();const load3dMs=now()-t;
    if(r._pipeBatches.size!==count)throw Error('Full application 3D pipe count mismatch');
    t=now();await e.warmActiveRoute();const warmMs=now()-t,edits=[],heapBefore=heap();
    for(let i=0;i<samples;i++){
     const before=e.getRoutes()[1],publicationBefore=shell.getScenePublicationStats(),t=now();await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:routes[0].id,nodeId:'n500',dz:i%2?-50:50}}]);const commitMs=now()-t,profile=e.getLastProfile();await frame();await frame();
     if(e.getRoutes()[1]!==before||r._pipeBatches.size!==count||e.getRoutes()[0].nodes[500].z!==(i%2?0:50))throw Error('Full application local edit changed unrelated route or count');
     const publicationAfter=shell.getScenePublicationStats();
     if(publicationAfter.materializations!==publicationBefore.materializations)throw Error('Hidden-debug local edit materialized whole scene');
     edits.push({heapBytes:heap(),commitMs,publishedFrameMs:now()-t,profile,frameProfile:r._lastFrameProfile,sceneMaterializations:publicationAfter.materializations-publicationBefore.materializations});
    }
    if(!await e.undoAsync()||e.getRoutes()[0].nodes[500].z!==50||!await e.redoAsync()||e.getRoutes()[0].nodes[500].z!==0)throw Error('Full scale history mismatch');
    const {createCatalogueLibrary}=await import('/data/catalogue/library.js'),{createDiscoveryIndex}=await import('/data/catalogue/discovery.js');let tSearch=now();const lib=createCatalogueLibrary(),rows=await lib.loadFamily('VALVE'),matches=createDiscoveryIndex(rows)({text:'gate class 150 raised face',size:'DN 100'});if(!matches.length)throw Error('Catalogue scale search returned no matching record');const searchMs=now()-tSearch;
    const {serializeProject,createProject,parseProject}=await import('/core/engineering/project-format.js');const tSave=now(),saved=serializeProject(createProject(e.getState()),{compact:true}),restored=parseProject(saved);if(restored.project.model.routes.reduce((n,r)=>n+r.segments.length,0)!==count)throw Error('Scale project save lost segments');const saveReloadMs=now()-tSave;
    const {runDesignerScaleOperations}=await import('/tests/engineering-designer-scale-operations.mjs');
    const operations=await runDesignerScaleOperations({shell,engine:e,renderer:r,count,samples,library:lib,valve:matches[0].row??matches[0],probe:phase=>window.__designerHeapProbe(count+':'+phase)});
    out.push({count,samples,loops,branches,explicitConnections:model.connections.length,operations,editCommit:stats(edits.map(e=>e.commitMs)),publishedFrame:stats(edits.map(e=>e.publishedFrameMs)),heapBefore,heapAfter:heap(),peakSampledJsHeap:edits.some(e=>e.heapBytes!==null)?Math.max(...edits.map(e=>e.heapBytes??0)):null,searchMs,saveReloadMs,saveBytes:new TextEncoder().encode(saved).length,environment,load2dMs,load3dMs,warmMs,edits,pages:r._pipeBatches.pages.size,drawCalls:r._renderer.info.render.calls,triangles:r._renderer.info.render.triangles,lines:r._renderer.info.render.lines,webglResourceCounts:{...r._renderer.info.memory},fittingOwnership:r._liveFittings?.shapes.stats()??null});
    const resources=()=>({webgl:{...r._renderer.info.memory},fittings:r._liveFittings?.shapes.stats()??null,material:r._liveFittings?.materials.stats()??null,pipeRecords:r._pipeBatches.size});
    r.applyVisualProfile('3d');r._liveFittings?.flushLocal();r.renderNow();const beforeClose=resources();await window.__designerHeapProbe(count+':lifecycleBeforeClose');
    e.replaceProject({model:{routes:[],components:[],guides:[],connections:[]},selection:{ids:[]}});await frame();r.renderNow();const afterClose=resources();await window.__designerHeapProbe(count+':lifecycleAfterClose');
    if(afterClose.pipeRecords!==0||afterClose.fittings?.liveMeshes>0||afterClose.fittings?.cachedShapes>0)throw Error('Closed project retained live fitting or pipe ownership');
    e.replaceProject(restored.project);r._liveFittings?.flushLocal();await frame();r.renderNow();const afterReopen=resources();await window.__designerHeapProbe(count+':lifecycleAfterReopen');
    if(afterReopen.pipeRecords!==count)throw Error('Resource lifecycle reopen lost pipe spans');
    e.replaceProject({model:{routes:[],components:[],guides:[],connections:[]},selection:{ids:[]}});await frame();r.renderNow();const finalClose=resources();await window.__designerHeapProbe(count+':lifecycleFinalClose');if(finalClose.pipeRecords!==0||finalClose.fittings?.liveMeshes>0||finalClose.fittings?.cachedShapes>0)throw Error('Repeated close retained geometry');out.at(-1).resourceLifecycle={beforeClose,afterClose,afterReopen,finalClose};
   }
   return out;
  },samples);
  if(errors.length)throw Error('Full scale page errors '+JSON.stringify(errors));
  return result.map(row=>({...row,mainRendererHeapSamples:heapSamples.filter(h=>h.phase.startsWith(row.count+':'))}));
 }finally{await cdp?.detach().catch(()=>{});await browserCdp?.detach().catch(()=>{});await page.close();}
}
