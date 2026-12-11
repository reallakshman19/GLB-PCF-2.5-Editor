// Full application / real Chromium, actual native model, live canvas and shared
// commands. Analytical fixture. Setup/history cleanup are counted separately.
export async function runUxmlInteractionScale(context,address){
 const out=[];
 for(const count of [10000,50000,100000]){
  const page=await context.newPage(),errors=[];let cdp=null;page.on('pageerror',e=>errors.push(e.message));
  try{
   cdp=await context.newCDPSession(page).catch(()=>null);
   await page.exposeFunction('__uxmlHeap',async phase=>{try{const before=await cdp?.send('Runtime.getHeapUsage');if(phase==='after-close')await cdp?.send('HeapProfiler.collectGarbage');return {phase,...(await cdp?.send('Runtime.getHeapUsage')||{unavailable:true}),...(phase==='after-close'?{beforeGC:before}: {})};}catch(e){return {phase,unavailable:true,reason:e.message};}});
   await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded',timeout:60000});
   await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),{},{timeout:60000});await page.locator('#hifi-btn-piping').click();
   const result=await page.evaluate(async count=>{
    const shell=window.__viewerShell,e=shell.getRouteEngine(),renderer=shell.renderer;
    const {uxmlScaleSource}=await import('/tests/engineering-uxml-scale-source.mjs'),{cegToUxmlBlob,uxmlBlobToCeg}=await import('/formats/uxml/ceg-uxml-bridge.js'),{hydrateEditableUxml}=await import('/formats/uxml/editable-uxml-import.js');
    const {createCatalogueLibrary}=await import('/data/catalogue/library.js'),{catalogueOccurrencePayload}=await import('/core/engineering/catalogue-authoring.js'),{catalogueReplacement}=await import('/data/catalogue/replacement.js');
    const require=(v,m)=>{if(!v)throw Error(m);},frame=()=>new Promise(requestAnimationFrame),memory=[],samples=[],rid=i=>'uxml:P'+i,route=i=>e.getRoutes().find(r=>r.id===rid(i));
    const fixture=await (await fetch('/tests/fixtures/phase08-editor-native-ceg.json')).json(),lib=createCatalogueLibrary(),valves=await lib.loadFamily('VALVE');
    let valve,alternative;for(const v of valves){if(v.size!=='100'||!(v.length>0&&v.length<450)||lib.hasConflict(v.id))continue;const a=valves.find(x=>x.id!==v.id&&x.size===v.size&&x.rating===v.rating&&x.endType===v.endType&&x.facing===v.facing&&x.length>0&&x.length<450&&Math.abs(x.length-v.length)>1&&!lib.hasConflict(x.id));if(a){valve=v;alternative=a;break;}}
    require(valve&&alternative,'Actual matching DN100 catalogue valve pair unavailable');
    memory.push(await window.__uxmlHeap('before-import'));
    let graph=uxmlScaleSource(count,{isolatedHead:20});graph.components.S1=fixture.components.S1;for(const id of fixture.components.S1.anchorIds)graph.anchors[id]=fixture.anchors[id];
    // Use explicit physical pipe data from the catalogue on the working route.
    const pipes=await lib.loadFamily('PIPE'),pipe=pipes.find(p=>p.size==='100'&&p.odMm>0&&p.wallThicknessMm>0&&!lib.hasConflict(p.id));require(pipe,'Actual DN100 pipe row unavailable');
    graph.components.P1.derived.engineeringGeometry={odMm:pipe.odMm,wallThicknessMm:pipe.wallThicknessMm};graph.components.P1.attributes={...graph.components.P1.attributes,SIZE:'DN 100',SCHEDULE:pipe.schedule};
    const start=performance.now();let blob=cegToUxmlBlob(graph);graph=null;
    let parsed=await uxmlBlobToCeg(blob,{skipCatalogueEnrichment:true}),project=hydrateEditableUxml(parsed,'UXML mixed scale',{takeOwnership:true}).project;blob=null;parsed=null;
    e.replaceProject(project,{takeFreshUxmlModelOwnership:true});project=null;renderer.applyVisualProfile('draft2d');renderer.renderNow();await frame();
    require(e.getRoutes().length===count,'Native scale hydration lost spans');require(renderer._pipeBatches.size===count,'Native canvas lost pipe spans');
    let source=e.getState().model.uxmlSource,unrelated=route(count-1);const initialConnections=e.getState().model.connections.length,importMs=performance.now()-start;
    memory.push(await window.__uxmlHeap('after-import'));
    const measure=async(group,action,fn,check)=>{const t=performance.now();await fn();const commitMs=performance.now()-t,profile=e.getLastProfile();await frame();await frame();require(check(),'Operation mismatch '+action);require(route(count-1)===unrelated,'Unrelated route identity changed '+action);require(e.getState().model.uxmlSource===source,'Source provenance identity changed '+action);samples.push({group,action,commitMs,publishedFrameMs:performance.now()-t,authority:profile?.authority??null,...(group!=='selection/navigation'&&profile?{profile:{hydrationMs:profile.hydrationMs??null,workerMs:profile.workerMs??null,publicationMs:profile.publicationMs??null,metricsMs:profile.metricsMs??null,subscriberMs:profile.subscriberMs??null,totalMs:profile.totalMs??null}}:{})});};
    const command=(type,payload)=>e.executeAsync({type,payload}),undo=async()=>require(await e.undoAsync(),'Undo unavailable'),redo=async()=>require(await e.redoAsync(),'Redo unavailable');
    // Selection/navigation: actual canvas selection and published renderer state.
    for(let i=0;i<20;i++){const id=rid(i),c=e.getDerivedComponents().find(c=>c.attributes?.ROUTE_ID===id);require(c,'Native canvas component missing '+id);await measure('selection/navigation','select '+id,()=>{shell.selectComponent(c,null,'uxml-scale');if(i%2===0)shell.setView('plan');},()=>shell.getSelectedComponent()?.id===c.id);}
    // 10 actual move and 10 stretch commands, absolute physical checks.
    for(let i=0;i<20;i++){const type=i%2?'ROUTE_STRETCH':'ROUTE_NODE_MOVE',before=route(0).nodes.find(n=>n.id==='out').x,dx=i%2?-10:10;await measure('move/stretch',type,()=>command(type,{routeId:rid(0),nodeId:'out',dx}),()=>route(0).nodes.find(n=>n.id==='out').x===before+dx);}
    // 10 split and 10 endpoint shortening operations. Undo is setup, not
    // counted as a second split or trim operation.
    for(let i=0;i<10;i++){await measure('split/trim','split',()=>command('ROUTE_SPLIT_SEGMENT',{routeId:rid(0),segmentId:'source',point:{x:400,y:0,z:0}}),()=>route(0).segments.length===2);await undo();
     await measure('split/trim','shorten endpoint',()=>command('ROUTE_SEGMENT_EDIT',{routeId:rid(0),segmentId:'source',endpoint:'to',absolute:{x:900,y:0,z:0}}),()=>route(0).nodes.find(n=>n.id==='out').x===900);await undo();}
    for(let i=0;i<10;i++){const id='uxml-scale-valve-'+i;await measure('fitting insertion/replacement','insert '+valve.id,()=>command('INSERT_PIPE_ATTACHMENT',{...catalogueOccurrencePayload(valve),component:'VALVE',id,routeId:rid(1),segmentId:'source',stationMm:500}),()=>route(1).engineering.some(x=>x.id===id&&x.ports?.runIn&&x.ports?.runOut));
     const component=e.getDerivedComponents().find(c=>c.id===id);require(component,'Inserted valve projection missing');const replacement=catalogueReplacement(alternative,component).payload;
     await measure('fitting insertion/replacement','replace '+alternative.id,()=>command('REPLACE_PIPE_FITTING',{...replacement,placementMode:'centre'}),()=>route(1).engineering.some(x=>x.id===id&&x.payload.catalogueRecordId===alternative.id));await undo();await undo();}
    for(let i=0;i<10;i++){const value='SCALE-'+i;await measure('property/support','property',()=>command('SET_ENGINEERING_PROPERTY',{routeId:rid(0),segmentId:'source',key:'isonote',value}),()=>route(0).segments[0].properties.isonote===value);
     const before=e.getInlineComponents().find(c=>c.id==='S1')?.metadata?.restraints?.length||0;await measure('property/support','signed support restraint',()=>command('SET_INLINE_SUPPORT_RESTRAINT',{id:'S1',action:'add',fields:{kind:'GUIDE',frame:'GLOBAL',direction:'X-',gap:0,stiffness:500,unilateral:false}}),()=>e.getInlineComponents().find(c=>c.id==='S1')?.metadata?.restraints?.length===before+1);await undo();}
    for(let i=0;i<5;i++){await measure('delete/history','delete source pipe',()=>command('ROUTE_DELETE',{routeId:rid(2)}),()=>!route(2));await measure('delete/history','undo',undo,()=>!!route(2));await measure('delete/history','redo',redo,()=>!route(2));await measure('delete/history','undo',undo,()=>!!route(2));}
    require(samples.length===120&&e.getState().model.connections.length===initialConnections,'Mixed scale operation/link count mismatch');
    memory.push(await window.__uxmlHeap('after-interactions'));const stats=group=>{const rows=samples.filter(s=>s.group===group),v=rows.map(s=>s.commitMs).sort((a,b)=>a-b);return {group,count:rows.length,p50:v[Math.ceil(v.length*.5)-1],p95:v[Math.ceil(v.length*.95)-1],max:v.at(-1)};};
    const summary=[...new Set(samples.map(s=>s.group))].map(stats);e.replaceProject({model:{routes:[],components:[],guides:[],connections:[]},selection:{ids:[]}});renderer.renderNow();await frame();require(renderer._pipeBatches.size===0,'Canvas retained source geometry');source=null;unrelated=null;memory.push(await window.__uxmlHeap('after-close'));return {count,importMs,samples,summary,memory,status:'PASS'};
   },count);
   if(errors.length)throw Error('Page errors '+JSON.stringify(errors));out.push(result);console.log('UXML_CANVAS_SCALE '+JSON.stringify(result));
  }catch(e){const result={count,status:'FAIL',error:e.message,errors};out.push(result);console.log('UXML_CANVAS_SCALE '+JSON.stringify(result));}
  finally{await cdp?.detach().catch(()=>{});await page.close();}
 }
 return out;
}
