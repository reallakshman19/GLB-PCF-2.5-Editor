import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';
import {prepareNativeUxmlAdapter} from '../formats/uxml/ceg-uxml-writer.js';
import {nativeXmlChunks} from '../formats/uxml/native-xml-stream.js';
import {serializeEngineeringUxmlFile} from '../formats/engineering/export-uxml.js';
import {uxmlBlobToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
async function hash(blob){const h=createHash('sha256');for await(const bytes of blob.stream())h.update(bytes);return h.digest('hex');}
export async function measurePairedNativeFileIo(model,count){
 const pairs=[],snapshot={model};
 // The comparator is the preceding all-string-chunk Blob assembly, not
 // the old failing single-string writer. Both use the SAME current graph
 // and codec, so the comparison isolates the file assembly change.
 const previous=()=>new Blob([...nativeXmlChunks(prepareNativeUxmlAdapter(buildEngineeringExportGraph({...snapshot,mirrorEngineeringAttributes:false})))],{type:'application/xml'});
 for(let i=0;i<5;i++){
  const pair={index:i};for(const mode of i%2?['parts','strings']:['strings','parts']){
   global.gc?.();let t=performance.now(),blob=mode==='parts'?serializeEngineeringUxmlFile(snapshot).blob:previous(),writeMs=performance.now()-t;
   const sha256=await hash(blob),bytes=blob.size;t=performance.now();
   const {ceg}=await uxmlBlobToCeg(blob,{skipCatalogueEnrichment:true,deferGeometry:true}),readMs=performance.now()-t;
   assert.equal(Object.keys(ceg.components).length,count);assert.equal(Object.keys(ceg.anchors).length,count*2);assert.equal(ceg.topologyLinks.length,count-1);
   assert.equal(ceg.anchors['P'+(count-1)+':EP2'].point.x,count*1000);assert.equal(ceg.components['P'+Math.floor(count/2)].attributes.ISONOTE,'SCALE-EDIT');
   pair[mode]={writeMs,readMs,bytes,sha256};blob=null;
  }
  assert.equal(pair.parts.bytes,pair.strings.bytes);assert.equal(pair.parts.sha256,pair.strings.sha256);pairs.push(pair);
  console.log('UXML_PAIRED_IO '+JSON.stringify({count,...pair}));
 }
 return pairs;
}
