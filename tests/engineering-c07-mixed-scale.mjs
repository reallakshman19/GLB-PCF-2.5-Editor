// Explicit synthetic engineering workload. Every authored span/attachment
// is rendered by the production application; not an inventory-only proxy.
export async function runMixedApplicationScale(context,address){
 const results=[];
 for(const count of [10000,50000,100000,500000]){
  const page=await context.newPage(),errors=[],heapSamples=[];let cdp=null;page.on('pageerror',e=>errors.push(e.message));
  try{
   cdp=await context.newCDPSession(page).catch(()=>null);
   await page.exposeFunction('__mixedHeapProbe',async phase=>{try{const heap=await cdp?.send('Runtime.getHeapUsage');heapSamples.push({phase,...(heap||{unavailable:true})});}catch(e){heapSamples.push({phase,unavailable:true,reason:e.message});}});
   await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded',timeout:60000});
   await page.waitForFunction(()=>Boolean(window.__viewerShell?.renderer&&window.__viewerShell?.getRouteEngine?.()),{},{timeout:60000});
   await page.locator('#hifi-btn-piping').click();
   const result=await page.evaluate(async count=>{
    const shell=window.__viewerShell,e=shell.getRouteEngine(),r=shell.renderer,now=()=>performance.now(),frame=()=>new Promise(requestAnimationFrame),probe=phase=>window.__mixedHeapProbe(phase);
    await probe('beforeFixture');
    const routes=[],components=[],point=(x,y,z=0)=>({x,y,z});
    for(let j=0;j<count/1000;j++){
     const y=j*1200,z=j%4*3000,id='mixed-'+j, nodes=[],segments=[],engineering=[];
     for(let i=0;i<=1000;i++)nodes.push({id:'n'+i,x:i*500,y,z});
     for(let i=0;i<1000;i++)segments.push({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'});
     for(const i of [100,500,900])engineering.push({id:id+'-support-'+i,type:'SUPPORT',anchor:{segmentId:'s'+i,fraction:.5},payload:{id:id+'-support-'+i,component:'SUPPORT',supportType:'REST',supportProfile:'RECTANGULAR_PLATE',supportPlateLengthMm:250,supportPlateWidthMm:200,supportPlateThicknessMm:20,supportPlateOffsetMm:-75,supportPlateAzimuthDeg:0},lastPoint:point(i*500+250,y,z)});
     routes.push({id,nodes,segments,engineering,spec:{size:'100',odMm:114.3,wallThicknessMm:6,material:'CS',materialDensityKgM3:7850,insulationThickness:0}});
     // Dedicated fitting test stations away from pipe runs. Source dimensions
     // are explicit synthetic fixture values, never application defaults.
     const fitting=(type,suffix,g)=>components.push({id:id+'-'+suffix,type,geometry:g,attributes:{SOURCE:'mixed-scale-fixture'},metadata:{source:{fixture:true},warnings:[]}});
     const x=501000;
     fitting('VALVE','valve',{ep1:point(x,y,z),ep2:point(x+300,y,z),origin:point(x+150,y,z),faceToFaceMm:300,valveProfile:'SECTIONED',valveSections:'0,120,100;50,120,90;100,200,80;200,200,80;250,120,90;300,120,100'});
     fitting('REDUCER','reducer',{ep1:point(x+500,y,z),ep2:point(x+700,y,z),origin:point(x+600,y,z),odMm:200,wallThicknessMm:10,reducerSmallOdMm:100,reducerSmallWallThicknessMm:5});
     fitting('TEE','tee',{ep1:point(x+900,y,z),ep2:point(x+1500,y,z),origin:point(x+1200,y,z),bp:point(x+1200,y+300,z),odMm:200,wallThicknessMm:10,branchOdMm:100,branchWallThicknessMm:5});
    }
    const model={routes,components,guides:[],connections:[]},expected=count+routes.length*3+components.length;
    await probe('fixtureBuilt');const t=now();r.applyVisualProfile('draft2d');e.replaceProject({model,selection:{activeRouteId:routes[0].id,ids:[routes[0].id]}});r.renderNow();
    const load2dMs=now()-t;if(r._pipeBatches.size!==count||r._compIndex.size!==expected)throw Error('Mixed 2D publication mismatch '+r._pipeBatches.size+' / '+r._compIndex.size+' expected '+expected);
    await probe('2dPublished');const s=now();r.applyVisualProfile('3d');r.renderNow();const load3dMs=now()-s;
    if(r._pipeBatches.size!==count||r._compIndex.size!==expected)throw Error('Mixed 3D publication mismatch');
    await probe('3dProfilePublished');const ready=now();while(r._liveFittings?.running||r._liveFittings?.pending.size){if(now()-ready>120000)throw Error('Fitting publication did not finish within measurement window');await new Promise(resolve=>setTimeout(resolve,100));}
    const fittingReadyMs=now()-ready;r.renderNow();const fittingOverview=r._componentRoots.overview?.visibleCount??0;
     const labelPolicy=r._labelPublication.policy,skippedBefore=r._labelPublication.stats.skipped;r.renderNow();
     if(!labelPolicy?.dedicated||!r._labelPublication.stats.scanned||r._labelPublication.stats.skipped<=skippedBefore)throw Error('Production piping label virtualization not active: '+JSON.stringify({dedicated:labelPolicy?.dedicated,domain:r._lastDomain?.name,cad:r._isCadMode,overlays:[...r._externalOverlays].map(g=>({name:g.name,cadOnly:r._cadOnlyOverlays.has(g),visible:g.visible})),stats:r._labelPublication.stats,skippedBefore}));
    const physicalShapes=new Set();let physicalFittings=0;for(const c of components){const mesh=[...(r._componentRoots.roots.get(c.id)||[])].find(n=>n.isMesh);if(!mesh?.geometry.userData.physicalWall)throw Error('Mixed detailed physical fitting not published: '+c.id);physicalShapes.add(mesh.geometry);physicalFittings++;}
    await probe('fittingsPublished');let coldScopedEdit=null;
     if(count===500000){const route=e.getRoutes()[0],other=e.getRoutes()[1],t=now();await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:route.id,nodeId:'n400',dz:25}}]);coldScopedEdit={ms:now()-t,...e.getLastProfile()};if(coldScopedEdit.authority!=='cold-scoped-preparation'||e.getRoutes()[1]!==other||e.getRoutes()[0].nodes[400].z!==25||!e.undo())throw Error('Cold scoped edit/undo mismatch');}
     const warmStart=now(),warm=await e.warmActiveRoute({foreground:true}),warmMs=now()-warmStart,authorityWarmProfile=e.getAuthorityWarmProfile?.(),edits=[];
    await probe('authorityReady');
    for(let i=0;i<4;i++){
     const other=e.getRoutes()[1],base=shell.getScenePublicationStats(),t=now();
     await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:routes[0].id,nodeId:'n500',dz:i%2?-50:50}}]);
     const commitMs=now()-t,profile=e.getLastProfile();await frame();await frame();
     const route=e.getRoutes()[0],actual=route.nodes[500].z;
     if(actual!==(i%2?0:50)||e.getRoutes()[1]!==other||r._pipeBatches.size!==count)throw Error('Mixed edit or unchanged record mismatch');
     edits.push({commitMs,publishedFrameMs:now()-t,authority:profile?.authority,profile,frameProfile:r._lastFrameProfile,sceneMaterializations:shell.getScenePublicationStats().materializations-base.materializations});
    }
    const undo=await e.undoAsync(),redo=await e.redoAsync();if(!undo||!redo||e.getRoutes()[0].nodes[500].z!==0)throw Error('Mixed history mismatch');
    await probe('historyReplayed');let interactionSamples=[];if(count<=100000){const {createSceneOverviewCache}=await import('/js/ui/designer-scene-overview.js'),cache=createSceneOverviewCache(),model=e.getState().model,layer=cache.layer(model,'xy',320,220,'#888');for(let i=0;i<120;i++){const item=layer.items[(i*7919)%layer.items.length],x=(item.points[0][0]+item.points[1][0])/2,y=(item.points[0][1]+item.points[1][1])/2,t=now(),hits=layer.pick(x,y,1);if(!hits.some(h=>h.routeId===item.row.routeId&&h.componentId===item.row.componentId))throw Error('Mixed scene selection identity missing');interactionSamples.push(now()-t);}await probe('linkedPicker');}
    const {compareOverviewFrames}=await import('/tests/engineering-f04-frame-comparison.mjs'),overviewComparison=await compareOverviewFrames(r,frame);await probe('overviewCompared');return {interactionSamples,overviewComparison,pipeCount:count,expectedComponents:expected,actualComponents:r._compIndex.size,routeCount:routes.length,authoredSupports:routes.length*3,authoredFittings:components.length,load2dMs,load3dMs,fittingReadyMs,fittingTotal3dPublicationMs:load3dMs+fittingReadyMs,fittingOverview,fittingOverviewStats:{...r._componentRoots.overview?.stats,picking:{...r._componentRoots.overview.pickIndex.stats}},fittingInstanceStats:{...r._componentRoots.overview.instances.stats,active:r._componentRoots.overview.instances.entries.size,pages:r._componentRoots.overview.instances.pages.size},labelPublicationStats:{...r._labelPublication.stats},labelPolicy:{dedicated:r._labelPublication.policy?.dedicated,spacing:r._labelPublication.policy?.spacing,authored:r._labelPublication.supports.size,cadOnlyOverlays:r._cadOnlyOverlays.size,externalOverlays:r._externalOverlays.size},coldScopedEdit,physicalFittings,distinctFittingGeometries:physicalShapes.size,warm,warmMs,authorityWarmProfile,edits,fittingStats:{...r._liveFittings?.stats,...r._liveFittings?.shapes.stats(),...r._liveFittings?.materials.stats()},pipeOverviewChunks:r._pipeBatches.overview?.chunks.size,pipePhysicalPages:r._pipeBatches.pages?.size,pipeOverviewStats:{...r._pipeBatches.overview?.stats},drawCalls:r._renderer.info.render.calls,triangles:r._renderer.info.render.triangles,lines:r._renderer.info.render.lines,undo,redo};
   },count);
   if(errors.length)throw Error('Mixed application errors '+JSON.stringify(errors));
   const measured={...result,mainRendererHeapSamples:heapSamples};console.log('C07_MIXED_SCALE '+JSON.stringify(measured));results.push({count,complete:true,...measured});
  }catch(e){const failure={count,complete:false,error:e.message,pageErrors:errors,mainRendererHeapSamples:heapSamples};console.log('C07_MIXED_SCALE '+JSON.stringify(failure));results.push(failure);}
  finally{await cdp?.detach().catch(()=>{});await page.close().catch(()=>{});}
 }
 return results;
}
