import assert from 'node:assert/strict';
import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
export async function runThreeEditEngineeringBrowser(context,address){
 const page=await context.newPage(),evidence=await attachThreeEditEvidence(page,'engineering');
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),{},{timeout:60000});
  await page.locator('#hifi-btn-piping').click();
  const route=await page.evaluate(async()=>{
   const {createCatalogueLibrary}=await import('/data/catalogue/library.js'),rows=await createCatalogueLibrary().loadFamily('PIPE'),p=rows.find(r=>r.size==='100'&&r.schedule==='40'&&r.odMm>0&&r.wallThicknessMm>0&&r.source);
   if(!p)throw Error('Source-backed DN100 Sch40 pipe unavailable');
   const s=window.__viewerShell,e=s.getRouteEngine(),spec={size:p.size,schedule:p.schedule,odMm:p.odMm,wallThicknessMm:p.wallThicknessMm},id='3de-r04-route';
   await e.executePrepared([{type:'ROUTE_POLYLINE_CREATE',payload:{routeId:id,points:[{x:0,y:0,z:0},{x:4000,y:0,z:0},{x:4000,y:2500,z:0},{x:4000,y:2500,z:1500}],spec}}]);
   const c=e.getDerivedComponents().find(c=>c.attributes?.ROUTE_ID===id&&c.type==='PIPE');s.selectComponent(c);s.fitAll();return id;
  });
  await page.locator('#hifi-btn-three-edit').click();const panel=page.getByRole('region',{name:'3D Edit workspace'});await panel.waitFor();await panel.getByRole('button',{name:'Fit',exact:true}).click();await evidence.capture('05-engineering-route');
  await panel.getByLabel('Component ').selectOption('VALVE');await panel.getByRole('button',{name:'Catalogue',exact:true}).click();
  const d=page.getByRole('dialog',{name:'Component catalogue'});await d.waitFor();await d.locator('.designer-catalogue-row').first().waitFor();await d.locator('.designer-catalogue-row').first().click();await evidence.capture('06-catalogue');
  assert.ok(await page.evaluate(id=>window.__viewerShell.getRouteEngine().getRoutes().some(r=>r.id===id),route));return {route,catalogue:true};
 }catch(error){await evidence.failure(error);throw error;}finally{await page.close();}
}
