import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
export async function runBatchCApplication(context,address){
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()&&window.__macroTerminal?.runScriptAsync),{},{timeout:60000});
  await page.locator('#hifi-btn-piping').click();
  const macro=await page.evaluate(async()=>{
   const report=await window.__macroTerminal.runScriptAsync('ROUTE SIZE=100 OD=114.3 WALL=6\nSTART 0,10000,0\nRUN 1000,0,0\nELBOW 90 UP\nRUN 0,0,1000 RADIUS=150\nEND',{stopOnError:true});
   const e=window.__viewerShell.getRouteEngine(),r=e.getRoutes()[0],bend=e.getDerivedComponents().find(c=>c.type==='ELBOW');
   if(!report.ok||!bend||!r)throw Error('Live macro route did not commit: '+JSON.stringify(report.summary));
   const physical={segments:r.segments.length,ports:Object.keys(r.engineering[0].ports),ep1:bend.geometry.ep1,ep2:bend.geometry.ep2,od:bend.geometry.odMm};
   // Real dimensioned support plates, overlapping by 100 mm in the model X axis.
   const plate=(id,x)=>({id,type:'SUPPORT',label:id,geometry:{origin:{x,y:0,z:0},supportProfile:'RECTANGULAR_PLATE',supportPlateLengthMm:200,supportPlateWidthMm:200,supportPlateThicknessMm:20,supportPlateOffsetMm:0,supportPlateAzimuthDeg:0},attributes:{'SUPPORT-KIND':'REST'},metadata:{source:{macro:'test-authored-dimensions'},warnings:[]}});
   await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[plate('C04-plate-A',0),plate('C04-plate-B',100)]}});
   return physical;
  });
  assert.equal(macro.segments,2);assert.equal(macro.od,114.3);assert.deepEqual(macro.ports,['runIn','runOut','center']);assert.ok(Math.abs(macro.ep1.x-850)<1e-8&&Math.abs(macro.ep2.z-150)<1e-8);
  await page.locator('#hifi-btn-engineering-diagnostics').click();
  const dialog=page.locator('dialog').filter({hasText:'Engineering connectivity and pipe clearance'});
  const contactButton=dialog.getByRole('button',{name:'Detailed physical contacts'});await contactButton.click();
  const row=dialog.locator('tr').filter({hasText:'C04-plate-A'}).filter({hasText:'C04-plate-B'});
  try{await row.waitFor({state:'visible',timeout:60000});}catch(e){console.log('C04_LIVE_UI_FAILURE '+JSON.stringify({error:e.message,panel:await dialog.innerText().catch(()=>null),pageErrors:errors}));throw e;}
  const firstText=await dialog.innerText();assert.match(firstText,/0 reused \/ [1-9]\d* recomputed pairs/);
  await contactButton.click();await row.waitFor({state:'visible',timeout:60000});
  const cachedText=await dialog.innerText();assert.match(cachedText,/[1-9]\d* reused \/ 0 recomputed pairs/);assert.match(cachedText,/[1-9]\d* capture reused \/ 0 captured components/);assert.match(cachedText,/0 mesh bytes transferred · 0 changed occurrences/);assert.match(cachedText,/0 occurrence records scanned/);assert.match(cachedText,/0 sender occurrences scanned/);
  await dialog.getByLabel('Rebuild all pairs').check();await contactButton.click();await row.waitFor({state:'visible',timeout:60000});
  const rebuiltText=await dialog.innerText();assert.match(rebuiltText,/0 reused \/ [1-9]\d* recomputed pairs/);
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:60000}),row.getByRole('button',{name:'Export OBJ'}).click()]);
  const file=await download.path(),obj=await readFile(file,'utf8'),vertices=obj.split('\n').filter(s=>s.startsWith('v ')).length,faces=obj.split('\n').filter(s=>s.startsWith('f ')).length,volume=Number(obj.match(/# Material volume m3: ([^\n]+)/)?.[1]);
  assert.ok(vertices>0&&faces>0);assert.ok(Math.abs(volume-.0004)<1e-9,'Boolean OBJ volume '+volume);
  assert.equal(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getInlineComponents().filter(c=>c.id.startsWith('C04-plate')).length),2);
  // Real settings UI: zero retention releases the worker, but current-pair OBJ remains available.
  await dialog.getByRole('button',{name:'Close',exact:true}).click();await dialog.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Runtime settings',exact:true}).click();const settings=page.getByRole('dialog').filter({hasText:'Engineering runtime settings'});await settings.getByLabel('Retained contact worker mesh buffer budget (MiB, 0 releases after each analysis)',{exact:false}).fill('0');await settings.getByRole('button',{name:'Apply',exact:true}).click();await settings.getByRole('button',{name:'Close',exact:true}).click();
  await page.locator('#hifi-btn-engineering-diagnostics').click();await contactButton.click();await row.waitFor({state:'visible',timeout:60000});assert.match(await dialog.innerText(),/worker released; Boolean actions recapture current operands/);
  const [freshDownload]=await Promise.all([page.waitForEvent('download',{timeout:60000}),row.getByRole('button',{name:'Export OBJ'}).click()]);const freshObj=await readFile(await freshDownload.path(),'utf8'),freshVolume=Number(freshObj.match(/# Material volume m3: ([^\n]+)/)?.[1]);assert.ok(Math.abs(freshVolume-.0004)<1e-9);assert.match(await dialog.innerText(),/Pair recaptured from current model/);
  assert.deepEqual(errors,[]);
  return {macro,contactCache:{first:firstText.match(/\d+ reused \/ \d+ recomputed pairs/)?.[0],cached:cachedText.match(/\d+ reused \/ \d+ recomputed pairs/)?.[0],rebuilt:rebuiltText.match(/\d+ reused \/ \d+ recomputed pairs/)?.[0]},boolean:{vertices,faces,volume,filename:download.suggestedFilename(),sourceComponentsRetained:2,zeroRetentionRecapturedVolume:freshVolume}};
 }finally{await page.close();}
}
