// Actual production app, browser worker, HUD controls, native session and DXF
// roundtrip. Synthetic fixtures only; private P132 stays off public CI.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,join,extname,relative,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {createCadDocumentSession} from '../js/ui/cad/cad-document-session.js';
import {DxfEntity} from '../formats/dxf/model/dxf-entity.js';
import {AddEntityCommand} from '../core/commands/cad/index.js';
import {DxfDocumentWriter} from '../formats/dxf/writer/dxf-document-writer.js';
const root=process.cwd(),deps=process.env.ENGINEERING_TEST_DEPS;
if(!deps)throw Error('ENGINEERING_TEST_DEPS required');
if(process.platform==='win32')assert.match(root,/^D:\\/i,'Windows browser test uses D:');
const {chromium}=await import(pathToFileURL(join(deps,'node_modules','playwright','index.mjs')).href);
const three=join(deps,'node_modules','three'),html=await readFile(join(root,'index.html'),'utf8');
const map=JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
map.imports.three='/__three/build/three.module.js';map.imports['three/addons/']='/__three/examples/jsm/';
const app=html.replace(/<script type="importmap">[\s\S]*?<\/script>/,'<script type="importmap">'+JSON.stringify(map)+'</script>');
const server=createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://localhost');if(url.pathname==='/'||url.pathname==='/index.html'){res.setHeader('content-type','text/html');res.end(app);return;}
 const dep=url.pathname.startsWith('/__three/'),base=dep?three:root,file=resolve(base,decodeURIComponent(url.pathname.slice(dep?9:1))),rel=relative(base,file);
 if(rel.startsWith('..')||isAbsolute(rel))throw Error('Invalid path');
 const data=await readFile(file),mime={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.wasm':'application/wasm'}[extname(file)]||'application/octet-stream';res.setHeader('content-type',mime);res.end(data);
}catch{res.statusCode=404;res.end('Not found');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const address='http://127.0.0.1:'+server.address().port+'/index.html?cadSelfCheck=1';
const p=(x,y,z=0)=>({x,y,z}),l=(x,y,X,Y)=>({type:'LINE',geometry:{start:p(x,y),end:p(X,Y)}});
const box=x=>[l(x,0,x+2,0),l(x+2,0,x+2,3),l(x+2,3,x,3),l(x,3,x,0)];
const lv=()=>[l(0,3,0,0),l(0,0,2,0),l(3,3,4,0),l(4,0,5,3)];
const hl=()=>[l(0,0,0,3),l(2,0,2,3),l(0,1.5,2,1.5),l(3,3,3,0),l(3,0,5,0)];
const rotate=(rows,deg)=>{const a=deg*Math.PI/180,q=v=>p(v.x*Math.cos(a)-v.y*Math.sin(a),v.x*Math.sin(a)+v.y*Math.cos(a),v.z);return rows.map(e=>({...e,geometry:{start:q(e.geometry.start),end:q(e.geometry.end)}}));};
function dxf(rows){const s=createCadDocumentSession();s.createBlankDocument('r05b.dxf');for(const e of rows)s.executeCommand(new AddEntityCommand(new DxfEntity(e)));return DxfDocumentWriter.write(s.document);}
const ring=Array.from({length:32},(_,i)=>{const q=j=>p(100*Math.cos(j*Math.PI/16),100*Math.sin(j*Math.PI/16));return {type:'LINE',geometry:{start:q(i),end:q(i+1)}};});
const hud=page=>page.locator('.hud-overlay');
const field=(page,name)=>hud(page).locator(`[data-field="${name}"]`);
const action=(page,name)=>hud(page).locator(`[data-action="${name}"]`);
async function load(page,rows,selection=[]){
 const count=await page.evaluate(({raw,selection})=>{const c=window.__cadCoordinator,r=c.openDxf(raw,'r05b-browser.dxf');if(selection.length)c._applySelection(selection.map(i=>r.document.entities[i]),'OCR test selection');return r.document.entities.length;},{raw:dxf(rows),selection});
 assert.equal(count,rows.length);
}
async function start(page){
 const button=page.locator('#hifi-btn-convert-ocr');
 if(await button.isVisible()){await button.click();}
 else {const input=page.locator('#hifi-cad-cmd-input');await input.fill('OCR');await input.press('Enter');}
 await page.waitForFunction(()=>window.__cadCoordinator.ocrConvertController?.isToolActive());
 await settled(page);
}
async function settled(page){await page.waitForFunction(()=>{const c=window.__cadCoordinator.ocrConvertController;return c?.plan&&!c.busy&&c.executionMode==='worker';},null,{timeout:30000});}
async function textMode(page,angle){await field(page,'textMode').selectOption('ocr-labels');await settled(page);await field(page,'textRotationDeg').fill(String(angle));await settled(page);}
async function noErrors(page){return page.evaluate(()=>window.__cadCoordinator.ocrConvertController?.executionMode);}
let browser,failures=[];
try{
 browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 for(const profile of [{name:'desktop',viewport:{width:1280,height:800}},{name:'mobile',viewport:{width:390,height:844},isMobile:true,hasTouch:true}]){
  const context=await browser.newContext({...profile.viewport?{viewport:profile.viewport}:{},isMobile:!!profile.isMobile,hasTouch:!!profile.hasTouch,acceptDownloads:true});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
   await page.goto(address,{waitUntil:'domcontentloaded',timeout:60000});
   await page.waitForFunction(()=>Boolean(window.__cadCoordinator&&window.__hudApi&&window._sceneRenderer),null,{timeout:60000});
   async function scenario(name,fn){try{await fn();console.log('OCR_R05B_BROWSER '+JSON.stringify({profile:profile.name,name,result:'PASS'}));}catch(e){failures.push({profile:profile.name,name,error:e.message});console.log('OCR_R05B_BROWSER '+JSON.stringify({profile:profile.name,name,result:'FAIL',error:e.message}));}}
   await scenario('geometry archive undo redo and continuous bound',async()=>{
    await load(page,[...ring,l(300,0,310,0),l(310,0,300,0)]);await start(page);
    await page.evaluate(()=>{window.__ocrPreviewWorker=window.__cadCoordinator.ocrConvertController.analysisClient.worker;});
    await field(page,'circleFitTol').fill('0.08');await settled(page);
    assert.equal(await page.evaluate(()=>window.__ocrPreviewWorker===window.__cadCoordinator.ocrConvertController.analysisClient.worker),true);
    const plan=await page.evaluate(()=>window.__cadCoordinator.ocrConvertController.plan.stats);assert.equal(plan.circles,0);assert.ok(plan.continuousDeviation.verifiedCount>=2);
    assert.match(await hud(page).innerText(),/Bound \/ verified/i);await hud(page).locator('[data-action="seg-replaceMode"][data-val="Archive"]').click();await settled(page);
    await page.evaluate(()=>{
     const controller=window.__cadCoordinator.ocrConvertController,session=window.__cadSession;
     window.__ocrHandoffObservation=null;
     const unsubscribe=session.subscribe(({reason})=>{if(reason==='execute'){window.__ocrHandoffObservation=controller.analysisClient.worker===null;unsubscribe();}});
    });
    await action(page,'cad-ocr-apply').click();await page.waitForFunction(()=>!!window.__cadSession.document.getLayer('_OCR_RAW'));
    assert.equal(await page.evaluate(()=>window.__ocrHandoffObservation),true);
    await page.evaluate(()=>{delete window.__ocrPreviewWorker;delete window.__ocrHandoffObservation;});
    const n=await page.evaluate(()=>window.__cadSession.document.entities.length);assert.ok(n>34);await page.evaluate(()=>window.__cadCoordinator.undo());assert.equal(await page.evaluate(()=>window.__cadSession.document.entities.length),34);
    await page.evaluate(()=>window.__cadCoordinator.redo());assert.equal(await page.evaluate(()=>window.__cadSession.document.entities.length),n);
   });
   await scenario('mechanical lookalike review and no-op apply',async()=>{
    await load(page,[...box(0),...box(3)],[0,1,2,3,4,5,6,7]);await start(page);await textMode(page,0);
    assert.equal(await page.evaluate(()=>window.__cadCoordinator.ocrConvertController.plan.textCandidates[0].text),'00');assert.equal(await field(page,'textTranscription').inputValue(),'');
    await page.evaluate(()=>{window.__ocrPreviewWorker=window.__cadCoordinator.ocrConvertController.analysisClient.worker;});
    await action(page,'cad-ocr-apply').click();await settled(page);assert.equal(await page.evaluate(()=>window.__cadSession.document.entities.length),8);assert.equal(await noErrors(page),'worker');
    assert.equal(await page.evaluate(()=>window.__ocrPreviewWorker===window.__cadCoordinator.ocrConvertController.analysisClient.worker),true);
    await page.evaluate(()=>{delete window.__ocrPreviewWorker;});
    await action(page,'cancel').click();await page.waitForFunction(()=>!window.__cadCoordinator.ocrConvertController.isToolActive());
   });
   await scenario('rotated disconnected text, native save and reopen',async()=>{
    const angle=profile.isMobile?90:30,rows=rotate(profile.isMobile?hl():lv(),angle),label=profile.isMobile?'HL':'LV';
    await load(page,rows,rows.map((_,i)=>i));await start(page);await textMode(page,angle);
    assert.equal(await page.evaluate(()=>window.__cadCoordinator.ocrConvertController.plan.textCandidates[0].text),label);await field(page,'textTranscription').fill(label);await settled(page);
    await action(page,'cad-ocr-apply').click();await page.waitForFunction(()=>window.__cadSession.document.entities.length===1&&window.__cadSession.document.entities[0].type==='MTEXT');
    const saved=await page.evaluate(async()=>{const c=window.__cadCoordinator,{bytes,delivery}=c.saveDxf('r05b-browser-text.dxf');const {DxfDocumentParser}=await import('/formats/dxf/parser/dxf-document-parser.js');const e=DxfDocumentParser.parse(bytes).entities[0];return {text:e.attributes.text,d:e.geometry.directionVector,delivery};});
    assert.equal(saved.text,label);assert.ok(Math.abs(saved.d.x-Math.cos(angle*Math.PI/180))<1e-6);assert.ok(Math.abs(saved.d.y-Math.sin(angle*Math.PI/180))<1e-6);assert.equal(saved.delivery,'download-initiated');
    await page.evaluate(()=>window.__cadCoordinator.undo());assert.equal(await page.evaluate(()=>window.__cadSession.document.entities.length),rows.length);
   });
   await scenario('selection invalidation and Escape cancellation',async()=>{
    await load(page,[...lv(),...box(20)],[0,1,2,3]);await start(page);await textMode(page,0);await field(page,'textTranscription').fill('LV');await settled(page);
    await page.evaluate(()=>{const c=window.__cadCoordinator;c._applySelection(c.session.document.entities.slice(4),'Changed selection');});
    await action(page,'cad-ocr-preview').click();await settled(page);assert.equal(await field(page,'textTranscription').inputValue(),'');
    await action(page,'cad-ocr-apply').click();await settled(page);assert.equal(await page.evaluate(()=>window.__cadSession.document.entities.length),8);
    await page.locator('#hifi-viewer-canvas').click({position:{x:5,y:5}});await page.keyboard.press('Escape');await page.waitForFunction(()=>!window.__cadCoordinator.ocrConvertController.isToolActive());
   });
   assert.deepEqual(errors,[]);
  }catch(e){failures.push({profile:profile.name,name:'boot/runtime',error:e.message});console.log('OCR_R05B_BROWSER '+JSON.stringify({profile:profile.name,result:'FAIL',error:e.message,errors}));}
  finally{await context.close();}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
console.log('OCR_R05B_BROWSER_SUMMARY '+JSON.stringify({planned:8,failures}));
assert.deepEqual(failures,[]);
