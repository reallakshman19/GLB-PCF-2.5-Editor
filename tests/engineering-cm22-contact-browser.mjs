import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
// Mounted application, actual pinned PIPE records, actual renderer capture,
// actual contact worker and downloaded report. Coordinates in authored mm.
export async function runCm22ContactBrowser(context,address){
 const output=[];
 for(let axis=0;axis<3;axis++){
  const page=await context.newPage();try{
   await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()),{},{timeout:60000});await page.locator('#hifi-btn-piping').click();
   const fixture=await page.evaluate(async axis=>{
    const {createCatalogueLibrary}=await import('/data/catalogue/library.js'),{pipeCatalogueProperties}=await import('/core/engineering/catalogue-authoring.js'),{createAuthoredEquipmentShell,createAuthoredNozzle,bindAuthoredNozzle}=await import('/core/engineering/authored-nozzle.js');
    const lib=createCatalogueLibrary(),rows=await lib.loadFamily('PIPE'),p=rows.filter(r=>r.odMm>=60&&r.odMm<=120&&r.wallThicknessMm>0&&r.schedule&&r.size).filter((r,i,a)=>a.findIndex(x=>x.size===r.size)===i)[axis];if(!p)throw Error('Pinned source pipe unavailable');
    const shell=window.__viewerShell,e=shell.getRouteEngine(),v=(x=0,y=0,z=0)=>axis===0?{x,y,z}:axis===1?{x:z,y:x,z:y}:{x:y,y:z,z:x},spec=pipeCatalogueProperties({},p);
    const create=async(id,points,s)=>{await e.executePrepared([{type:'ROUTE_POLYLINE_CREATE',payload:{routeId:id,points:points.map(q=>v(...q)),spec:s}}]);return e.getRoutes().find(r=>r.id===id);};
    const a=await create('A',[[700,0,750],[1200,0,750],[1700,0,750]],{...spec,insulationThickness:10});
    const b=await create('B',[[1200,p.odMm+20,750],[1700,p.odMm+20,750]],spec);
    const vessel=createAuthoredEquipmentShell({id:'S',equipment:'CM22',start:v(),end:v(0,0,1500),odMm:1000,wallThicknessMm:20}),nozzle=bindAuthoredNozzle(createAuthoredNozzle({id:'N',equipment:'CM22',tag:'N',shell:vessel,face:v(700,0,750),odMm:p.odMm,wallThicknessMm:p.wallThicknessMm,size:p.size}),{routeId:a.id,nodeId:a.nodes[0].id});
    await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[vessel,nozzle]}});
    const components=e.getDerivedComponents(),pipeIds=route=>components.filter(c=>c.attributes?.ROUTE_ID===route.id&&c.type==='PIPE').map(c=>c.id);
    const aa=pipeIds(a),bb=pipeIds(b);if(aa.length!==2||bb.length!==1)throw Error('Physical source spans absent');return {source:p.id,a:aa,b:bb[0],axis,od:p.odMm};
   },axis);
   await page.locator('#hifi-btn-engineering-diagnostics').click();const dialog=page.locator('dialog').filter({hasText:'Engineering connectivity and pipe clearance'});
   await dialog.getByLabel('Surface clearance search (mm)').fill('30');await dialog.getByRole('button',{name:'Detailed physical contacts',exact:true}).click();
   const download=dialog.getByRole('button',{name:'Download contact report JSON'});await download.waitFor({timeout:120000});
   const getReport=async()=>{const pending=page.waitForEvent('download');await download.click();const d=await pending;return JSON.parse(await readFile(await d.path(),'utf8'));};
   const report=await getReport(),find=(a,b)=>report.rows.find(r=>[r.entityId,r.otherId].includes(a)&&[r.entityId,r.otherId].includes(b));
   const steel=find(fixture.a[1],fixture.b),jacket=find('insulation:'+fixture.a[1],fixture.b),joint=find('S','N'),bound=find('N',fixture.a[0]);
   assert.ok(steel&&Math.abs(steel.clearanceM*1000-20)<.25,JSON.stringify(steel));assert.ok(jacket&&Math.abs(jacket.clearanceM*1000-10)<.25,JSON.stringify(jacket));
   assert.ok(joint&&joint.intent==='AUTHORED_EQUIPMENT_JOINT',JSON.stringify(joint));assert.ok(bound&&bound.intent==='AUTHORED_PORT_CONNECTION',JSON.stringify(bound));
   assert.equal(report.scope.clearanceSearchM,.03);assert.equal(report.stale,false);
   await dialog.getByRole('button',{name:fixture.b,exact:true}).first().click();assert.match(await dialog.innerText(),/Selected current source/);
   const mutation=await page.evaluate(async id=>{const e=window.__viewerShell.getRouteEngine(),r=e.getRoutes().find(r=>r.id==='B');await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:r.id,nodeId:r.nodes[1].id,dz:100}}]);return e.getState().model!==null;},fixture.b);assert.ok(mutation);assert.equal((await getReport()).stale,true);
   // Run the two real DOM actions in one task, before asynchronous capture can
   // resolve. This tests cancellation of a live operation, independent of CPU speed.
   const cancelled=await dialog.evaluate(d=>{const buttons=[...d.querySelectorAll('button')],start=buttons.find(b=>b.textContent==='Detailed physical contacts'),cancel=buttons.find(b=>b.textContent==='Cancel contact analysis'),e=window.__viewerShell.getRouteEngine(),before=e.getState().model;start.click();if(cancel.disabled)throw Error('Cancel unavailable during capture');cancel.click();return cancel.disabled&&e.getState().model===before;});assert.ok(cancelled);assert.match(await dialog.innerText(),/Contact operation cancelled/);
   await page.evaluate(async()=>{const e=window.__viewerShell.getRouteEngine();if(!await e.undoAsync())throw Error('Contact source undo missing');});
   await dialog.getByRole('button',{name:'Detailed physical contacts',exact:true}).click();await download.waitFor({timeout:120000});const restored=await getReport();assert.equal(restored.stale,false);
   const again=restored.rows.find(r=>[r.entityId,r.otherId].includes(fixture.a[1])&&[r.entityId,r.otherId].includes(fixture.b));assert.ok(Math.abs(again.clearanceM-steel.clearanceM)<1e-7);
   // Compare mounted incremental analysis to a forced cold scan after local edit.
   const scan=async()=>{await dialog.getByRole('button',{name:'Detailed physical contacts',exact:true}).click();await download.waitFor({timeout:120000});return getReport();};
   const signature=r=>r.rows.map(x=>JSON.stringify([x.entityId,x.otherId,x.assessment,x.intent,x.clearanceM??null,x.intersectionVolumeM3])).sort();
   await page.evaluate(async()=>{const e=window.__viewerShell.getRouteEngine(),r=e.getRoutes().find(r=>r.id==='B');await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:r.id,nodeId:r.nodes[1].id,dz:50}}]);});
   const incremental=await scan();await dialog.getByLabel('Rebuild all pairs').check();const cold=await scan();assert.deepEqual(signature(incremental),signature(cold));assert.deepEqual(incremental.counts,cold.counts);
   await page.evaluate(async()=>{if(!await window.__viewerShell.getRouteEngine().undoAsync())throw Error('Undo before native reopen failed');});
   const baseline=await scan();await dialog.getByRole('button',{name:'Close',exact:true}).click();
   const native=await page.evaluate(async()=>{const {createProject,serializeProject}=await import('/core/engineering/project-format.js');const state=window.__viewerShell.getRouteEngine().getState();window.__cm22BeforeReopen=state.model;return serializeProject(createProject(state));});
   page.once('dialog',d=>d.accept());await page.locator('#hifi-input-project').setInputFiles({name:'cm22-contact.eng25d',mimeType:'application/json',buffer:Buffer.from(native)});
   await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getState().model!==window.__cm22BeforeReopen&&window.__viewerShell.getRouteEngine().getState().model.components.some(c=>c.id==='S'));
   await page.locator('#hifi-btn-engineering-diagnostics').click();await dialog.getByLabel('Surface clearance search (mm)').fill('30');const reopened=await scan();assert.deepEqual(signature(reopened),signature(baseline));await dialog.getByRole('button',{name:'Close',exact:true}).click();
   // Existing independently dimensioned connected fitting fixtures (not
   // catalogue-certified fitting definitions). Test actual mounted capture.
   const fitting=await page.evaluate(async axis=>{const {industrialNativeModels}=await import('/tests/engineering-ir13-industrial-fixtures.mjs'),fixture=industrialNativeModels()[axis],e=window.__viewerShell.getRouteEngine();e.replaceProject({model:fixture.model,selection:{ids:[]}});const cs=e.getDerivedComponents(),a=cs.find(c=>c.type==='PIPE'&&c.attributes?.ROUTE_ID==='A');return {id:fixture.model.components[0].id,pipe:a.id,name:fixture.name};},axis);
   await page.locator('#hifi-btn-engineering-diagnostics').click();await dialog.getByLabel('Surface clearance search (mm)').fill('1');const fittingReport=await scan();const pair=fittingReport.rows.find(r=>[r.entityId,r.otherId].includes(fitting.id)&&[r.entityId,r.otherId].includes(fitting.pipe));assert.ok(pair&&pair.intent==='AUTHORED_PORT_CONNECTION',JSON.stringify({fitting,pair,excluded:fittingReport.coverage.excluded}));assert.notEqual(pair.assessment,'UNRESOLVED_PHYSICAL_GEOMETRY');
   output.push({axis,source:fixture.source,steelMm:steel.clearanceM*1000,jacketMm:jacket.clearanceM*1000,joint:joint.intent,bound:bound.intent,selected:true,stale:true,cancelled:true,undoReanalysis:true,incrementalParity:true,nativeReopen:true,fitting:{name:fitting.name,intent:pair.intent,assessment:pair.assessment},coverage:restored.coverage});
  }finally{await page.close();}
 }return output;
}
