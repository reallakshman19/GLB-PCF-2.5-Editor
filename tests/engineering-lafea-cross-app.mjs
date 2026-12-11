// Real cross-application import, actual LAFEA PR63 Vite/OCCT and browser UI.
// Run from the existing Windows D-drive workspace; no mocked kernel.
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import {buildLafeaModel} from '../formats/engineering/export-lafea.js';
import {createAuthoredEquipmentShell,createAuthoredNozzle,bindAuthoredNozzle} from '../core/engineering/authored-nozzle.js';
const root=resolve(process.argv[2]||'.lafea-upstream'),deps=process.env.ENGINEERING_TEST_DEPS;
assert.ok(deps);assert.match(process.cwd(),/^D:\\/i);
const {chromium}=await import(pathToFileURL(join(deps,'node_modules','playwright','index.mjs')).href);
const {createServer}=await import(pathToFileURL(join(root,'node_modules','vite','dist','node','index.js')).href);
const server=await createServer({root,server:{host:'127.0.0.1',port:5180,strictPort:false}});let browser;
const pt=(x=0,y=0,z=0)=>({x,y,z}),add=(a,b)=>pt(a.x+b.x,a.y+b.y,a.z+b.z);
const axisMaps=[p=>p,p=>pt(p.z,p.x,p.y),p=>pt(p.y,p.z,p.x)];
function model(i){
 const move=p=>add(axisMaps[i](p),pt(100,200,300));
 const shell=createAuthoredEquipmentShell({id:'S',equipment:'E',start:move(pt()),end:move(pt(0,0,3000)),odMm:1000,wallThicknessMm:20});
 const nozzles=[];
 for(const [k,[az,s,ax,tan]] of [[0,600,0,0],[90,1200,0,0],[180,1800,40,0],[270,2400,30,25]].entries()){
  const phi=az*Math.PI/180,n=pt(Math.cos(phi),Math.sin(phi),0),root=pt(500*n.x,500*n.y,s),face=pt(700*n.x-tan*n.y,700*n.y+tan*n.x,s+ax);
  nozzles.push(createAuthoredNozzle({id:'N'+k,equipment:'E',tag:'N'+k,root:move(root),face:move(face),odMm:100,wallThicknessMm:5,shell,attachmentMode:'inclined'}));
 }
 const p=nozzles[0].geometry.ep2,axis=axisMaps[i](pt(1)),end=add(p,pt(350*axis.x,350*axis.y,350*axis.z));nozzles[0]=bindAuthoredNozzle(nozzles[0],{routeId:'R',nodeId:'A'});
 const routes=[{id:'R',nodes:[{id:'A',...p},{id:'B',...end}],segments:[{id:'P',from:'A',to:'B',kind:'PIPE'}],spec:{size:'100',odMm:100,wallThicknessMm:5}}];
 const result=buildLafeaModel({model:{components:[shell,...nozzles],routes},revision:0,scope:'local',selectedId:'S'});assert.deepEqual(result.warnings,[]);return result.document;
}
function radialVolume(r){const n=20000,h=Math.PI/n;let sum=0;for(let i=0;i<=n;i++){const t=-Math.PI/2+i*h,c=Math.cos(t),y=r*Math.sin(t),f=2*r*r*c*c*(700-Math.sqrt(500*500-y*y));sum+=f*(i===0||i===n?1:i%2?4:2);}return sum*h/3;}
const want=radialVolume(50)-radialVolume(45);
try{
 await server.listen();const url='http://127.0.0.1:'+server.httpServer.address().port+'/modeller.html';
 browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});const context=await browser.newContext({acceptDownloads:true});
 const ledger=[];
 for(let i=0;i<3;i++){
  const page=await context.newPage();await page.goto(url,{waitUntil:'domcontentloaded'});const doc=model(i),expected=doc.features.filter(f=>f.id.endsWith(':world')).map(f=>f.id);
  const open=async value=>{await page.locator('#open').setInputFiles({name:'dx-lafea.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});await page.waitForFunction(()=>document.querySelector('#model-status').textContent.includes('Model opened'));await page.waitForFunction(()=>['ready','warning'].includes(document.querySelector('#kernel-status').dataset.state),{},{timeout:180000});const data=await page.evaluate(()=>({status:document.querySelector('#kernel-status').textContent,state:document.querySelector('#kernel-status').dataset.state,volumes:Object.fromEntries([...document.querySelectorAll('[data-kernel-feature]')].map(e=>[e.dataset.kernelFeature,Number(e.dataset.volume)]))}));assert.equal(data.state,'ready',data.status);for(const id of expected)assert.ok(data.volumes[id]>0,id+' '+data.status);return data;};
  const native=await open(doc);for(const k of [0,1]){const id='shell:S:nozzle:N'+k+':world',got=native.volumes[id];assert.ok(Math.abs(got-want)/want<1e-4,JSON.stringify({i,id,got,want}));}ledger.push({i,action:'import 4 editable nozzle solids',volumeComparisons:2});
  const downloaded=page.waitForEvent('download');await page.locator('#save').click();const file=await downloaded,saved=JSON.parse(await readFile(await file.path(),'utf8'));assert.deepEqual(saved.features,doc.features);ledger.push({i,action:'native save and source identity'});
  await open(saved);ledger.push({i,action:'native reopen'});
  const pipe='pipe:route%3AR%3Aseg%3AP:world',pipeWant=Math.PI*(50**2-45**2)*350;
  assert.ok(Math.abs(native.volumes[pipe]-pipeWant)/pipeWant<1e-5,JSON.stringify({i,pipe,got:native.volumes[pipe],pipeWant}));
  const edited='shell:S:nozzle:N1:axis',body='shell:S:nozzle:N1:world',length=doc.features.find(f=>f.id===edited).params.length,increment=10,expectedVolume=native.volumes[body]+Math.PI*(50**2-45**2)*increment;
  const measure=async(expected)=>{await page.waitForFunction(({body,expected})=>{const e=[...document.querySelectorAll('[data-kernel-feature]')].find(e=>e.dataset.kernelFeature===body);return document.querySelector('#kernel-status').dataset.state==='ready'&&e&&Math.abs(Number(e.dataset.volume)-expected)/expected<1e-5;},{body,expected},{timeout:180000});};
  await page.locator('[data-feature='+JSON.stringify(edited)+']').click();await page.locator('#fields input[name="length"]').fill(String(length+increment));await page.getByRole('button',{name:'Apply feature',exact:true}).click();await measure(expectedVolume);ledger.push({i,action:'edit nozzle native length and compare analytic increment'});
  await page.locator('#undo').click();await measure(native.volumes[body]);await page.locator('#redo').click();await measure(expectedVolume);ledger.push({i,action:'native undo and redo'});
  const editedDownload=page.waitForEvent('download');await page.locator('#save').click();const editedFile=await editedDownload,modified=JSON.parse(await readFile(await editedFile.path(),'utf8'));assert.equal(modified.features.find(f=>f.id===edited).params.length,length+increment);assert.equal(modified.features.find(f=>f.id===body).params.dxFSource.componentId,'N1');await open(modified);await measure(expectedVolume);ledger.push({i,action:'edited model save and reopen'});
  await page.close();
 }
 console.log('CM_A11_LAFEA_CROSS_APP '+JSON.stringify(ledger));assert.equal(ledger.length,18);
}finally{await browser?.close();await server.close();}
