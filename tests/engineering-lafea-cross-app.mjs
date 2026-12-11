// Real cross-application import, actual LAFEA PR63 Vite/OCCT and browser UI.
// Run from the existing Windows D-drive workspace; no mocked kernel.
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
const root=resolve(process.argv[2]||'.lafea-upstream'),deps=process.env.ENGINEERING_TEST_DEPS;
assert.ok(deps);assert.match(process.cwd(),/^D:\\/i);
const {chromium}=await import(pathToFileURL(join(deps,'node_modules','playwright','index.mjs')).href);
const {createServer}=await import(pathToFileURL(join(root,'node_modules','vite','dist','node','index.js')).href);
const server=await createServer({root,server:{host:'127.0.0.1',port:5180,strictPort:false}});let browser;
const downloadDir=join(process.env.RUNNER_TEMP||process.cwd(),'cm-lafea-downloads');
function radialVolume(r){const n=20000,h=Math.PI/n;let sum=0;for(let i=0;i<=n;i++){const t=-Math.PI/2+i*h,c=Math.cos(t),y=r*Math.sin(t),f=2*r*r*c*c*(700-Math.sqrt(500*500-y*y));sum+=f*(i===0||i===n?1:i%2?4:2);}return sum*h/3;}
const want=radialVolume(50)-radialVolume(45);
try{
 await server.listen();const url='http://127.0.0.1:'+server.httpServer.address().port+'/modeller.html';
 browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});const context=await browser.newContext({acceptDownloads:true});
 const ledger=[];
 for(let i=0;i<3;i++){
  const page=await context.newPage();await page.goto(url,{waitUntil:'domcontentloaded'});const bytes=await readFile(join(downloadDir,'model-'+i+'.json')),doc=JSON.parse(bytes.toString('utf8')),expected=doc.features.filter(f=>f.id.endsWith(':world')).map(f=>f.id);
  const open=async value=>{await page.locator('#open').setInputFiles({name:'dx-lafea.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});await page.waitForFunction(()=>document.querySelector('#model-status').textContent.includes('Model opened'));await page.waitForFunction(()=>['ready','warning'].includes(document.querySelector('#kernel-status').dataset.state),{},{timeout:180000});const data=await page.evaluate(()=>({status:document.querySelector('#kernel-status').textContent,state:document.querySelector('#kernel-status').dataset.state,volumes:Object.fromEntries([...document.querySelectorAll('[data-kernel-feature]')].map(e=>[e.dataset.kernelFeature,Number(e.dataset.volume)]))}));assert.equal(data.state,'ready',data.status);for(const id of expected)assert.ok(data.volumes[id]>0,id+' '+data.status);return data;};
  const native=await open(doc);for(const k of [0,1]){const id='shell:S:nozzle:N'+k+':world',got=native.volumes[id];assert.ok(Math.abs(got-want)/want<1e-4,JSON.stringify({i,id,got,want}));}ledger.push({i,action:'import actual downloaded DXF JSON: 4 editable nozzle solids',volumeComparisons:2});
  const downloaded=page.waitForEvent('download');await page.locator('#save').click();const file=await downloaded,saved=JSON.parse(await readFile(await file.path(),'utf8'));assert.deepEqual(saved.features,doc.features);ledger.push({i,action:'native save and source identity'});
  await open(saved);ledger.push({i,action:'native reopen'});
  const pipe=doc.features.find(f=>f.id.endsWith(':world')&&f.params.dxFSource?.type==='PIPE')?.id,pipeWant=Math.PI*(50**2-45**2)*350;
  assert.ok(Math.abs(native.volumes[pipe]-pipeWant)/pipeWant<1e-5,JSON.stringify({i,pipe,got:native.volumes[pipe],pipeWant}));
  const edited='shell:S:nozzle:N1:axis',body='shell:S:nozzle:N1:world',length=doc.features.find(f=>f.id===edited).params.length,increment=10,expectedVolume=native.volumes[body]+Math.PI*(50**2-45**2)*increment;
  const measure=async(expected)=>{await page.waitForFunction(({body,expected})=>{const e=[...document.querySelectorAll('[data-kernel-feature]')].find(e=>e.dataset.kernelFeature===body);return document.querySelector('#kernel-status').dataset.state==='ready'&&e&&Math.abs(Number(e.dataset.volume)-expected)/expected<1e-5;},{body,expected},{timeout:180000});};
  await page.locator('[data-feature='+JSON.stringify(edited)+']').click();await page.locator('#fields input[name="length"]').fill(String(length+increment));await page.getByRole('button',{name:'Apply feature',exact:true}).click();await measure(expectedVolume);ledger.push({i,action:'edit nozzle native length and compare analytic increment'});
  await page.locator('#undo').click();await measure(native.volumes[body]);await page.locator('#redo').click();await measure(expectedVolume);ledger.push({i,action:'native undo and redo'});
  const editedDownload=page.waitForEvent('download');await page.locator('#save').click();const editedFile=await editedDownload,modified=JSON.parse(await readFile(await editedFile.path(),'utf8'));assert.equal(modified.features.find(f=>f.id===edited).params.length,length+increment);assert.equal(modified.features.find(f=>f.id===body).params.dxFSource.componentId,'N1');await open(modified);await measure(expectedVolume);ledger.push({i,action:'edited model save and reopen'});
  await page.close();
 }
 console.log('CM_A11_LAFEA_CROSS_APP '+JSON.stringify(ledger));assert.equal(ledger.length,18);
 const {verifyEquipment3dReceiver}=await import('./engineering-equipment-3d-receiver.mjs');console.log('EQUIPMENT_3D_RECEIVER '+JSON.stringify(await verifyEquipment3dReceiver(context,url)));
}finally{await browser?.close();await server.close();}
