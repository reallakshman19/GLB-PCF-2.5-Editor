import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
import assert from 'node:assert/strict';
export async function runThreeEditScaleBrowser(context,address){
 const page=await context.newPage(),errors=[];const evidence=await attachThreeEditEvidence(page,'scale');page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.__viewerShell?.getCadSession?.(),{},{timeout:60000});
  const text=['0','SECTION','2','ENTITIES'];for(let i=0;i<10000;i++)text.push('0','LINE','5',(i+32).toString(16),'8','0','10',String(i%100*10),'20',String(Math.floor(i/100)*10),'30','0','11',String(i%100*10+5),'21',String(Math.floor(i/100)*10+5),'31','2');text.push('0','CIRCLE','5','FFFF','8','0','10','-100','20','-100','30','0','40','5','0','ENDSEC','0','EOF','');
  await page.locator('#hifi-input-pcf').setInputFiles({name:'three-edit-scale.dxf',mimeType:'application/dxf',buffer:Buffer.from(text.join('\n'))});
  await page.waitForFunction(()=>window.__viewerShell.getCadSession().document?.entities.length===10001);
  await page.locator('#hifi-btn-mode-3d').click();await page.evaluate(()=>{const r=window.__viewerShell.renderer;r.setView('iso-ne');r.fitAll();});
  const measure=()=>page.evaluate(async()=>{const r=document.querySelector('#hifi-panel-three-edit.active')?window.__threeEdit.renderer:window.__viewerShell.renderer,frame=()=>new Promise(requestAnimationFrame),rows=[];for(let i=0;i<30;i++){const t=performance.now();r.renderNow();await frame();rows.push(performance.now()-t);}const s=[...rows].sort((a,b)=>a-b);return {n:rows.length,p50:s[14],p95:s[28],max:s.at(-1),drawCalls:r._renderer.info.render.calls,memory:{...r._renderer.info.memory}};});
  const baseline=await measure(),trigger=page.locator('#hifi-tab-three-edit');await trigger.click();
  const panel=page.locator('#hifi-panel-three-edit');await panel.waitFor();
  await page.evaluate(()=>window.__threeEdit.renderer.fitAll());const active=await measure();await evidence.capture('04-native-10000');
  const pick=await page.evaluate(()=>{const r=window.__threeEdit.renderer,s=window.__viewerShell.getCadSession(),expected=s.document.entities[0].id;r.setView('plan');r.renderNow();const p=r.projectWorldToNdc(2.5,2.5,1),hit=r.pick(p.x,p.y);return {expected,actual:hit?.comp?.sourceEntityId,pages:r._cadLinePages?.pages.size,entries:r._cadLinePages?.entries.size};});
  assert.equal(pick.actual,pick.expected);assert.equal(pick.entries,10000);const reveal=await page.evaluate(()=>{const t=window.__threeEdit,s=window.__viewerShell.getCadSession(),id=s.document.entities[9999].id;t.select(id);const rows=[...document.querySelectorAll('#hifi-panel-three-edit [data-source-id]')];return {count:rows.length,selected:rows.some(b=>b.dataset.sourceId===id&&b.getAttribute('aria-selected')==='true')};});assert.ok(reveal.selected&&reveal.count<=200);assert.ok(pick.pages<=Math.ceil(10000/256)+1);await page.evaluate(()=>{const s=window.__viewerShell,c=s.getCadSession().document.entities[0];window.__threeEdit.select(c.id);});
  await panel.getByLabel('ΔZ',{exact:true}).fill('5');const start=performance.now();await panel.getByRole('button',{name:'Apply',exact:true}).click();const editMs=performance.now()-start;
  const geometry=await page.evaluate(()=>{const s=window.__viewerShell.getCadSession();return {count:s.document.entities.length,z:s.document.entities[0].geometry.start.z,other:s.document.entities[9999].geometry.start.z};});
  assert.deepEqual(geometry,{count:10001,z:5,other:0});assert.deepEqual(errors,[]);
  return {entities:10000,baseline,active,editMs,geometry,pick,errors};
 }catch(error){await evidence.failure(error);throw error;}finally{await page.close();}
}
