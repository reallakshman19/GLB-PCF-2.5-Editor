import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,join,extname,relative,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const root=process.cwd(),deps=process.env.ENGINEERING_TEST_DEPS;
if(!deps)throw Error('ENGINEERING_TEST_DEPS required');
const {chromium}=await import(pathToFileURL(join(deps,'node_modules','playwright','index.mjs')).href);
const three=join(deps,'node_modules','three');
const productionHtml=await readFile(join(root,'index.html'),'utf8'),map=JSON.parse(productionHtml.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
map.imports.three='/__three/build/three.module.js';map.imports['three/addons/']='/__three/examples/jsm/';
const pageHtml='<!doctype html><html><head><meta charset="utf-8"><script type="importmap">'+JSON.stringify(map)+'</script></head><body><div id="canvas" style="position:relative;width:1000px;height:700px"></div></body></html>';
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/__engineering-test'){res.setHeader('content-type','text/html');res.end(pageHtml);return;}
  const dep=url.pathname.startsWith('/__three/'),base=dep?three:root,name=decodeURIComponent(url.pathname.slice(dep?9:1)),file=resolve(base,name),rel=relative(base,file);
  if(rel.startsWith('..')||isAbsolute(rel))throw Error('Invalid path');
  const data=await readFile(file),mime={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.html':'text/html','.wasm':'application/wasm'}[extname(file)]||'application/octet-stream';
  res.setHeader('content-type',mime);res.end(data);
 }catch{res.statusCode=404;res.end('Not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const address='http://127.0.0.1:'+server.address().port+'/__engineering-test';
console.log('R09_BROWSER_WORKSPACE '+root);
assert.match(root,/^D:\\/i,'Windows browser test must execute from D:');
let browser;
try{
 browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const context=await browser.newContext({viewport:{width:1100,height:800}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(address);
 const result=await page.evaluate(async()=>{
  const {SceneRenderer}=await import('/js/renderer/scene-renderer.js');
  // Use the actual piping geometry and symbol modules, without loading the
  // unrelated DXF/PCF import UI in this renderer-focused fixture.
  const {buildMesh,buildLabel}=await import('/domains/piping/geometry-builder.js');
  const {buildSupportSymbol}=await import('/domains/piping/symbol-library.js');
  const domain={name:'piping',buildMesh,buildLabel,buildSymbol:c=>c.type==='SUPPORT'?buildSupportSymbol(c):null};
  const {createRouteEngine}=await import('/editor/route-engine.js');
  const {RouteGroupReconciler}=await import('/js/renderer/route-group-reconciler.js');
  const {toThree}=await import('/geometry/pipe-geometry.js');
  const {EngineeringProjectClient}=await import('/runtime/engineering/project-client.js');
  const renderer=new SceneRenderer(document.getElementById('canvas')),engine=createRouteEngine(),reconcile=new RouteGroupReconciler();
  function require(v,m){if(!v)throw Error(m);}
  const points=Array.from({length:1001},(_,i)=>({x:(i%100)*1000,y:Math.floor(i/100)*2000,z:0}));
  const rid=engine.createPolyline(points,{size:'150',schedule:'40'});
  const components=engine.getDerivedComponents(),pipes=components.filter(c=>c.type==='PIPE').length;
  renderer.applyVisualProfile('3d');
  const t0=performance.now();renderer.loadComponents(components,{...domain,name:'unbatched-test'},true);renderer.renderNow();
  const unbatched={ms:performance.now()-t0,calls:renderer._renderer.info.render.calls};
  const t1=performance.now();renderer.loadComponents(components,domain,true);renderer.renderNow();
  const batched={ms:performance.now()-t1,calls:renderer._renderer.info.render.calls,pages:renderer._pipeBatches.pages.size,pipes:renderer._pipeBatches.size,allocated:[...renderer._pipeBatches.pages].reduce((n,p)=>n+p.allocated,0)};
  require(batched.pipes===pipes,'Not all authored pipes batched');require(batched.calls<unbatched.calls,'Draw call count not reduced');
  renderer.setView('plan');renderer.renderNow();renderer._scene.updateMatrixWorld(true);renderer._camera.updateMatrixWorld(true);
  const target=components.find(c=>c.type==='PIPE'),v=toThree(target.geometry.origin),ndc=renderer.projectWorldToNdc(v.x,v.y,v.z),hit=renderer.pick(ndc.x,ndc.y);
  require(hit?.comp?.id===target.id,'Instance picking mismatch: '+hit?.comp?.id);renderer.highlight(hit.mesh);
  require(renderer._pipeBatches.selected.has(target.id),'Instance selection missing');
  reconcile.reset(engine.getState().model);const route=engine.getActiveRoute(),node=route.nodes[500];
  const t2=performance.now();await engine.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:rid,nodeId:node.id,dx:0,dy:0,dz:250}}]);
  const diff=reconcile.diff(engine.getState().model);renderer.reconcileComponents(diff,domain,{allComponents:engine.getDerivedComponents()});renderer.renderNow();
  const edit={ms:performance.now()-t2,updated:diff.updated.length,added:diff.added.length,removed:diff.removedIds.length};
  require(diff.updated.some(c=>c.type==='PIPE'),'Local pipe update missing');renderer.dispose();engine.dispose();
  // Independent actual IndexedDB project worker; restore after browser reload.
  const small=createRouteEngine(),id=small.startRoute({x:0,y:0,z:0});small.addToPoint(id,{x:0,y:0,z:1000});small.addToPoint(id,{x:0,y:0,z:2000});small.undo();
  let saved;const ready=new Promise(r=>saved=r),client=new EngineeringProjectClient({onStatus:s=>{if(s.state==='saved')saved(s);if(s.state==='warning')saved(s);}});
  client.sync(small.getState());const status=await Promise.race([ready,new Promise(r=>setTimeout(()=>r({state:'timeout'}),15000))]);
  require(status.state==='saved','Recovery write failed: '+JSON.stringify(status));const projectId=client.projectId;client.dispose();small.dispose();
  return {unbatched,batched,edit,projectId};
 });
 await page.reload();
 const recovery=await page.evaluate(async projectId=>{
  const {EngineeringProjectClient}=await import('/runtime/engineering/project-client.js');
  const {createRouteEngine}=await import('/editor/route-engine.js');
  const client=new EngineeringProjectClient(),restored=await client.load(projectId),e=createRouteEngine();
  e.replaceProject(restored.project);const before=e.getActiveRoute().nodes.at(-1).z,redo=e.redo(),after=e.getActiveRoute().nodes.at(-1).z;client.dispose();e.dispose();return {before,redo,after,warnings:restored.warnings};
 },result.projectId);
 assert.equal(recovery.before,1000);assert.equal(recovery.redo,true);assert.equal(recovery.after,2000);assert.deepEqual(errors,[]);
 console.log('R09_BROWSER '+JSON.stringify({...result,recovery,chromiumVersion:browser.version()}));
 await context.close();
}finally{await browser?.close();await new Promise(r=>server.close(r));}
