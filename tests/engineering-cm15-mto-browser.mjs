import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
export async function runCm15OccurrenceDownload(context,address){
 const page=await context.newPage();try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()),{},{timeout:60000});await page.locator('#hifi-btn-piping').click();
  const expected=await page.evaluate(async()=>{
   const {createCatalogueLibrary}=await import('/data/catalogue/library.js'),{pipeCatalogueProperties}=await import('/core/engineering/catalogue-authoring.js'),{serializeEngineeringExport}=await import('/formats/engineering/export-snapshot.js');
   const lib=createCatalogueLibrary(),rows=(await lib.loadFamily('PIPE')).filter(p=>p.weightKgPerM>0&&p.odMm>0&&p.wallThicknessMm>0&&p.fieldSources?.weightKgPerM).slice(0,3),engine=window.__viewerShell.getRouteEngine();
   for(const [i,p] of rows.entries())await engine.executePrepared([{type:'ROUTE_POLYLINE_CREATE',payload:{routeId:'MTO-'+i,points:[{x:0,y:i*1000,z:0},{x:1000,y:i*1000,z:0}],spec:pipeCatalogueProperties({},p)}}]);
   const model=engine.getState().model;return {text:serializeEngineeringExport('mto-occurrences',{model}).text,ids:rows.map(p=>p.id)};
  });
  await page.locator('#hifi-btn-engineering-inventory').click();const dialog=page.locator('dialog').filter({hasText:'Authored piping material and support inventory'}),button=dialog.getByRole('button',{name:'Download occurrence MTO CSV'});await button.waitFor();assert.match(await dialog.innerText(),/3 items.*worker/s);
  const pending=page.waitForEvent('download');await button.click();const download=await pending,actual=await readFile(await download.path(),'utf8');assert.equal(actual,expected.text);assert.equal(download.suggestedFilename(),'engineering-mto-occurrences.csv');for(const id of expected.ids)assert.ok(actual.includes(id));return {sourceRecords:expected.ids.length,bytes:Buffer.byteLength(actual),worker:true,byteParity:true};
 }finally{await page.close();}
}
