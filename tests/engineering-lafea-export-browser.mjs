import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
// Actual DXF download bytes become the ONLY input to the LAFEA cross-app test.
export async function runLafeaExportBrowser(context,address){
 const dir=join(process.env.RUNNER_TEMP||process.cwd(),'cm-lafea-downloads');await mkdir(dir,{recursive:true});const results=[];
 for(let i=0;i<3;i++){
  const page=await context.newPage();try{
   await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()),{},{timeout:60000});await page.locator('#hifi-btn-piping').click();
   const expected=await page.evaluate(async i=>{const {lafeaExchangeFixture}=await import('/tests/engineering-lafea-exchange-fixture.mjs'),{bindAuthoredNozzle}=await import('/core/engineering/authored-nozzle.js'),{buildLafeaModel}=await import('/formats/engineering/export-lafea.js'),s=window.__viewerShell,e=s.getRouteEngine(),{shell,nozzles,points,spec}=lafeaExchangeFixture(i);await e.executePrepared([{type:'ROUTE_POLYLINE_CREATE',payload:{routeId:'R',points,spec}}]);const route=e.getRoutes().find(r=>r.id==='R');nozzles[0]=bindAuthoredNozzle(nozzles[0],{routeId:'R',nodeId:route.nodes[0].id});await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[shell,...nozzles]}});s.selectComponent(e.getDerivedComponents().find(c=>c.id===shell.id),null,'LAFEA-export');const output=buildLafeaModel({model:e.getState().model,revision:0,selectedId:shell.id,scope:'local'});return {document:output.document,warnings:output.warnings};},i);
   assert.deepEqual(expected.warnings,[]);
   await page.locator('#hifi-btn-export-lafea').click();const d=page.getByRole('dialog',{name:'Export editable LAFEA Local modeller'});await d.locator('[data-lafea-summary]').filter({hasText:'5 source records'}).waitFor();await d.getByLabel('LAFEA export scope').selectOption('local');await d.locator('[data-lafea-summary]').filter({hasText:'6 source records'}).waitFor();
   const pending=page.waitForEvent('download');await d.getByRole('button',{name:'Download JSON'}).click();const download=await pending,bytes=await readFile(await download.path()),doc=JSON.parse(bytes.toString('utf8'));assert.deepEqual(doc,expected.document);assert.equal(download.suggestedFilename(),'lafea-local-stress.json');await writeFile(join(dir,'model-'+i+'.json'),bytes);results.push({i,features:doc.features.length,sourceRecords:6,bytes:bytes.length});
  }finally{await page.close();}
 }return results;
}
