import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
import assert from 'node:assert/strict';
async function runScale(context,address,count,mixed,curveCount=0,distant=false){
 const label=count+(mixed?'-mixed':'-lines')+(curveCount?'-curves-'+curveCount:'')+(distant?'-distant':''),page=await context.newPage(),errors=[];const evidence=await attachThreeEditEvidence(page,'scale-'+label);page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.__viewerShell?.getCadSession?.(),{},{timeout:60000});
  const text=['0','SECTION','2','ENTITIES'];for(let i=0;i<count;i++){const offset=distant?(i%2?1e9:-1e9):0; text.push('0','LINE','5',(i+32).toString(16),'8','0','10',String(offset+i%100*10),'20',String(Math.floor(i/100)*10),'30','0','11',String(offset+i%100*10+5),'21',String(Math.floor(i/100)*10+5),'31','2');}if(mixed)for(let i=0;i<Math.max(1,curveCount);i++)text.push('0','CIRCLE','5',(0x100000+i).toString(16),'8','0','10',String(-100-i*20),'20','-100','30','0','40','5');text.push('0','ENDSEC','0','EOF','');
  const loadAt=performance.now();await page.locator('#hifi-input-pcf').setInputFiles({name:'three-edit-scale-'+label+'.dxf',mimeType:'application/dxf',buffer:Buffer.from(text.join('\n'))});
  await page.waitForFunction(n=>window.__viewerShell.getCadSession().document?.entities.length===n,count+(mixed?Math.max(1,curveCount):0),{timeout:120000});const loadMs=performance.now()-loadAt;
  await page.locator('#hifi-btn-mode-3d').click();await page.evaluate(()=>{const r=window.__viewerShell.renderer;r.setView('iso-ne');r.fitAll();});
  const measure=()=>page.evaluate(async()=>{const r=document.querySelector('#hifi-panel-three-edit.active')?window.__threeEdit.renderer:window.__viewerShell.renderer,frame=()=>new Promise(requestAnimationFrame),rows=[];for(let i=0;i<30;i++){const t=performance.now();r.renderNow();await frame();rows.push(performance.now()-t);}const s=[...rows].sort((a,b)=>a-b);return {n:rows.length,p50:s[14],p95:s[28],max:s.at(-1),drawCalls:r._renderer.info.render.calls,memory:{...r._renderer.info.memory}};});
  const baseline=await measure(),trigger=page.locator('#hifi-tab-three-edit'),switchAt=performance.now();await trigger.click();
  const panel=page.locator('#hifi-panel-three-edit');await panel.waitFor();await page.waitForFunction(()=>!!window.__threeEdit.renderer?._cadLinePages,{},{timeout:120000});const switchMs=performance.now()-switchAt;
  await page.evaluate(()=>window.__threeEdit.renderer.fitAll());const active=await measure();await evidence.capture('native-'+label);
  const picked=await page.evaluate(({count,mixed})=>{const t=window.__threeEdit,r=t.renderer,s=window.__viewerShell.getCadSession(),results=[];
   for(const i of [0,Math.floor(count/3),Math.floor(count*2/3),count-1]){const e=s.document.entities[i];t.select(e.id);r.setView('plan');t.fitSelection();r.renderNow();const g=e.geometry,p=r.projectWorldToNdc((g.start.x+g.end.x)/2,(g.start.y+g.end.y)/2,(g.start.z+g.end.z)/2),hit=r.pick(p.x,p.y),rows=[...document.querySelectorAll('#hifi-panel-three-edit [data-source-id]')];results.push({expected:e.id,actual:hit?.comp?.sourceEntityId,rowCount:rows.length,revealed:rows.some(b=>b.dataset.sourceId===e.id&&b.getAttribute('aria-selected')==='true')});}
   const circle=mixed?s.document.entities[count]:null;let circleHit=null;if(circle){t.select(circle.id);r.setView('plan');t.fitSelection();r.renderNow();const p=r.projectWorldToNdc(-95,-100,0);circleHit={expected:circle.id,actual:r.pick(p.x,p.y)?.comp?.sourceEntityId};}
   return {results,circleHit,pages:r._cadLinePages?.pages.size,entries:r._cadLinePages?.entries.size};},{count,mixed});
  console.log('R10_NATIVE_SCALE_OBSERVATION '+JSON.stringify({count,mixed,curveCount,baseline,active,loadMs,switchMs,picked}));
  for(const p of picked.results){assert.equal(p.actual,p.expected);assert.ok(p.revealed&&p.rowCount<=200);}if(mixed)assert.equal(picked.circleHit.actual,picked.circleHit.expected);assert.equal(picked.entries,count+curveCount);if(!curveCount&&!distant)assert.ok(picked.pages<=Math.ceil(count/256)+1);
  await page.evaluate(()=>{const s=window.__viewerShell,c=s.getCadSession().document.entities[0];window.__threeEdit.select(c.id);});await panel.getByLabel('ΔZ',{exact:true}).fill('5');const start=performance.now();await panel.getByRole('button',{name:'Apply',exact:true}).click();const editMs=performance.now()-start;
  const geometry=await page.evaluate(n=>{const s=window.__viewerShell.getCadSession();return {count:s.document.entities.length,z:s.document.entities[0].geometry.start.z,other:s.document.entities[n-1].geometry.start.z};},count);
  assert.deepEqual(geometry,{count:count+(mixed?Math.max(1,curveCount):0),z:5,other:0});
  await page.locator('#hifi-tab-viewer').click();await page.evaluate(()=>window.__viewerShell.undoCad());await trigger.click();assert.equal(await page.evaluate(()=>window.__threeEdit.getComponents()[0].geometry.start.z),0);assert.deepEqual(errors,[]);
  return {entities:count,mixed,curveCount,baseline,active,loadMs,switchMs,editMs,geometry,picked,errors};
 }catch(error){await evidence.failure(error);throw error;}finally{await page.close();}
}
export async function runThreeEditScaleBrowser(context,address){
 const observations=[],failures=[];for(const args of [[10000,false],[1000,true],[10000,true],[50000,true],[1000,true,300],[1000,false,0,true]]){try{const value=await runScale(context,address,...args);observations.push({args,value});console.log('R11_SCALE_PASS '+JSON.stringify({args,value}));}catch(error){failures.push({args,message:error.message});console.error('R11_SCALE_FAIL '+JSON.stringify(failures.at(-1)));}}console.log('R11_SCALE_SUMMARY '+JSON.stringify({observations,failures}));if(failures.length)throw Error(failures.length+' native scale scenarios failed; see individual observations');return {observations,failures};
}
