import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cegToUxmlXml,uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {serializeEngineeringUxml} from '../formats/engineering/export-uxml.js';
import {createAuthoredEquipmentShell,createAuthoredNozzle} from '../core/engineering/authored-nozzle.js';
export async function runUxmlEquipmentBrowser(context,address){
 const page=await context.newPage(),steps=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 const fixture=JSON.parse(await readFile(new URL('./fixtures/phase08-editor-native-ceg.json',import.meta.url),'utf8')),m=hydrateEditableUxml(uxmlToCeg(cegToUxmlXml(fixture),{skipCatalogueEnrichment:true})).project.model;
 const shell=createAuthoredEquipmentShell({id:'VESSEL',equipment:'V-1',start:{x:0,y:3000,z:0},end:{x:2000,y:3000,z:0},odMm:1000,wallThicknessMm:12});
 const nozzle=createAuthoredNozzle({id:'N1',equipment:'V-1',tag:'N1',root:{x:1000,y:3500,z:0},face:{x:1000,y:3800,z:0},odMm:114.3,wallThicknessMm:6.02,shell,attachmentMode:'inclined'});m.components.push(shell,nozzle);
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),{},{timeout:60000});await page.locator('#hifi-btn-piping').click();
  await page.locator('#hifi-input-pcf').setInputFiles({name:'equipment.uxml',mimeType:'application/xml',buffer:Buffer.from(serializeEngineeringUxml({model:m}).text)});
  await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getInlineComponents().some(c=>c.id==='VESSEL'&&c.fixed));steps.push('native equipment import');
  await page.evaluate(()=>{const s=window.__viewerShell;s.selectComponent(s.getRouteEngine().getDerivedComponents().find(c=>c.id==='VESSEL'),null,'uxml-equipment-browser');s.fitAll();});
  await page.getByText('Edit physical equipment',{exact:true}).click();await page.getByRole('spinbutton',{name:'Actual equipment OD (mm)',exact:true}).fill('1100');await page.getByRole('button',{name:'Apply OD / wall',exact:true}).click();
  await page.waitForFunction(()=>{const c=window.__viewerShell.getRouteEngine().getInlineComponents();return c.find(x=>x.id==='VESSEL')?.geometry.odMm===1100&&Math.abs(c.find(x=>x.id==='N1')?.geometry.ep1.y-3550)<1e-6;});steps.push('actual shell inspector resize and nozzle reseat');
  const pending=page.waitForEvent('download',{timeout:30000});await page.locator('#hifi-btn-export-uxml').click();const xml=await readFile(await (await pending).path(),'utf8'),graph=uxmlToCeg(xml,{skipCatalogueEnrichment:true}).ceg,n=graph.components.N1;
  assert.equal(graph.components.VESSEL.derived.engineeringGeometry.odMm,1100);assert.equal(graph.anchors[n.anchorIds.find(id=>graph.anchors[id].role==='EP2')].point.y,3800);steps.push('toolbar UXML export fixed face retained');assert.deepEqual(errors,[]);return steps;
 }finally{await page.close();}
}
