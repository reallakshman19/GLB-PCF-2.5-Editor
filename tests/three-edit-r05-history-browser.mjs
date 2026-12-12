import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
export async function auditHistory(page,cycles){
 const panel=page.locator('#hifi-panel-three-edit'),samples=[];
 await page.evaluate(()=>{window.__r05HistoryAfter=JSON.stringify(window.__viewerShell.getRouteEngine().getState().model);window.__r05HistoryBefore=null;});
 try{for(let i=0;i<cycles;i++){
  const start=performance.now();await panel.getByRole('button',{name:'Undo',exact:true}).click();
  await page.waitForFunction(()=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)!==window.__r05HistoryAfter);
  assert.equal(await page.evaluate(()=>{const s=JSON.stringify(window.__viewerShell.getRouteEngine().getState().model);if(window.__r05HistoryBefore===null)window.__r05HistoryBefore=s;return s===window.__r05HistoryBefore;}),true);
  await panel.getByRole('button',{name:'Redo',exact:true}).click();
  await page.waitForFunction(()=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)===window.__r05HistoryAfter);samples.push(performance.now()-start);
 }}finally{await page.evaluate(()=>{delete window.__r05HistoryAfter;delete window.__r05HistoryBefore;});await writeFile('artifacts/three-edit/R05-history-observations.json',JSON.stringify({requested:cycles,completed:samples.length,samples},null,2));}
 return {cycles:samples.length,samples};
}
