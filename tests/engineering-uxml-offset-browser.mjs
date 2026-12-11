import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cegToUxmlXml} from '../formats/uxml/ceg-uxml-bridge.js';
export async function runUxmlOffsetBrowser(context,address){
 const page=await context.newPage(),steps=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 const fixture=JSON.parse(await readFile(new URL('./fixtures/phase08-editor-native-ceg.json',import.meta.url),'utf8'));
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),{},{timeout:60000});await page.locator('#hifi-btn-piping').click();
  await page.locator('#hifi-input-pcf').setInputFiles({name:'offset.uxml',mimeType:'application/xml',buffer:Buffer.from(cegToUxmlXml(fixture))});await page.waitForFunction(()=>!!window.__viewerShell.getRouteEngine().getState().model.uxmlSource);
  const rid=await page.evaluate(()=>{const s=window.__viewerShell,e=s.getRouteEngine();s.selectComponent(e.getDerivedComponents().find(c=>c.id==='S1'),null,'uxml-offset-browser');return e.getRoutes()[0].id;});
  const section=page.getByText('Connections and component operations',{exact:true});if(!await section.evaluate(n=>n.parentElement.open))await section.click();
  await page.getByRole('combobox',{name:'Support host route',exact:true}).selectOption(rid);await page.getByRole('combobox',{name:'Support host span',exact:true}).selectOption('source');await page.getByRole('spinbutton',{name:'Support host station (mm)',exact:true}).fill('500');await page.getByRole('combobox',{name:'Support placement',exact:true}).selectOption('MOVE_WITH_OFFSET');
  for(const [axis,value] of [['X','0'],['Y','25'],['Z','-150']])await page.getByRole('spinbutton',{name:'Support offset '+axis+' (mm)',exact:true}).fill(value);
  await page.getByRole('button',{name:'Attach existing support',exact:true}).click();await page.waitForFunction(id=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id===id)?.engineering?.some(e=>e.id==='S1'&&e.anchor.offsetMm?.z===-150),rid);steps.push('explicit offset authored in actual inspector');
  const pending=page.waitForEvent('download',{timeout:30000});await page.locator('#hifi-btn-export-uxml').click();const xml=await readFile(await (await pending).path(),'utf8'),actual=await page.evaluate(text=>{const d=new DOMParser().parseFromString(text,'application/xml'),rows=t=>[...d.querySelectorAll(t+' > Item')].map(n=>JSON.parse(n.getAttribute('data')));return {anchors:rows('Anchors'),supports:rows('Supports')};},xml);
  assert.deepEqual(actual.anchors.find(a=>a.id==='S1:ORIGIN').point,{x:500,y:25,z:-150});assert.ok(actual.supports[0].hostCandidates.some(h=>h.confidence==='EXPLICIT_ENGINEERING'&&Math.abs(h.distanceMm-Math.hypot(25,150))<1e-6));steps.push('native export exact offset and explicit host');assert.deepEqual(errors,[]);return steps;
 }finally{await page.close();}
}
