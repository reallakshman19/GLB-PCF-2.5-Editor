import assert from 'node:assert/strict';
export async function runFullOverviewBrowser(context,address){
 const page=await context.newPage(),results=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
 await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>Boolean(window.__viewerShell?.renderer&&window.__viewerShell?.getRouteEngine?.()),{},{timeout:60000});await page.locator('#hifi-btn-piping').click();
 const ids=await page.evaluate(async()=>{const s=window.__viewerShell,e=s.getRouteEngine(),ids=['IR45-A','IR45-B'];for(const [i,id] of ids.entries())await e.executePrepared([{type:'ROUTE_POLYLINE_CREATE',payload:{routeId:id,points:[{x:0,y:i*2000,z:i*2000},{x:2000,y:1000+i*2000,z:1000+i*2000}],spec:{size:'50',odMm:60,wallThicknessMm:4}}}]);const cs=ids.map(id=>e.getDerivedComponents().find(c=>c.type==='PIPE'&&c.attributes.ROUTE_ID===id));s.selectComponent(cs[0],null,'ir45');s.fitAll();return cs.map(c=>c.id);});
 const overview=page.locator('#hifi-inspector-shell details').filter({has:page.locator('summary',{hasText:'Linked model views'})});await overview.locator('summary').click();await overview.locator('canvas').first().waitFor();
 for(const [i,view,label] of [[0,'xy','Plan XY'],[1,'xz','Front XZ'],[2,'yz','Right YZ'],[3,'iso','ISO']]){
  const target=i%2===0?ids[1]:ids[0],where=await page.evaluate(async({view,target})=>{const {sceneCentrelineRows,sceneProjection}=await import('/js/ui/designer-scene-overview.js'),e=window.__viewerShell.getRouteEngine(),c=e.getDerivedComponents().find(x=>x.id===target),items=sceneProjection(sceneCentrelineRows(e.getState().model),view,320,220),r=items.find(x=>x.row.routeId===c.attributes.ROUTE_ID&&x.row.componentId===c.attributes.SEGMENT_ID);return r.points.map((v,i)=>v);},{view,target});
  const canvas=overview.locator('canvas[aria-label^="'+label+' selectable"]');await canvas.scrollIntoViewIfNeeded();const b=await canvas.boundingBox();await page.mouse.click(b.x+(where[0][0]+where[1][0])/2*b.width/320,b.y+(where[0][1]+where[1][1])/2*b.height/220);await page.waitForFunction(id=>window.__viewerShell.getSelectedComponent()?.id===id,target,{timeout:10000});assert.equal(await overview.evaluate(n=>n.open),true);results.push(view+' shell selection and expanded inspector');
 }
 assert.deepEqual(errors,[]);return results;
 }finally{await page.close();}
}
