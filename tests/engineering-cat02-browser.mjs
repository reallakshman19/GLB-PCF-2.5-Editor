import assert from 'node:assert/strict';
// Exercises actual application shell, WebGL picking, worker commands and the
// generated upstream snapshot using browser pointer input (no mocked picker).
export async function runDesignerCatalogueBrowser(context,address){
 const page=await context.newPage(),cases=[],errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 const check=async(name,fn)=>{try{await fn();cases.push(name);console.log('CAT02_CASE '+JSON.stringify({name,result:'PASS'}));}catch(error){console.log('CAT02_CASE '+JSON.stringify({name,result:'FAIL',message:error.message}));throw error;}};
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>Boolean(window.__viewerShell?.renderer&&window.__viewerShell?.getRouteEngine?.()),{},{timeout:60000});
  await page.locator('#hifi-btn-piping').click();
  const fixture=await page.evaluate(async()=>{
   const shell=window.__viewerShell,e=shell.getRouteEngine(),ids=['cat02-A','cat02-B'];
   for(const [i,id] of ids.entries())await e.executePrepared([{type:'ROUTE_POLYLINE_CREATE',payload:{routeId:id,points:[{x:0,y:i*1800,z:0},{x:4000,y:i*1800,z:0}],spec:{size:'100',schedule:'40',odMm:114.3,wallThicknessMm:6.02}}}]);
   shell.fitAll();return ids.map(id=>{const c=e.getDerivedComponents().find(c=>c.attributes?.ROUTE_ID===id&&c.type==='PIPE');return {id:c.id,routeId:id,origin:c.geometry.origin};});
  });
  const inspector=page.locator('#hifi-inspector-shell'),canvas=page.locator('#hifi-viewer-canvas');
  const selection=target=>page.waitForFunction(id=>window.__viewerShell.getSelectedComponent()?.id===id,target.id,{timeout:10000});
  async function points(){
   return page.evaluate(async f=>{const r=window.__viewerShell.renderer,{toThree}=await import('/geometry/pipe-geometry.js');await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);r.renderNow();r._scene.updateMatrixWorld(true);r._camera.updateMatrixWorld(true);
    const rect=document.getElementById('hifi-viewer-canvas').getBoundingClientRect();
    return f.map(t=>{const v=toThree(t.origin),n=r.projectWorldToNdc(v.x,v.y,v.z);if(!n)throw Error('Cannot project route point');const hit=r.pick(n.x,n.y);if(hit?.comp?.id!==t.id)throw Error('Real renderer pick mismatch '+JSON.stringify({expected:t.id,actual:hit?.comp?.id,ndc:n,view:r._view}));return {x:rect.left+(n.x+1)*rect.width/2,y:rect.top+(1-n.y)*rect.height/2};});
   },fixture);
  }
  for(const [view,button] of [['2D','#hifi-btn-mode-draft2d'],['3D','#hifi-btn-mode-3d']]){
   await page.locator(button).click();await page.evaluate(()=>window.__viewerShell.fitAll());
   for(let pass=0;pass<4;pass++)for(const [i,target] of fixture.entries()){
    const p=(await points())[i];
    await check(view+' click '+target.routeId+' '+pass,async()=>{await page.mouse.click(p.x,p.y);await selection(target);});
    await check(view+' double click '+target.routeId+' '+pass,async()=>{await page.mouse.dblclick(p.x,p.y);await selection(target);assert.equal(await inspector.evaluate(n=>n.classList.contains('collapsed')),false);});
    await check(view+' right click '+target.routeId+' '+pass,async()=>{await page.mouse.click(p.x,p.y,{button:'right'});await selection(target);await page.getByRole('menuitem',{name:'Properties',exact:true}).click();assert.equal(await inspector.evaluate(n=>n.classList.contains('collapsed')),false);});
   }
  }
  for(const [view,button] of [['2D','#hifi-btn-mode-draft2d'],['3D','#hifi-btn-mode-3d']]){await page.locator(button).click();await page.evaluate(()=>window.__viewerShell.fitAll());for(const [i,target] of fixture.entries())await check('CM-A10 '+view+' viewport XYZ '+target.routeId,async()=>{const p=(await points())[i];await page.mouse.click(p.x,p.y,{button:'right'});await selection(target);await page.getByRole('menuitem',{name:'Edit endpoint XYZ',exact:true}).click();const form=page.getByRole('form',{name:'Viewport XYZ endpoint editor'});await form.getByLabel('Viewport pipe endpoint',{exact:true}).selectOption('1');await form.getByLabel('Viewport endpoint X mm',{exact:true}).fill('4200');await form.getByRole('button',{name:'Preview endpoint',exact:true}).click();await form.getByText('1 changed route(s)',{exact:false}).waitFor();assert.equal(await page.evaluate(id=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id===id).nodes.at(-1).x,target.routeId),4000);await form.getByRole('button',{name:'Apply endpoint',exact:true}).click();await page.waitForFunction(id=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id===id).nodes.at(-1).x===4200,target.routeId);const proof=await page.evaluate(async id=>{const e=window.__viewerShell.getRouteEngine(),get=()=>e.getRoutes().find(r=>r.id===id).nodes.at(-1).x,undo=await e.undoAsync(),original=get(),redo=await e.redoAsync(),after=get();await e.undoAsync();return {undo,redo,original,after,restored:get()};},target.routeId);assert.deepEqual(proof,{undo:true,redo:true,original:4000,after:4200,restored:4000});await page.evaluate(()=>window.__viewerShell.fitAll());});}
  const p=(await points())[0];
  await check('right drag does not open context menu',async()=>{await page.mouse.move(p.x,p.y);await page.mouse.down({button:'right'});await page.mouse.move(p.x+45,p.y+20,{steps:5});await page.mouse.up({button:'right'});assert.equal(await page.locator('.designer-context-menu').count(),0);});
  await page.evaluate(()=>window.__viewerShell.fitAll());const first=(await points())[0];await page.mouse.click(first.x,first.y);await selection(fixture[0]);
  await check('direct property edit is scoped to selected segment and undoable',async()=>{
   const field=page.getByRole('textbox',{name:'Component Tag / note',exact:true});await field.fill('CAT02-REAL');await page.getByRole('button',{name:'Apply selected properties',exact:true}).click();
   await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='cat02-A')?.segments[0].properties?.isonote==='CAT02-REAL');
   const proof=await page.evaluate(async()=>{const e=window.__viewerShell.getRouteEngine(),other=e.getRoutes().find(r=>r.id==='cat02-B').segments[0].properties?.isonote;const undo=await e.undoAsync(),value=e.getRoutes().find(r=>r.id==='cat02-A').segments[0].properties?.isonote;return {other:other??null,undo,value:value??null};});
   assert.deepEqual(proof,{other:null,undo:true,value:null});
  });
  await page.locator('#hifi-btn-masterdb').click();const d=page.getByRole('dialog',{name:'Component catalogue'});
  await d.getByLabel('Catalogue nominal size').fill('');
  for(const family of ['PIPE','VALVE','FLANGE','FITTING','GASKET','LINE_BLANK','SUPPORT','REDUCER','OLET']){
   await check('catalogue '+family+' source rows visible',async()=>{
    await d.getByLabel('Catalogue family').selectOption(family);
    await page.waitForFunction(()=>document.querySelector('.designer-catalogue-results .designer-catalogue-row')&&document.querySelector('.designer-catalogue [aria-live]')?.textContent.includes('source rows loaded'));
    const row=d.locator('.designer-catalogue-row').first();await row.click();assert.ok(await d.locator('small').first().textContent());
   });
  }
  await d.getByLabel('Catalogue family').selectOption('VALVE');await d.getByLabel('Catalogue nominal size').fill('DN 100');await d.getByLabel('Catalogue search').fill('GATE CL 150 RF');
  await check('real source record enters existing insertion HUD',async()=>{
   const row=d.locator('.designer-catalogue-row').first();await row.waitFor();const id=await row.getAttribute('data-record-id');await row.click();await d.getByRole('button',{name:'Use in insertion',exact:true}).click();
   await page.waitForFunction(id=>window.__viewerShell.getHudState()?.insertContext?.catalogueRecordId===id,id,{timeout:10000});
   const state=await page.evaluate(()=>window.__viewerShell.getHudState().insertContext);
   assert.equal(state.provenance,'pipe-component-data');assert.ok(state.catalogueSource);assert.ok(state.length>0);
   await page.waitForFunction(id=>window.__viewerShell.getHudState()?.placementPreview?.recordId===id,id,{timeout:15000});
   const preview=await page.evaluate(()=>window.__viewerShell.getHudState().placementPreview);assert.equal(preview.portCount,2);assert.ok(preview.geometry.ep1&&preview.geometry.ep2);
   await page.locator('[data-action="commit-insert"]').click();await page.waitForFunction(id=>window.__viewerShell.getRouteEngine().getRoutes().some(r=>r.engineering?.some(e=>e.payload?.catalogueRecordId===id))||window.__viewerShell.getRouteEngine().getInlineComponents().some(c=>c.attributes?.['CATALOGUE-RECORD-ID']===id),id,{timeout:15000});
  });
  await check('source replacement uses existing physical ports and undo',async()=>{
   await page.keyboard.press('Escape');
   const prior=await page.evaluate(()=>{const s=window.__viewerShell,e=s.getRouteEngine(),f=e.getDerivedComponents().find(c=>c.type==='VALVE'&&c.attributes?.ENGINEERING_ATTACHMENT_ID);if(!f)throw Error('Source fitting missing');s.selectComponent(f,null,'cat03-browser');return {id:f.id,ep1:f.geometry.ep1,ep2:f.geometry.ep2};});
   await page.getByRole('button',{name:'Replace from catalogue',exact:true}).click();
   await d.getByLabel('Catalogue family').selectOption('FLANGE');await d.getByLabel('Catalogue search').fill('weld neck');
   const row=d.locator('.designer-catalogue-row').first();await row.waitFor();const newId=await row.getAttribute('data-record-id');await row.click();
   await d.getByText(/2 physical ports\. Installed/).waitFor({timeout:15000});
   await d.getByRole('button',{name:'Replace at existing ports',exact:true}).click();
   await page.waitForFunction(({id,newId})=>window.__viewerShell.getRouteEngine().getDerivedComponents().some(c=>c.id===id&&c.attributes?.['CATALOGUE-RECORD-ID']===newId),{id:prior.id,newId});
   const actual=await page.evaluate(id=>{const c=window.__viewerShell.getRouteEngine().getDerivedComponents().find(c=>c.id===id);return {ep1:c.geometry.ep1,ep2:c.geometry.ep2};},prior.id);assert.deepEqual(actual,{ep1:prior.ep1,ep2:prior.ep2});
   await page.evaluate(()=>window.__viewerShell.getRouteEngine().undoAsync());await page.waitForFunction(id=>window.__viewerShell.getRouteEngine().getDerivedComponents().some(c=>c.id===id&&c.type==='VALVE'),prior.id);
  });
  for(const [mode,shift] of [['inlet',0],['centre',0.5],['outlet',1]])await check('IR real replacement placement '+mode,async()=>{
   const prior=await page.evaluate(()=>{const s=window.__viewerShell,e=s.getRouteEngine(),f=e.getDerivedComponents().find(c=>c.type==='VALVE'&&c.attributes?.ENGINEERING_ATTACHMENT_ID);if(!f)throw Error('Valve missing');s.selectComponent(f,null,'ir-placement-browser');return {id:f.id,ep1:f.geometry.ep1,ep2:f.geometry.ep2};});
   await page.getByRole('button',{name:'Replace from catalogue',exact:true}).click();
   await d.getByLabel('Catalogue family').selectOption('FLANGE');await d.getByLabel('Catalogue nominal size').fill('DN 100');await d.getByLabel('Catalogue search').fill('weld neck CL 150 RF');
   const row=d.locator('.designer-catalogue-row').first();await row.waitFor();const recordId=await row.getAttribute('data-record-id');await row.click();
   const expected=await page.evaluate(async id=>{const {createCatalogueLibrary}=await import('/data/catalogue/library.js');const library=createCatalogueLibrary();return (await library.loadFamily('FLANGE')).find(r=>r.id===id)?.length;},recordId);
   assert.ok(expected>0);
   await d.getByLabel('Replacement placement').selectOption(mode);
   await d.getByText(/SPAN_MATCHED/).waitFor({timeout:15000});
   await d.getByRole('button',{name:'Replace using selected placement',exact:true}).click();
   await page.waitForFunction(({id,recordId})=>window.__viewerShell.getRouteEngine().getDerivedComponents().some(c=>c.id===id&&c.attributes?.['CATALOGUE-RECORD-ID']===recordId),{id:prior.id,recordId});
   const actual=await page.evaluate(id=>{const c=window.__viewerShell.getRouteEngine().getDerivedComponents().find(c=>c.id===id);return {ep1:c.geometry.ep1,ep2:c.geometry.ep2,status:c.attributes['ENGINEERING-PLACEMENT-STATUS']};},prior.id);
   const axis=['x','y','z'].map(k=>prior.ep2[k]-prior.ep1[k]),old=Math.hypot(...axis),delta=expected-old;
   assert.ok(Math.abs(delta)>1e-6);assert.equal(actual.status,'SPAN_MATCHED');
   for(const [i,k] of ['x','y','z'].entries()){assert.ok(Math.abs(actual.ep1[k]-(prior.ep1[k]-shift*delta*axis[i]/old))<1e-6);assert.ok(Math.abs(actual.ep2[k]-(prior.ep2[k]+(1-shift)*delta*axis[i]/old))<1e-6);}
   await page.evaluate(()=>window.__viewerShell.getRouteEngine().undoAsync());await page.waitForFunction(id=>window.__viewerShell.getRouteEngine().getDerivedComponents().some(c=>c.id===id&&c.type==='VALVE'),prior.id);
  });
  // Six input states, actual inspector selection and explicit resolution.
  for(const [name,z,unknown] of [['missing',undefined,true],['null',null,true],['blank','',true],['invalid','bad',true],['zero',0,false],['negative',-250,false]]){
   const target=await page.evaluate(async({name,z})=>{const shell=window.__viewerShell,e=shell.getRouteEngine(),id='elevation-'+name;await e.executePrepared([{type:'ROUTE_POLYLINE_CREATE',payload:{routeId:id,points:[{x:0,y:9000,z},{x:1000,y:9000,z:0}],spec:{size:'100'}}}]);const c=e.getDerivedComponents().find(c=>c.attributes?.ROUTE_ID===id&&c.type==='PIPE');shell.selectComponent(c,null,'elevation-test');return {id,componentId:c.id,nodeId:e.getRoutes().find(r=>r.id===id).nodes[0].id};},{name,z});
   await check('elevation input '+name,async()=>{assert.equal(await page.getByText('Unresolved datum (provisional XYZ)',{exact:true}).count(),unknown?1:0);});
   await check('elevation resolve '+name,async()=>{await page.evaluate(async t=>{const shell=window.__viewerShell,e=shell.getRouteEngine();await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:t.id,nodeId:t.nodeId,absolute:{x:0,y:9000,z:125}}}]);shell.selectComponent(e.getDerivedComponents().find(c=>c.id===t.componentId),null,'elevation-test');},target);assert.equal(await page.getByText('Unresolved datum (provisional XYZ)',{exact:true}).count(),0);});
  }
  await check('IR23 actual route HUD catalogue corner and focused input',async()=>{
   await page.keyboard.press('Escape');
   const row=await page.evaluate(async()=>{
    const s=window.__viewerShell,e=s.getRouteEngine(),{createCatalogueLibrary}=await import('/data/catalogue/library.js'),lib=createCatalogueLibrary(),rows=await lib.loadFamily('FITTING');
    const row=rows.find(r=>r.component==='ELBOW'&&r.angle===90&&r.centerToEnd>0&&r.centerToEnd<1000&&r.odMm>0&&r.size&&!lib.hasConflict(r.id));if(!row)throw Error('No pinned source elbow');
    await s.prepareCatalogue('ELBOW');
    await e.executePrepared([{type:'ROUTE_POLYLINE_CREATE',payload:{routeId:'ir23-ui-corner',points:[{x:0,y:15000,z:3000},{x:3000,y:15000,z:3000}],spec:{size:row.size,schedule:row.schedule,odMm:row.odMm}}}]);return row;
   });
   const original=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='ir23-ui-corner'));
   await page.locator('#hifi-tool-line').click();
   await page.waitForFunction(()=>window.__viewerShell.getHudState()?.mode==='line-draw'&&window.__viewerShell.getHudState()?.draft?.routeId==='ir23-ui-corner');
   await page.locator('[data-field="cornerMode"]').selectOption('catalogue');
   await page.locator('[data-field="elbowSubtype"]').fill(row.subtype);
   await page.locator('[data-field="elbowEndType"]').fill(row.endType||'');
   await page.locator('[data-field="elbowRecordId"]').fill(row.id);
   const field=page.locator('[data-field="commandText"]');await field.fill('Z3000');
   assert.equal(await field.evaluate(n=>document.activeElement===n),true);
   await page.locator('[data-action="commit-line"]').click();
   await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='ir23-ui-corner')?.engineering?.length===1,{},{timeout:15000});
   const result=await page.evaluate(()=>{const r=window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='ir23-ui-corner');return {record:r.engineering[0],end:r.nodes.at(-1)};});
   assert.ok(result.record.ports,result.record.warning);assert.equal(result.record.payload.catalogueRecordId,row.id);assert.ok(Math.abs(result.record.payload.centerToEnd-row.centerToEnd)<1e-6);assert.equal(result.end.z,6000);
   await page.keyboard.press('Escape');
   assert.equal(await page.evaluate(()=>window.__viewerShell.getRouteEngine().undoAsync()),true);
   assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='ir23-ui-corner')),original);
   // Exercise the real combined elevation/lateral action after reopening HUD.
   await page.locator('#hifi-tool-line').click();await page.waitForFunction(()=>window.__viewerShell.getHudState()?.mode==='line-draw'&&window.__viewerShell.getHudState()?.draft?.routeId==='ir23-ui-corner');
   await page.locator('[data-field="cornerMode"]').selectOption('catalogue');await page.locator('[data-field="elbowSubtype"]').fill(row.subtype);await page.locator('[data-field="elbowEndType"]').fill(row.endType||'');await page.locator('[data-field="elbowRecordId"]').fill(row.id);
   await page.locator('[data-field="riseMm"]').fill('3000');await page.locator('[data-field="lateralMm"]').fill('4000');await page.locator('[data-field="runMm"]').fill('3000');await page.locator('[data-action="riser-run"]').click();
   await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='ir23-ui-corner')?.engineering?.length===2,{},{timeout:15000});
   const offset=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='ir23-ui-corner'));
   assert.ok(offset.engineering.every(f=>f.ports&&f.payload.catalogueRecordId===row.id));assert.equal(offset.nodes.at(-1).x,6000);assert.equal(offset.nodes.at(-1).y,19000);assert.equal(offset.nodes.at(-1).z,6000);
   await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>window.__viewerShell.getRouteEngine().undoAsync()),true);assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='ir23-ui-corner')),original);
  });
  await check('IR26 actual 45 degree destination offset HUD and undo',async()=>{
   const row=await page.evaluate(async()=>{
    const s=window.__viewerShell,e=s.getRouteEngine(),{createCatalogueLibrary}=await import('/data/catalogue/library.js'),lib=createCatalogueLibrary(),rows=await lib.loadFamily('FITTING');
    const row=rows.find(r=>r.component==='ELBOW'&&r.angle===45&&r.centerToEnd>0&&r.centerToEnd<1000&&r.odMm>0&&r.size&&!lib.hasConflict(r.id));if(!row)throw Error('No pinned 45 degree source elbow');
    await s.prepareCatalogue('ELBOW');await e.executePrepared([{type:'ROUTE_POLYLINE_CREATE',payload:{routeId:'ir26-ui-offset',points:[{x:0,y:25000,z:3000},{x:3000,y:25000,z:3000}],spec:{size:row.size,schedule:row.schedule,odMm:row.odMm}}}]);return row;
   });
   const original=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='ir26-ui-offset'));
   await page.locator('#hifi-tool-line').click();await page.waitForFunction(()=>window.__viewerShell.getHudState()?.mode==='line-draw'&&window.__viewerShell.getHudState()?.draft?.routeId==='ir26-ui-offset');
   await page.locator('[data-field="cornerMode"]').selectOption('catalogue');await page.locator('[data-field="elbowSubtype"]').fill(row.subtype);await page.locator('[data-field="elbowEndType"]').fill(row.endType||'');await page.locator('[data-field="elbowRecordId"]').fill(row.id);
   await page.locator('[data-field="offsetAngle"]').selectOption('45');await page.locator('[data-field="offsetMode"]').selectOption('target');
   await page.locator('[data-field="targetX"]').fill('11000');await page.locator('[data-field="targetY"]').fill('29000');await page.locator('[data-field="targetZ"]').fill('6000');await page.locator('[data-action="riser-run"]').click();
   await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='ir26-ui-offset')?.engineering?.length===2,{},{timeout:15000});
   const r=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='ir26-ui-offset'));
   assert.ok(r.engineering.every(f=>f.ports&&f.payload.catalogueRecordId===row.id));assert.deepEqual([r.nodes.at(-1).x,r.nodes.at(-1).y,r.nodes.at(-1).z],[11000,29000,6000]);
   await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>window.__viewerShell.getRouteEngine().undoAsync()),true);assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='ir26-ui-offset')),original);
  });
  assert.deepEqual(errors,[]);return {cases:cases.length,names:cases};
 }finally{await page.close();}
}
