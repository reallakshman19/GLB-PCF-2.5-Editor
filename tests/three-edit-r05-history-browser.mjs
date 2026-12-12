import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
export async function auditHistory(page,cycles){
 const panel=page.locator('#hifi-panel-three-edit'),snapshot=()=>page.evaluate(()=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)),edited=await snapshot(),samples=[];
 for(let i=0;i<cycles;i++){
  const start=performance.now();await panel.getByRole('button',{name:'Undo',exact:true}).click();await page.waitForFunction(expected=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)!==expected,edited);
  const before=await snapshot();assert.notEqual(before,edited);
  await panel.getByRole('button',{name:'Redo',exact:true}).click();await page.waitForFunction(expected=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)===expected,edited);samples.push(performance.now()-start);
 }
 await writeFile('artifacts/three-edit/R05-history-observations.json',JSON.stringify({cycles,samples},null,2));return {cycles,samples};
}
