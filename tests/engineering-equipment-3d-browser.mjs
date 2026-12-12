import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
// No pre-seeded pipe or geometry: all authoring via the actual toolbar and forms.
export async function runEquipment3dBrowser(context,address){
 const page=await context.newPage(),errors=[],steps=[];page.on('pageerror',e=>errors.push(e.message));
 const open=async p=>{const requests=new Map(),failed=[];const start=r=>requests.set(r,r.url()),end=r=>requests.delete(r),failure=r=>{failed.push({url:r.url(),error:r.failure()?.errorText});end(r);};p.on('request',start);p.on('requestfinished',end);p.on('requestfailed',failure);try{await p.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),{},{timeout:60000});}catch(e){console.error('EQUIPMENT_BOOT_FAILURE '+JSON.stringify({url:p.url(),pending:[...requests.values()].slice(0,40),failed:failed.slice(0,40),error:e.message}));throw e;}finally{p.off('request',start);p.off('requestfinished',end);p.off('requestfailed',failure);}};
 try{
  await open(page);assert.equal(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes().length),0);
  await page.locator('#hifi-btn-equipment-3d').click();const d=page.getByRole('dialog',{name:'Equipment 3D modeller'});await d.waitFor();
  assert.ok(await page.locator('#hifi-btn-mode-3d').evaluate(b=>b.classList.contains('active')));
  const fill=async values=>{for(const [name,value] of Object.entries(values))await d.getByLabel(name,{exact:true}).fill(String(value));};
  await fill({'Shell equipment ID':'V-101','Shell start X (mm)':0,'Shell start Y (mm)':0,'Shell start Z (mm)':0,'Shell end X (mm)':0,'Shell end Y (mm)':0,'Shell end Z (mm)':4000,'Shell actual OD (mm)':2000,'Shell actual wall (mm, optional)':1200});
  await d.getByRole('button',{name:'Create equipment shell',exact:true}).click();await d.getByRole('status').filter({hasText:'valid wall'}).waitFor();
  assert.equal(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getInlineComponents().length),0);steps.push('invalid wall no mutation');
  await fill({'Shell actual wall (mm, optional)':20});await d.getByRole('button',{name:'Create equipment shell',exact:true}).click();
  await d.getByLabel('Nozzle shell attachment').waitFor();
  const shell=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getInlineComponents().find(c=>c.type==='EQUIPMENT-SHELL'));
  assert.ok(shell);assert.equal(shell.geometry.odMm,2000);assert.equal(shell.geometry.wallThicknessMm,20);assert.equal(shell.geometry.ep2.z,4000);assert.equal(await d.getByLabel('Nozzle shell attachment').inputValue(),shell.id);steps.push('blank canvas shell, real OD wall axis, selected host');
  await fill({'Nozzle tag':'N1','Face X (mm)':1300,'Face Y (mm)':0,'Face Z (mm)':2000,'Actual OD (mm)':219.1,'Actual wall (mm, optional)':8.18,'Nominal size (DN, optional)':'200'});
  await d.getByRole('button',{name:'Create fixed nozzle',exact:true}).click();await d.getByText('Edit physical equipment',{exact:true}).waitFor();
  const n=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getInlineComponents().find(c=>c.type==='NOZZLE'));assert.equal(n.metadata.shellJoint.shellId,shell.id);assert.equal(n.geometry.ep1.x,1000);assert.equal(n.geometry.ep2.x,1300);steps.push('radial root and explicit face');
  await d.getByLabel('Equipment in model').selectOption(shell.id);await d.getByLabel('Actual equipment OD (mm)').fill('2100');await d.getByRole('button',{name:'Apply OD / wall',exact:true}).click();
  await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getInlineComponents().find(c=>c.type==='NOZZLE')?.geometry.ep1.x===1050);assert.equal(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getInlineComponents().find(c=>c.type==='NOZZLE').geometry.ep2.x),1300);steps.push('shell resize reseats nozzle and preserves face');
  const download=page.waitForEvent('download');await d.getByRole('button',{name:'Export LAFEA JSON',exact:true}).click();const exp=page.getByRole('dialog',{name:'Export editable LAFEA Local modeller'});await exp.getByRole('button',{name:'Download JSON'}).click();const doc=JSON.parse(await readFile(await (await download).path(),'utf8'));assert.equal(doc.schema,'local-stress/1');assert.ok(doc.features.some(f=>f.op==='subtract'));assert.ok(doc.features.some(f=>f.op==='trim-exterior'));steps.push('actual editable LAFEA JSON');
  await page.locator('#hifi-btn-undo').click();await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getInlineComponents().find(c=>c.type==='EQUIPMENT-SHELL')?.geometry.odMm===2000);await page.locator('#hifi-btn-redo').click();await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getInlineComponents().find(c=>c.type==='EQUIPMENT-SHELL')?.geometry.odMm===2100);
  const saved=page.waitForEvent('download');await page.locator('#hifi-btn-project-save').click();const file=await (await saved).path();const reopened=await context.newPage();try{await open(reopened);await reopened.locator('#hifi-input-project').setInputFiles({name:'equipment.eng25d',mimeType:'application/json',buffer:await readFile(file)});await reopened.waitForFunction(()=>window.__viewerShell.getRouteEngine().getInlineComponents().length===2);const model=await reopened.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model);assert.equal(model.routes.length,0);assert.equal(model.components.find(c=>c.id===shell.id).geometry.odMm,2100);assert.equal(model.components.find(c=>c.id===n.id).metadata.shellJoint.shellId,shell.id);}finally{await reopened.close();}steps.push('undo redo and shell-only project reopen');
  assert.deepEqual(errors,[]);return steps;
 }finally{await page.close();}
}
