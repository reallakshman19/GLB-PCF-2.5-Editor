import test from 'node:test';
import assert from 'node:assert/strict';
import {Blob} from 'node:buffer';
import {createAdapterGraph,toUxmlXml,fromUxmlXml} from '../vendor/pipe-component-data/src/index.js';
import {nativeXmlChunks,nativeXmlBlob,readNativeXmlStream} from '../formats/uxml/native-xml-stream.js';
import {compactNativeEnvelope} from '../formats/uxml/compact-native-envelope.js';
const opts={now:'2026-12-11T00:00:00Z'};
const sample=createAdapterGraph({...opts,components:[{id:'P1',type:'PIPE',rawAttributes:{note:'é 管 😀 & < > " \'',zero:0,unknown:null}}],anchors:[{id:'A',componentId:'P1',point:{x:1000,y:0,z:0}}],ports:[{id:'P1:p',anchorId:'A',componentId:'P1'}]});
test('CF1 native row chunks are byte-identical to existing vendor XML and decode exactly',async()=>{
 const text=toUxmlXml(sample),chunks=[...nativeXmlChunks(sample,19)];assert.equal(chunks.join(''),text);assert.deepEqual(await readNativeXmlStream(nativeXmlBlob(sample),opts),fromUxmlXml(text,opts));
});
test('CF2 byte-boundary decoder retains Unicode and literal entity text',async()=>{
 const graph={...sample,components:[{...sample.components[0],rawAttributes:{text:'😀 &quot; &amp; 管'}}]},bytes=new TextEncoder().encode([...nativeXmlChunks(graph,11)].join(''));
 const blob={stream:()=>new ReadableStream({start(c){for(const b of bytes)c.enqueue(Uint8Array.of(b));c.close();}})};
 const parsed=await readNativeXmlStream(blob,opts);assert.equal(parsed.components[0].rawAttributes.text,'😀 &quot; &amp; 管');
});
test('CF3 missing root/partial item is rejected rather than silently accepted',async()=>{
 const text=toUxmlXml(sample);await assert.rejects(readNativeXmlStream(new Blob([text.slice(0,-8)]),opts),/Incomplete/);
});
test('GF1 original namespace and explicit zero/null remain distinct',async()=>{
 const parsed=await readNativeXmlStream(nativeXmlBlob(sample),{...opts,idNamespace:'copy'});assert.equal(parsed.anchors[0].componentId,'copy:P1');assert.equal(parsed.components[0].rawAttributes.zero,0);assert.equal(parsed.components[0].rawAttributes.unknown,null);
});
test('GF2 remove only byte-equivalent envelope fields, preserve divergent source facts',()=>{
 const c={derived:{mass:0},normalized:{type:'PIPE'},rawAttributes:{pipeAdapter:{derived:{mass:0},normalized:{type:'OLD'},extension:{opaque:1}}}};
 const result=compactNativeEnvelope(c);assert.deepEqual(result.rawAttributes.pipeAdapter,{normalized:{type:'OLD'},extension:{opaque:1}});assert.deepEqual(c.rawAttributes.pipeAdapter.derived,{mass:0});
});

import {uxmlSourceChanges,restoreUxmlSource} from '../core/engineering/uxml-recovery-records.js';
import {engineeringAuthorityModel} from '../runtime/engineering/source-only-model-fields.js';
import {projectChangeSet,assembleProject} from '../core/engineering/project-format.js';
import {recoveryTransferPackets,RecoveryTransfer} from '../runtime/engineering/recovery-transfer.js';
test('source provenance is not cloned into live worker model or per-edit recovery header',()=>{
 const source={version:1,graph:{components:{P:{raw:{unknown:'source'}}},anchors:{},topologyLinks:[]},projectionIds:[['route:P','P']],managedLinks:[]};
 const model={routes:[],components:[],guides:[],uxmlSource:source};
 assert.equal(engineeringAuthorityModel(model).uxmlSource,undefined);assert.equal(engineeringAuthorityModel(model).routes,model.routes);
 const init=projectChangeSet(undefined,model),delta=projectChangeSet(model,{...model,routes:[]});
 assert.ok(init.changes.some(c=>c.kind==='uxml-source'));assert.equal(delta.changes.filter(c=>c.kind==='uxml-source').length,0);assert.equal(delta.extra.uxmlSource,undefined);
 assert.deepEqual(assembleProject({extra:init.extra,order:init.order,name:'p'},init.changes).project.model.uxmlSource,source);
});
test('large source graph recovery uses bounded records, exact restoration and negative control',()=>{
 const components=Object.fromEntries(Array.from({length:513},(_,i)=>['P'+i,{id:'P'+i,raw:{custom:i}}])),source={version:1,graph:{components,anchors:{},topologyLinks:[],unknown:{n:0}},projectionIds:[],managedLinks:[]};
 const changes=uxmlSourceChanges(undefined,source),packets=[...recoveryTransferPackets(changes,256)],receiver=new RecoveryTransfer({changeCount:changes.length});
 assert.ok(changes.every(c=>(c.value?.rows?.length||0)<=256));
 for(const p of packets)receiver.accept(structuredClone(p));
 assert.deepEqual(restoreUxmlSource(receiver.finish().changes),source);
 assert.throws(()=>restoreUxmlSource(changes.filter(c=>c.id!=='components:1')),/Incomplete/);
 assert.ok(uxmlSourceChanges(source,undefined).every(c=>c.value===null));
});

test('public package schema order and all native section rows remain exact',async()=>{
 const graph=createAdapterGraph(opts),payload={id:'literal',extension:'&quot; &amp; < > " \' 😀',zero:0,unknown:null};
 const full={...graph,...Object.fromEntries(Object.entries(graph).filter(([,v])=>Array.isArray(v)).map(([k])=>[k,[{...payload,section:k}]]))};
 const text=toUxmlXml(full),blob=nativeXmlBlob(full);
 assert.equal(await blob.text(),text);assert.deepEqual(await readNativeXmlStream(blob,opts),full);
 const alternate=text.replaceAll('<Item data=','<Item extra="x" data=');
 assert.deepEqual(await readNativeXmlStream(new Blob([alternate]),opts),full);
});
