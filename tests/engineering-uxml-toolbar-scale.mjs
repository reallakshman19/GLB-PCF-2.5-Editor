// Actual file input and toolbar download using D-drive runner browser.
// Analytical fixture, not a customer industrial model. File bytes are
// written to disk incrementally, not passed as a giant Playwright buffer.
import assert from 'node:assert/strict';
import {createWriteStream,openAsBlob} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import {performance} from 'node:perf_hooks';
import {cegToUxmlBlob,uxmlBlobToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {uxmlScaleSource} from './engineering-uxml-scale-source.mjs';
export async function runUxmlToolbarScale(context,address){
 const folder=await mkdtemp(join(tmpdir(),'uxml-toolbar-')),results=[];
 try{for(const count of [10000,50000,100000]){
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));let cdp;
  const row={count,status:'FAIL',memory:[]};let source,downloaded;
  try{
   cdp=await context.newCDPSession(page);const memory=async phase=>{const before=await cdp.send('Runtime.getHeapUsage');await cdp.send('HeapProfiler.collectGarbage');row.memory.push({phase,beforeGC:before,...await cdp.send('Runtime.getHeapUsage')});};
   const file=join(folder,'native-'+count+'.uxml');source=cegToUxmlBlob(uxmlScaleSource(count));await pipeline(Readable.fromWeb(source.stream()),createWriteStream(file));row.sourceBytes=source.size;source=null;
   await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded',timeout:60000});await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),{},{timeout:60000});await page.locator('#hifi-btn-piping').click();await memory('before-import');
   let t=performance.now();await page.locator('#hifi-input-pcf').setInputFiles(file);await page.waitForFunction(n=>{const s=window.__viewerShell,m=s?.getRouteEngine().getState().model;return m?.uxmlSource&&m.routes.length===n&&s.renderer._pipeBatches.size===n;},count,{timeout:180000});row.importMs=performance.now()-t;await memory('after-import');
   const actual=await page.evaluate(async n=>{const e=window.__viewerShell.getRouteEngine(),r=e.getRoutes()[Math.floor(n/2)];await e.executeAsync({type:'SET_ENGINEERING_PROPERTY',payload:{routeId:r.id,segmentId:'source',key:'isonote',value:'TOOLBAR-SCALE'}});return e.getState().model.connections.length;},count);assert.equal(actual,count-1);
   const button=page.locator('#hifi-btn-export-uxml'),cancel=page.locator('#hifi-btn-cancel-native-exports');let downloads=0;page.on('download',()=>downloads++);
   // Abort within the same browser task after starting actual toolbar export.
   await page.evaluate(()=>{document.getElementById('hifi-btn-export-uxml').click();document.getElementById('hifi-btn-cancel-native-exports').click();});await cancel.waitFor({state:'hidden',timeout:180000});assert.equal(downloads,0);row.cancelled=true;
   const pending=page.waitForEvent('download',{timeout:180000});t=performance.now();await button.click();downloaded=await pending;row.exportMs=performance.now()-t;const dest=join(folder,'export-'+count+'.uxml');await downloaded.saveAs(dest);await memory('after-export');
   const blob=await openAsBlob(dest);row.exportBytes=blob.size;const {ceg}=await uxmlBlobToCeg(blob,{skipCatalogueEnrichment:true,deferGeometry:true});assert.equal(Object.keys(ceg.components).length,count);assert.equal(Object.keys(ceg.anchors).length,count*2);assert.equal(ceg.topologyLinks.length,count-1);assert.equal(ceg.components['P'+Math.floor(count/2)].attributes.ISONOTE,'TOOLBAR-SCALE');assert.equal(ceg.anchors['P'+(count-1)+':EP2'].point.x,count*1000);
   await page.evaluate(()=>{const s=window.__viewerShell;s.selectComponent(null);s.getRouteEngine().replaceProject({model:{routes:[],components:[],guides:[],connections:[]},selection:{ids:[]}});s.renderer.renderNow();});await memory('after-close');assert.deepEqual(errors,[]);row.status='PASS';await rm(dest,{force:true});await rm(file,{force:true});
  }catch(e){row.error=e.message;row.errors=errors;}finally{await downloaded?.delete().catch(()=>{});await cdp?.detach().catch(()=>{});await page.close();results.push(row);console.log('UXML_TOOLBAR_SCALE '+JSON.stringify(row));}
 }}finally{await rm(folder,{recursive:true,force:true});}
 return results;
}
