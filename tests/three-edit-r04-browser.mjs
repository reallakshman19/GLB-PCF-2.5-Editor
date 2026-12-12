import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
export async function auditR04Browser(page,evidence){
 const panel=page.locator('#hifi-panel-three-edit'),canvas=panel.locator('.three-edit-canvas canvas'),search=panel.getByLabel('Search 3D model'),observations=[];
 const targets=await page.evaluate(()=>{const cs=window.__threeEdit.getComponents(),families=['PIPE','SUPPORT','FLANGE','GASKET','ELBOW','INSTRUMENT'];return families.flatMap(type=>cs.filter(c=>c.type===type).slice(0,5).map(c=>({id:c.id,type:c.type})));});
 for(const target of targets){
  await search.fill(target.id);const row=panel.locator('[data-source-id]').first();await row.click();assert.equal(await row.getAttribute('data-source-id'),target.id);
  await panel.getByRole('button',{name:'Fit selection',exact:true}).click();
  const point=await page.evaluate(async id=>{const t=window.__threeEdit,r=t.renderer,c=t.getComponents().find(x=>x.id===id),g=c.geometry||{},p=g.ep1&&g.ep2?Object.fromEntries(['x','y','z'].map(k=>[k,(g.ep1[k]+g.ep2[k])/2])):g.origin||g.cp||g.point;if(!p||!['x','y','z'].every(k=>Number.isFinite(p[k])))return null;const {toThree}=await import('/geometry/pipe-geometry.js');r.renderNow();r._camera.updateMatrixWorld();const v=toThree(p).project(r._camera),b=r._renderer.domElement.getBoundingClientRect();return {x:b.left+(v.x+1)*b.width/2,y:b.top+(1-v.y)*b.height/2,inside:Math.abs(v.x)<1&&Math.abs(v.y)<1};},target.id);
  if(!point?.inside){observations.push({...target,result:'outside-or-no-source-point'});continue;}
  const start=performance.now();await page.mouse.click(point.x,point.y);const got=await page.evaluate(()=>({hit:window.__threeEdit.getLastPick(),selection:window.__threeEdit.getSelection()}));
  observations.push({...target,hit:got.hit,selection:got.selection,ms:performance.now()-start,result:got.hit?.id===target.id&&got.selection.includes(target.id)?'exact':got.hit?.kind==='hit'?'occluded-or-other-owner':got.hit?.kind||'no-pick'});
  if(got.hit?.kind==='hit')assert.ok(got.selection.includes(got.hit.id),'Canvas hit and model selection must agree');
  if(got.hit?.id!==target.id){await page.mouse.click(point.x,point.y,{button:'right'});const overlap=panel.locator('.three-edit-context [data-pick-owner]').filter({visible:true});const owners=await overlap.evaluateAll(nodes=>nodes.map(n=>n.dataset.pickOwner));observations.at(-1).overlapOwners=owners;if(owners.includes(target.id)){const chosen=panel.locator('.three-edit-context [data-pick-owner]').filter({visible:true});for(const item of await chosen.all())if(await item.getAttribute('data-pick-owner')===target.id){await item.click();break;}assert.ok((await page.evaluate(()=>window.__threeEdit.getSelection())).includes(target.id));observations.at(-1).overlapResolved=true;}else await page.keyboard.press('Escape');}
 }
 await search.fill('');
 const inventory=await page.evaluate(()=>window.__threeEdit.getCommandInventory());assert.equal(new Set(inventory.map(d=>d.id)).size,inventory.length);
 const layouts=[];for(const [width,height] of [[1440,900],[800,720],[390,844]]){
  await page.setViewportSize({width,height});await panel.locator('.three-edit-toolbar').evaluate(e=>e.scrollLeft=e.scrollWidth);await page.waitForTimeout(80);
  const trigger=panel.getByRole('button',{name:'Commands',exact:true}),b=await trigger.boundingBox();assert.ok(b&&b.x>=0&&b.x+b.width<=width+1,'Commands must remain reachable at toolbar end');
  await trigger.click();const dialog=panel.getByRole('dialog',{name:'3D Edit commands'});const labels=await dialog.locator('button').allTextContents();assert.ok(inventory.every(d=>labels.includes(d.label)),'Palette contains every registered toolbar and camera command');await dialog.getByRole('button',{name:'Fit',exact:true}).click();await trigger.click();await dialog.getByRole('button',{name:'Top',exact:true}).click();await trigger.click();await dialog.getByRole('button',{name:'ISO',exact:true}).click();layouts.push({width,height,commands:inventory.length,executed:['Fit','Top','ISO']});await evidence.capture('R04-command-access-'+width);
 }
 await page.setViewportSize({width:1100,height:800});
 const dir=join(process.cwd(),'artifacts','three-edit');await mkdir(dir,{recursive:true});await writeFile(join(dir,'R04-pick-command-observations.json'),JSON.stringify({observations,layouts,inventory},null,2));
 console.log('R04_PICK_COMMAND '+JSON.stringify({attempted:observations.length,exact:observations.filter(x=>x.result==='exact').length,layouts}));return {observations,layouts};
}
