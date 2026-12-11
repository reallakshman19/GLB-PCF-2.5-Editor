import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
// Actual production export action and native downloaded JSON, not a direct adapter call.
export async function runLafeaExportBrowser(context,address){
 const page=await context.newPage();try{
 await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()),{},{timeout:60000});await page.locator('#hifi-btn-piping').click();
 const expected=await page.evaluate(async()=>{const {createAuthoredEquipmentShell,createAuthoredNozzle}=await import('/core/engineering/authored-nozzle.js'),{buildLafeaModel}=await import('/formats/engineering/export-lafea.js'),s=window.__viewerShell,e=s.getRouteEngine(),pt=(x,y,z)=>({x,y,z}),shell=createAuthoredEquipmentShell({id:'LAF-S',equipment:'LAF-E',start:pt(0,0,0),end:pt(0,0,3000),odMm:1000,wallThicknessMm:20}),nozzle=createAuthoredNozzle({id:'LAF-N',equipment:'LAF-E',tag:'N1',shell,face:pt(700,0,1000),odMm:100,wallThicknessMm:5});await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[shell,nozzle]}});s.selectComponent(e.getDerivedComponents().find(c=>c.id===shell.id),null,'LAFEA-export');return buildLafeaModel({model:e.getState().model,revision:0,selectedId:shell.id,scope:'selected'}).document;});
 await page.locator('#hifi-btn-export-lafea').click();const d=page.getByRole('dialog',{name:'Export editable LAFEA Local modeller'});await d.locator('[data-lafea-summary]').filter({hasText:'2 source records'}).waitFor();
 const pending=page.waitForEvent('download');await d.getByRole('button',{name:'Download JSON'}).click();const download=await pending,doc=JSON.parse(await readFile(await download.path(),'utf8'));assert.deepEqual(doc,expected);assert.equal(download.suggestedFilename(),'lafea-local-stress.json');return {features:doc.features.length,sourceRecords:2,download:download.suggestedFilename()};
 }finally{await page.close();}
}
