import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cegToUxmlXml} from '../formats/uxml/ceg-uxml-bridge.js';
export async function runUxmlSupportBrowser(context,address){
 const page=await context.newPage(),steps=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 const fixture=JSON.parse(await readFile(new URL('./fixtures/phase08-editor-native-ceg.json',import.meta.url),'utf8'));
 const select=()=>page.evaluate(()=>{const s=window.__viewerShell;s.selectComponent(s.getRouteEngine().getDerivedComponents().find(c=>c.id==='S1'),null,'uxml-support-browser');});
 const controls=async()=>{const summary=page.getByText('Connections and component operations',{exact:true});if(!await summary.evaluate(n=>n.parentElement.open))await summary.click();};
 const station=async(rid,mm,button)=>{await controls();await page.getByRole('combobox',{name:'Support host route',exact:true}).selectOption(rid);await page.getByRole('combobox',{name:'Support host span',exact:true}).selectOption('source');await page.getByRole('spinbutton',{name:'Support host station (mm)',exact:true}).fill(String(mm));await page.getByRole('combobox',{name:'Support placement',exact:true}).selectOption('MOVE_TO_STATION');await page.getByRole('button',{name:button,exact:true}).click();};
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),{},{timeout:60000});await page.locator('#hifi-btn-piping').click();
  await page.locator('#hifi-input-pcf').setInputFiles({name:'support.uxml',mimeType:'application/xml',buffer:Buffer.from(cegToUxmlXml(fixture))});await page.waitForFunction(()=>!!window.__viewerShell.getRouteEngine().getState().model.uxmlSource);
  const rid=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes()[0].id);await select();await station(rid,500,'Attach existing support');await page.waitForFunction(id=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id===id)?.engineering?.some(e=>e.id==='S1'&&e.anchor.fraction===.5),rid);steps.push('attach existing support');
  await select();await station(rid,750,'Move existing support');await page.waitForFunction(id=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id===id)?.engineering?.some(e=>e.id==='S1'&&e.anchor.fraction===.75),rid);steps.push('move hosted support');
  await select();await controls();await page.getByRole('button',{name:'Detach support; retain XYZ and restraints',exact:true}).click();await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getInlineComponents().some(c=>c.id==='S1'&&c.geometry.origin.x===750));steps.push('detach support without deletion');
  const pending=page.waitForEvent('download',{timeout:30000});await page.locator('#hifi-btn-export-uxml').click();const xml=await readFile(await (await pending).path(),'utf8'),actual=await page.evaluate(text=>{const d=new DOMParser().parseFromString(text,'application/xml');const rows=t=>[...d.querySelectorAll(t+' > Item')].map(n=>JSON.parse(n.getAttribute('data')));return {components:rows('Components'),anchors:rows('Anchors'),supports:rows('Supports')};},xml);
  assert.equal(actual.components.filter(c=>c.id==='S1').length,1);assert.equal(actual.anchors.find(a=>a.id==='S1:ORIGIN').point.x,750);assert.equal(actual.components.find(c=>c.id==='S1').derived.engineeringAttributes['ENGINEERING-ATTACHMENT'],undefined);steps.push('toolbar export detached identity');assert.deepEqual(errors,[]);return steps;
 }finally{await page.close();}
}
