import assert from 'node:assert/strict';
// Real ASIM source loaded by the existing independent Chromium journey.
export async function auditScopeCommands(page,evidence){
 const panel=page.locator('#hifi-panel-three-edit'),search=panel.getByLabel('Search 3D model');
 const chosen=await page.evaluate(()=>{const rows=window.__threeEdit.getComponents();return rows.find(c=>c.type==='PIPE'&&c.attributes?.ROUTE_ID&&c.attributes?.SEGMENT_ID)?.id;});assert.ok(chosen);
 await search.fill(chosen);const row=panel.locator('[data-source-id]').first();
 await row.click();assert.equal(await row.getAttribute('data-source-id'),chosen);assert.ok(await panel.getByText('Live ID',{exact:true}).isVisible());const identity=await page.evaluate(()=>window.__threeEdit.getSourceIdentityAudit());assert.equal(identity.total,279);assert.equal(identity.counts.BRANCH_METADATA,13);assert.equal(identity.counts.LIVE,266);assert.equal(identity.rows.filter(r=>r.state==='LIVE'&&r.type==='SUPPORT').length,139);await evidence.capture('R02-ASIM-canonical-search');
 const before=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model);
 await panel.getByRole('button',{name:'Copy',exact:true}).click();const copy=panel.getByRole('region',{name:'Copy connected network'});await copy.waitFor();
 for(const [axis,value] of [['X','2000'],['Y','0'],['Z','0']])await copy.getByLabel('Copy delta '+axis+' mm').fill(value);
 await copy.getByRole('button',{name:'Preview copy',exact:true}).click();await copy.getByText('Copy preview:',{exact:false}).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model),before);
 await evidence.capture('R01-ASIM-copy-preview');await copy.getByRole('button',{name:'Apply copy',exact:true}).click();
 await page.waitForFunction(count=>window.__viewerShell.getRouteEngine().getRoutes().length>count,before.routes.length);
 await evidence.capture('R01-ASIM-copy-committed');await panel.getByRole('button',{name:'Undo',exact:true}).click();await page.waitForFunction(n=>window.__viewerShell.getRouteEngine().getRoutes().length===n,before.routes.length);
 assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model),before);
 await search.fill(chosen);await panel.locator('[data-source-id]').first().click();
 await panel.getByRole('button',{name:'Delete',exact:true}).click();const del=panel.getByRole('region',{name:'Delete engineering scope'});await del.waitFor();await del.getByRole('button',{name:'Preview deletion',exact:true}).click();await del.getByText('Deletion preview:',{exact:false}).waitFor();assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model),before);await page.waitForFunction(()=>window.__threeEdit.renderer._scene.getObjectByName('three-edit-prepared-network-preview')?.userData.removedPipeIds?.length>0);await evidence.capture('R02-ASIM-delete-preview');
 await del.getByRole('button',{name:'Apply deletion',exact:true}).click();await page.waitForFunction(id=>!window.__threeEdit.getComponents().some(c=>c.id===id),chosen);
 await evidence.capture('R01-ASIM-delete-committed');const deleted=await page.evaluate(async()=>{const m=window.__viewerShell.getRouteEngine().getState().model,{buildEngineeringExportGraph}=await import('/formats/engineering/export-graph.js'),g=buildEngineeringExportGraph({model:m}),receipt=m.uxmlSource.graph.document.sourceEditReceipts.at(-1);return {receipt,absent:!g.components[receipt.sourceId],linksValid:g.topologyLinks.every(l=>l.anchorIds.every(id=>Object.hasOwn(g.anchors,id)))};});assert.ok(deleted.receipt.removesSourceOwner&&deleted.absent&&deleted.linksValid);await panel.getByRole('button',{name:'Undo',exact:true}).click();await page.waitForFunction(id=>window.__threeEdit.getComponents().some(c=>c.id===id),chosen);
 assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model),before);
 const canvas=page.locator('#hifi-three-edit-canvas');await canvas.focus();await page.keyboard.press('Control+y');await page.waitForFunction(id=>!window.__threeEdit.getComponents().some(c=>c.id===id),chosen);await page.keyboard.press('Control+z');await page.waitForFunction(id=>window.__threeEdit.getComponents().some(c=>c.id===id),chosen);assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model),before);
 await search.fill('');
 await panel.getByRole('button',{name:'TopoFix',exact:true}).click();await panel.getByRole('button',{name:'Analyze physical connections',exact:true}).click();await panel.getByRole('button',{name:'Inspect gasket interfaces',exact:true}).waitFor();await panel.getByRole('button',{name:'Inspect gasket interfaces',exact:true}).click();await panel.getByText('22 physical gasket records',{exact:false}).waitFor();await evidence.capture('R02-ASIM-physical-gaskets');await panel.getByRole('button',{name:'Cancel',exact:true}).click();
}
