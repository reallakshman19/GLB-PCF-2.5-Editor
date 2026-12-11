import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
export async function verifyEquipment3dReceiver(context,url){
 const results=[],dir=join(process.env.RUNNER_TEMP||process.cwd(),'equipment-3d-downloads');
 for(const [i,type] of ['radial','inclined','multiple'].entries()){
  const page=await context.newPage();try{
   const bytes=await readFile(join(dir,'model-'+i+'.json')),doc=JSON.parse(bytes.toString('utf8')),world=doc.features.filter(f=>f.id.endsWith(':world'));
   await page.goto(url,{waitUntil:'domcontentloaded'});
   async function open(buffer){await page.locator('#open').setInputFiles({name:'equipment.json',mimeType:'application/json',buffer});await page.waitForFunction(()=>document.querySelector('#model-status').textContent.includes('Model opened'));await page.waitForFunction(()=>['ready','warning'].includes(document.querySelector('#kernel-status').dataset.state),{},{timeout:180000});return page.evaluate(()=>({status:document.querySelector('#kernel-status').textContent,state:document.querySelector('#kernel-status').dataset.state,volumes:Object.fromEntries([...document.querySelectorAll('[data-kernel-feature]')].map(e=>[e.dataset.kernelFeature,Number(e.dataset.volume)]))}));}
   const first=await open(bytes);assert.equal(first.state,'ready',first.status);assert.equal(world.length,type==='multiple'?3:2);for(const f of world)assert.ok(first.volumes[f.id]>0,f.id);
   const pending=page.waitForEvent('download');await page.locator('#save').click();const saved=await readFile(await (await pending).path());assert.deepEqual(JSON.parse(saved.toString('utf8')).features,doc.features);const reopened=await open(saved);assert.equal(reopened.state,'ready');for(const f of world)assert.ok(Math.abs(first.volumes[f.id]-reopened.volumes[f.id])/first.volumes[f.id]<1e-8);
   results.push({type,worldBodies:world.length,volumes:world.map(f=>({id:f.id,volume:reopened.volumes[f.id]})),sourceIdentity:'exact',reopen:'PASS'});
  }finally{await page.close();}
 }return results;
}
