import assert from 'node:assert/strict';
import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
export async function runConnectedThreeEditBrowser(context,address){
 const page=await context.newPage(),results=[],failures=[],evidence=await attachThreeEditEvidence(page,'connected-r12');page.on('dialog',d=>d.accept());
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell&&!!window.__threeEdit);await page.locator('#hifi-tab-three-edit').click();const panel=page.locator('#hifi-panel-three-edit');
  const fixture=await page.evaluate(async()=>{const e=window.__viewerShell.getRouteEngine(),p=x=>({x,y:0,z:0}),spec={size:'100',odMm:114.3,wallThicknessMm:6.02},a=e.createPolyline([p(0),p(1000)],spec),b=e.createPolyline([p(1000),p(2000)],spec),[r,s]=e.getRoutes();await e.executeNetwork({type:'routeToPort',routeId:a,a:{routeId:a,nodeId:r.nodes.at(-1).id},b:{routeId:b,nodeId:s.nodes[0].id},offsetAngle:''});return {a,b};});
  await page.waitForFunction(id=>window.__threeEdit.getComponents().some(c=>c.attributes?.ROUTE_ID===id),fixture.a);
  const snapshot=()=>page.evaluate(({a,b})=>{const e=window.__viewerShell.getRouteEngine();return {routes:e.getRoutes().filter(r=>[a,b].includes(r.id)),connections:e.getState().model.connections};},fixture);
  for(const axis of ['x','y','z'])for(const value of [-250,-25,25,250]){
   const label=axis+'-'+value;
   try{
    const before=await snapshot();await page.evaluate(id=>window.__threeEdit.select(window.__threeEdit.getComponents().find(c=>c.type==='PIPE'&&c.attributes?.ROUTE_ID===id).id),fixture.a);await panel.getByRole('button',{name:'Edit attachment',exact:true}).click();for(const k of ['x','y','z'])await panel.getByLabel('Network delta '+k.toUpperCase()+' mm').fill(String(k===axis?value:0));
    await panel.getByRole('button',{name:'Move connected routes',exact:true}).click();await panel.getByRole('button',{name:'Apply prepared network change',exact:true}).waitFor();assert.deepEqual(await snapshot(),before);assert.ok(await page.evaluate(()=>window.__threeEdit.renderer._scene.getObjectByName('three-edit-prepared-network-preview')?.userData.changedRows>0));
    // Editing a prepared delta must invalidate the previous ghost/command.
    if(value===-250){await panel.getByLabel('Network delta '+axis.toUpperCase()+' mm').fill(String(value+1));await panel.getByRole('button',{name:'Apply prepared network change',exact:true}).waitFor({state:'hidden'});assert.deepEqual(await snapshot(),before);await panel.getByLabel('Network delta '+axis.toUpperCase()+' mm').fill(String(value));await panel.getByRole('button',{name:'Move connected routes',exact:true}).click();await panel.getByRole('button',{name:'Apply prepared network change',exact:true}).waitFor();}
    await panel.getByRole('button',{name:'Apply prepared network change',exact:true}).click();await page.waitForFunction(({a,axis,value,initial})=>window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id===a).nodes[0][axis]===initial+value,{a:fixture.a,axis,value,initial:before.routes.find(r=>r.id===fixture.a).nodes[0][axis]});
    const after=await snapshot();for(const r of after.routes)for(const node of r.nodes){const old=before.routes.find(q=>q.id===r.id).nodes.find(q=>q.id===node.id);for(const k of ['x','y','z'])assert.equal(node[k],old[k]+(k===axis?value:0));}assert.deepEqual(after.connections,before.connections);
    await page.locator('#hifi-tab-viewer').click();await page.evaluate(()=>window.__viewerShell.getRouteEngine().undoAsync());await page.locator('#hifi-tab-three-edit').click();assert.deepEqual(await snapshot(),before);assert.equal(await page.evaluate(()=>!!window.__threeEdit.renderer._scene.getObjectByName('three-edit-prepared-network-preview')),false);results.push({label,passed:true});console.log('R12_CONNECTED_PASS '+label);if(value===250)await evidence.capture('connected-'+axis);
   }catch(error){failures.push({label,error:error.message});console.error('R12_CONNECTED_FAIL '+JSON.stringify(failures.at(-1)));await evidence.capture('failure-'+label);}
  }
  console.log('R12_CONNECTED_SUMMARY '+JSON.stringify({results,failures}));return {results,failures};
 }finally{await page.close();}
}
