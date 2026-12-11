import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
export async function runEquipment3dConfigurations(context,address){
 const dir=join(process.env.RUNNER_TEMP||process.cwd(),'equipment-3d-downloads');await mkdir(dir,{recursive:true});const results=[];
 for(const [i,type] of ['radial','inclined','multiple'].entries()){
  const page=await context.newPage();try{
   await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),{},{timeout:60000});
   await page.locator('#hifi-btn-equipment-3d').click();const d=page.getByRole('dialog',{name:'Equipment 3D modeller'});await d.waitFor();
   const fill=async values=>{for(const [name,value] of Object.entries(values))await d.getByLabel(name,{exact:true}).fill(String(value));};
   if(i===0)for(const [width,height] of [[1100,800],[390,844]])for(const theme of ['DraftLight','DraftDark']){
    await page.setViewportSize({width,height});await page.locator('#hifi-select-theme').evaluate((s,value)=>{s.value=value;s.dispatchEvent(new Event('change',{bubbles:true}));},theme);
    const bounds=await d.evaluate(e=>{const r=e.getBoundingClientRect(),body=e.querySelector('.equipment-3d-body');return {inside:r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,scroll:getComputedStyle(body).overflowY,background:getComputedStyle(e).backgroundColor,color:getComputedStyle(e).color};});
    assert.ok(bounds.inside);assert.equal(bounds.scroll,'auto');assert.notEqual(bounds.background,bounds.color);results.push({width,height,theme,layout:'PASS'});
   }
   await page.setViewportSize({width:1100,height:800});
   await fill({'Shell equipment ID':'V-'+i,'Shell start X (mm)':0,'Shell start Y (mm)':0,'Shell start Z (mm)':0,'Shell end X (mm)':0,'Shell end Y (mm)':0,'Shell end Z (mm)':4000,'Shell actual OD (mm)':2000,'Shell actual wall (mm, optional)':20});
   await d.getByRole('button',{name:'Create equipment shell',exact:true}).click();await d.getByLabel('Nozzle shell attachment').waitFor();
   const shell=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getInlineComponents().find(c=>c.type==='EQUIPMENT-SHELL'));
   async function nozzle(k){const inclined=type==='inclined';if(k)await d.getByRole('button',{name:'Create nozzle',exact:true}).click();await d.getByLabel('Nozzle shell attachment').selectOption(shell.id);await d.getByLabel('Shell nozzle axis mode').selectOption(inclined?'inclined':'radial');
    if(inclined)await fill({'Neck root X (mm)':1000,'Neck root Y (mm)':0,'Neck root Z (mm)':1200,'Face X (mm)':1300,'Face Y (mm)':0,'Face Z (mm)':1250});
    else{await d.getByLabel('Radial position input').selectOption('shell');await fill({'Station from shell start (mm)':1200+1000*k,'Circumferential azimuth (deg)':90*k,'Projection beyond shell OD (mm)':300});}
    await fill({'Actual OD (mm)':100,'Actual wall (mm, optional)':5,'Nozzle tag':'N'+k});await d.getByRole('button',{name:'Create fixed nozzle',exact:true}).click();await d.getByText('Edit physical equipment',{exact:true}).waitFor();
   }
   await nozzle(0);if(type==='multiple')await nozzle(1);
   const actual=await page.evaluate(()=>{const e=window.__viewerShell.getRouteEngine();return {routes:e.getRoutes().length,records:e.getInlineComponents()};});assert.equal(actual.routes,0);const ns=actual.records.filter(c=>c.type==='NOZZLE');assert.equal(ns.length,type==='multiple'?2:1);for(const n of ns)assert.equal(n.metadata.shellJoint.shellId,shell.id);
   assert.ok(Math.abs(ns[0].geometry.ep1.x-1000)<1e-6);assert.ok(Math.abs(ns[0].geometry.ep2.x-1300)<1e-6);
   if(type==='multiple'){assert.ok(Math.abs(ns[1].geometry.ep1.y-1000)<1e-6);assert.ok(Math.abs(ns[1].geometry.ep2.y-1300)<1e-6);}
   await d.getByLabel('Equipment in model').selectOption(shell.id);const pending=page.waitForEvent('download');await d.getByRole('button',{name:'Export LAFEA JSON',exact:true}).click();await page.getByRole('button',{name:'Download JSON',exact:true}).click();
   const bytes=await readFile(await (await pending).path()),doc=JSON.parse(bytes.toString('utf8'));assert.equal(doc.schema,'local-stress/1');assert.equal(doc.features.filter(f=>f.op==='subtract').length,ns.length);assert.equal(doc.features.filter(f=>f.op==='trim-exterior').length,ns.length);await writeFile(join(dir,'model-'+i+'.json'),bytes);results.push({type,sourceRecords:actual.records.length,features:doc.features.length});
  }finally{await page.close();}
 }return results;
}
