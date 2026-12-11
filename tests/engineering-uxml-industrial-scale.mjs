// Actual native serializer/parser/hydrator and shared editing engine.
// Deterministic analytical scale fixture, not an Owner industrial model.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fromCeg} from '../vendor/pipe-component-data/src/index.js';
import {indexedNativeAdapter} from '../formats/uxml/indexed-native-adapter.js';
import {cegToUxmlBlob,uxmlBlobToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {serializeEngineeringUxmlFile} from '../formats/engineering/export-uxml.js';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
const [rawN,out]=process.argv.slice(2),n=Number(rawN);if(![10000,50000,100000].includes(n)||!out)throw Error('Specify 10000/50000/100000 and output directory');
await mkdir(out,{recursive:true});
const result={spans:n,fixture:'deterministic explicit native pipe geometry, 100mm OD, 5mm wall, 1000mm span; not industrial customer source',memory:[],timings:[],status:'FAIL'};
function measure(name,fn){const start=performance.now(),value=fn();result.timings.push({name,ms:performance.now()-start});return value;}
async function measureAsync(name,fn){const start=performance.now(),value=await fn();result.timings.push({name,ms:performance.now()-start});return value;}
function memory(stage){global.gc?.();const {rss,heapUsed,external}=process.memoryUsage();result.memory.push({stage,rss,heapUsed,external});}
import {uxmlScaleSource as source} from './engineering-uxml-scale-source.mjs';
import {measurePairedNativeFileIo} from './engineering-uxml-paired-io.mjs';
let engine;
try{
 // Timed old-vs-new vendor adapter on an exact common 1000-span subset;
 // larger old-path work is deliberately not extrapolated into observed timings.
 const small=source(1000),opts={now:'2026-12-11T00:00:00Z'};
 for(let i=0;i<5;i++){const old=measure('vendor-baseline-'+i,()=>fromCeg(small,opts)),next=measure('indexed-adapter-'+i,()=>indexedNativeAdapter(small,opts));assert.deepEqual(next,old);}
 memory('baseline');let graph=source(n),xml=measure('native-source-export',()=>cegToUxmlBlob(graph));result.xmlBytes=xml.size;graph=null;memory('source-xml');
 let parsed=await measureAsync('native-parse-project',()=>uxmlBlobToCeg(xml,{skipCatalogueEnrichment:true}));xml=null;let project=measure('hydrate-editable',()=>hydrateEditableUxml(parsed,'industrial-scale',{takeOwnership:true}).project);parsed=null;assert.equal(project.model.routes.length,n);assert.equal(project.model.connections.length,n-1);memory('editable-model');
 // Actual engine ownership + selected occurrence property edit, undo and redo.
 engine=createRouteEngine();measure('engine-replace-project',()=>engine.replaceProject(project,{takeFreshUxmlModelOwnership:true}));project=null;const rid='uxml:P'+Math.floor(n/2);
 measure('selected-property-edit',()=>engine.execute(createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:rid,segmentId:'source',key:'isonote',value:'SCALE-EDIT'})));assert.equal(engine.getState().model.routes[Math.floor(n/2)].segments[0].properties.isonote,'SCALE-EDIT');
 const snapshot=engine.getState().model;const exported=measure('edited-native-export',()=>serializeEngineeringUxmlFile({model:snapshot}).blob);result.editedXmlBytes=exported.size;memory('edited-xml');
 // Real parser, not a regex count: prove occurrence identity, connectivity and
 // physical end coordinates survive the industrial exchange.
 let final=(await measureAsync('edited-native-reopen',()=>uxmlBlobToCeg(exported,{skipCatalogueEnrichment:true,deferGeometry:true}))).ceg;
 const id='P'+Math.floor(n/2);assert.equal(Object.keys(final.components).length,n);assert.equal(Object.keys(final.anchors).length,2*n);assert.equal(final.topologyLinks.length,n-1);assert.equal(final.components[id].attributes.ISONOTE,'SCALE-EDIT');assert.equal(final.anchors['P'+(n-1)+':EP2'].point.x,n*1000);assert.equal(final.components[id].derived.engineeringGeometry.wallThicknessMm,5);result.status='PASS';final=null;
 // Measure identical full graph/adapter publication with two bounded file assemblies.
 // Do not confuse these paired timings with the prior vendor-only adapter pairs.
 result.pairedIO=await measurePairedNativeFileIo(snapshot,n);
}catch(e){result.error=String(e);process.exitCode=1;}finally{engine?.dispose();await writeFile(join(out,'scale-'+n+'.json'),JSON.stringify(result,null,2));console.log('UXML_INDUSTRIAL_SCALE '+JSON.stringify(result));}
