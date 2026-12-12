import {readAsimFixture} from './three-edit-asim-source.mjs';
import assert from 'node:assert/strict';
import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
export async function runIndependentThreeEdit(context,address){
 const page=await context.newPage(),evidence=await attachThreeEditEvidence(page,'independent'),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell&&!!window.__threeEdit);
  await page.locator('#hifi-tab-three-edit').click();await page.waitForFunction(()=>!!window.__threeEdit.renderer);await evidence.capture('R05-00-independent-empty');
  assert.equal(await page.evaluate(()=>window.__threeEdit.renderer!==window.__viewerShell.renderer&&window.__threeEdit.renderer._camera!==window.__viewerShell.renderer._camera&&window.__threeEdit.renderer._renderer.domElement!==window.__viewerShell.renderer._renderer.domElement),true);
  const fixture=readAsimFixture();
  const start=performance.now();await page.locator('#hifi-three-edit-import').setInputFiles({name:'ASIM-1885.sjson',mimeType:'application/json',buffer:fixture});
  await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getState().model?.uxmlSource?.graph?.document?.sjsonInventory?.rows?.length===279,{},{timeout:60000});
  await page.waitForFunction(()=>window.__threeEdit.getComponents().length>100,{}, {timeout:60000});const loadMs=performance.now()-start;
  await evidence.capture('R06-01-ASIM1885-overview');
  const inv=await page.evaluate(()=>{const m=window.__viewerShell.getRouteEngine().getState().model,g=m.uxmlSource.graph,i=g.document.sjsonInventory;return {rows:i.rows.length,counts:i.counts,branches:i.branches.length,diagnostics:i.diagnostics,links:g.topologyLinks.length,routes:m.routes.length,components:window.__threeEdit.getComponents().length};});
  assert.equal(inv.rows,279);assert.equal(inv.branches,13);assert.equal(inv.counts.SUPPORT,139);assert.equal(inv.counts.PIPE,43);
  const chosen=await page.evaluate(()=>{const t=window.__threeEdit,c=t.getComponents().find(c=>c.type==='PIPE'&&c.attributes?.ROUTE_ID);t.select(c.id);return {id:c.id,route:c.attributes.ROUTE_ID};});
  await page.locator('#hifi-panel-three-edit').getByRole('button',{name:'Fit selection',exact:true}).click();await evidence.capture('R06-02-ASIM1885-fit-pipe');
  await page.locator('#hifi-panel-three-edit').getByRole('button',{name:'Edit endpoint',exact:true}).click();await page.getByRole('form',{name:'Viewport XYZ endpoint editor'}).waitFor();await page.waitForTimeout(150);await evidence.capture('R06-03-ASIM1885-gizmo');
  await page.getByRole('form',{name:'Viewport XYZ endpoint editor'}).getByRole('button',{name:'Close',exact:true}).click();
  await page.locator('#hifi-panel-three-edit').getByRole('button',{name:'Fit branch',exact:true}).click();await evidence.capture('R06-04-ASIM1885-fit-branch');
  await page.locator('#hifi-panel-three-edit').getByRole('button',{name:'Stick view',exact:true}).click();await evidence.capture('R06-05-ASIM1885-stick');await page.locator('#hifi-panel-three-edit').getByRole('button',{name:'Solid view',exact:true}).click();
  const sizes=[];for(const [width,height] of [[1440,900],[1100,800],[800,720]]){await page.setViewportSize({width,height});await page.waitForTimeout(100);const rect=await page.locator('#hifi-three-edit-canvas').boundingBox();assert.ok(rect.width>250&&rect.height>250);sizes.push({width,height,canvasWidth:rect.width,canvasHeight:rect.height});await evidence.capture('R06-size-'+width);}
  await page.setViewportSize({width:1100,height:800});
  await page.locator('#hifi-panel-three-edit').getByRole('button',{name:'Catalogue',exact:true}).click();await page.getByRole('dialog',{name:'Component catalogue'}).waitFor();await evidence.capture('R05-04-ASIM1885-catalogue');await page.keyboard.press('Escape');
  const before=await page.evaluate(()=>({pos:window.__viewerShell.renderer._camera.position.toArray(),profile:window.__viewerShell.renderer._visualProfile}));
  for(let i=0;i<20;i++){await page.locator('#hifi-tab-viewer').click();await page.locator('#hifi-tab-three-edit').click();}
  assert.deepEqual(await page.evaluate(()=>({pos:window.__viewerShell.renderer._camera.position.toArray(),profile:window.__viewerShell.renderer._visualProfile})),before);
  const frames=await page.evaluate(async()=>{const r=window.__threeEdit.renderer,t=[];for(let i=0;i<30;i++){await new Promise(requestAnimationFrame);const s=performance.now();r.renderNow();t.push(performance.now()-s);}return {samples:t.length,medianMs:[...t].sort((a,b)=>a-b)[15],maxMs:Math.max(...t),geometries:r._renderer.info.memory.geometries};});console.log('ASIM_FRAME '+JSON.stringify(frames));
  await page.locator('#hifi-tab-viewer').click();await evidence.capture('R05-04-ASIM1885-main-viewer');
  await page.locator('#hifi-input-pcf').setInputFiles({name:'native-sync.dxf',mimeType:'application/dxf',buffer:Buffer.from(['0','SECTION','2','ENTITIES','0','LINE','5','A','8','0','10','0','20','0','30','10','11','100','21','0','31','10','0','ENDSEC','0','EOF',''].join('\n'))});
  await page.waitForFunction(()=>window.__viewerShell.getCadSession().sourceName==='native-sync.dxf');
  await page.locator('#hifi-tab-three-edit').click();await page.evaluate(()=>window.__threeEdit.select(window.__viewerShell.getCadSession().document.entities[0].id));
  const panel=page.locator('#hifi-panel-three-edit');await panel.getByLabel('ΔZ',{exact:true}).fill('25');await panel.getByRole('button',{name:'Preview',exact:true}).click();assert.equal(await page.evaluate(()=>window.__viewerShell.getCadSession().document.entities[0].geometry.start.z),10);
  await panel.getByRole('button',{name:'Apply',exact:true}).click();assert.equal(await page.evaluate(()=>window.__viewerShell.getCadSession().document.entities[0].geometry.start.z),35);await page.waitForFunction(()=>window.__threeEdit.getPublishedRevision()===window.__viewerShell.getCadSession().document.revision&&window.__threeEdit.getComponents()[0].geometry.start.z===35);assert.ok((await panel.locator('.three-edit-inspector').innerText()).includes('"z":35'));await evidence.capture('R06-06-native-committed-revision');
  await page.locator('#hifi-tab-viewer').click();await page.evaluate(()=>window.__viewerShell.undoCad());assert.equal(await page.evaluate(()=>window.__viewerShell.getCadSession().document.entities[0].geometry.start.z),10);
  await page.locator('#hifi-tab-three-edit').click();assert.equal(await page.evaluate(()=>window.__threeEdit.renderer._lastCadModel.primitives[0].start.z),10);
  for(let i=0;i<6;i++){await panel.getByLabel('ΔZ',{exact:true}).fill(String(i+1));await panel.getByRole('button',{name:'Apply',exact:true}).click();await page.waitForFunction(()=>window.__threeEdit.getPublishedRevision()===window.__viewerShell.getCadSession().document.revision);const current=await page.evaluate(()=>window.__viewerShell.getCadSession().document.entities[0].geometry.start.z);assert.equal(current,10+(i+1)*(i+2)/2);assert.equal(await page.evaluate(()=>window.__threeEdit.renderer._lastCadModel.primitives[0].start.z),current);}
  await page.locator('#hifi-tab-viewer').click();for(let i=0;i<6;i++)await page.evaluate(()=>window.__viewerShell.undoCad());assert.equal(await page.evaluate(()=>window.__viewerShell.getCadSession().document.entities[0].geometry.start.z),10);await page.locator('#hifi-tab-three-edit').click();assert.equal(await page.evaluate(()=>window.__threeEdit.getComponents()[0].geometry.start.z),10);await evidence.capture('R06-07-native-after-six-undo');assert.deepEqual(errors,[]);
  return {inventory:inv,loadMs,selected:chosen,switches:20,frames,sizes,nativeTransactions:12,distinctRenderers:true,nativePreviewApplyUndo:true,errors};
 }catch(e){await evidence.failure(e);throw e;}finally{await page.close();}
}
