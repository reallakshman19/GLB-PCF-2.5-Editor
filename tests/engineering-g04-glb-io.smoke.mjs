import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {EngineeringProjectClient} from '../runtime/engineering/project-client.js';
import {createRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {embedEngineeringProject,readEngineeringProject} from '../formats/gltf/engineering-glb-project.js';
import {binaryGlbReference,glbReferenceBytes} from '../core/engineering/glb-reference.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
// Minimal valid GLB with an actual BIN chunk and independent metadata.
function makeGlb(json={asset:{version:'2.0'},buffers:[{byteLength:4}]},bin=[1,2,3,4],reference=null){
 const raw=new TextEncoder().encode(JSON.stringify(json)),n=Math.ceil(raw.length/4)*4,extra=reference?8+reference.length:0,bytes=new Uint8Array(20+n+8+bin.length+extra),v=new DataView(bytes.buffer);v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,bytes.length,true);v.setUint32(12,n,true);v.setUint32(16,0x4e4f534a,true);bytes.fill(32,20,20+n);bytes.set(raw,20);v.setUint32(20+n,bin.length,true);v.setUint32(24+n,0x004e4942,true);bytes.set(bin,28+n);
 if(reference){const p=28+n+bin.length;v.setUint32(p,reference.length,true);v.setUint32(p+4,0x46455245,true);bytes.set(reference,p+8);}
 return bytes.buffer;
}
function chunks(buffer){const v=new DataView(buffer),n=v.getUint32(12,true),json=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,n))),rest=[];for(let p=20+n;p<buffer.byteLength;){const len=v.getUint32(p,true);rest.push({type:v.getUint32(p+4,true),bytes:Array.from(new Uint8Array(buffer,p+8,len))});p+=8+len;}return {json,rest};}
const client=()=>new EngineeringProjectClient({ioWorkerFactory:()=>liveWorker('../runtime/engineering/project-io-worker.js'),settings:createRuntimeSettings()});
const solid=()=>{const positionsMm=[],indices=[];for(let i=0;i<500;i++){const x=i*200,k=i*4;positionsMm.push(x,0,0,x+100,0,0,x,100,0,x,0,100);indices.push(...[0,2,1,0,1,3,1,2,3,0,3,2].map(j=>j+k));}return {id:'mesh',type:'DERIVED-SOLID',geometry:{origin:{x:0,y:0,z:0},solidMesh:{version:1,operation:'union',operands:['a','b'],basis:'authored',positionsMm,indices}},attributes:{}};};
test('G04 CF01 actual worker GLB compact mesh history roundtrip preserves BIN and editable undo/redo',async()=>{
 const e=createRouteEngine(),io=client();try{
  await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[solid()]}});
  await e.executeAsync({type:'TRANSFORM_DERIVED_SOLID',payload:{id:'mesh',operation:'translate',delta:{x:10,y:20,z:30}}});
  const base=makeGlb(),state=e.getState(),legacy=embedEngineeringProject(base,state),encoded=await io.embedGlb(base,state);
  assert.equal(encoded.warning,undefined);const compact=encoded.buffer,raw=chunks(compact);assert.equal(raw.json.asset.extras.engineeringProject.version,2);assert.equal(raw.json.asset.extras.engineeringProject.meshAssets.length,1);assert.ok(compact.byteLength<legacy.byteLength*.6);assert.deepEqual(raw.rest,chunks(base).rest);assert.ok(base.byteLength>0);
  const result=await io.readGlb(compact);assert.deepEqual(result.warnings,[]);assert.deepEqual(result.project,readEngineeringProject(legacy).project);e.replaceProject(result.project);assert.equal(await e.undoAsync(),true);assert.equal(e.getInlineComponents()[0].geometry.origin.x,0);assert.equal(await e.redoAsync(),true);assert.equal(e.getInlineComponents()[0].geometry.origin.x,10);
  console.log('G04_GLB_COMPACT '+JSON.stringify({legacyBytes:legacy.byteLength,compactBytes:compact.byteLength,assets:1,vertices:2000}));
 }finally{io.dispose();e.dispose();}
});
test('G04 CF02 worker binary reference and distinct historical GLB source survive compact metadata',async()=>{
 const io=client();try{
 const first=binaryGlbReference('first.glb',makeGlb(undefined,[5,6,7,8])),second=binaryGlbReference('second.glb',makeGlb(undefined,[9,10,11,12]));
 const state={model:{routes:[],components:[solid()],guides:[],reference:second},selection:{ids:[]},history:{undoStack:[{id:'reference-change',meta:{deltaFormat:1},patch:{model:{},values:{reference:{before:first,after:second}},selection:{before:{ids:[]},after:{ids:[]}}}}],redoStack:[]}};
 const encoded=await io.embedGlb(makeGlb(),state);assert.equal(encoded.warning,undefined);const result=await io.readGlb(encoded.buffer);assert.deepEqual(result.warnings,[]);
 assert.deepEqual(glbReferenceBytes(result.project.model.reference),glbReferenceBytes(second));assert.deepEqual(glbReferenceBytes(result.project.history.undoStack[0].patch.values.reference.before),glbReferenceBytes(first));assert.deepEqual(glbReferenceBytes(result.project.history.undoStack[0].patch.values.reference.after),glbReferenceBytes(second));
 const raw=chunks(encoded.buffer);assert.equal(raw.rest.filter(x=>x.type===0x46455245).length,1);assert.equal(raw.json.asset.extras.engineeringProject.model.reference.chunk,'EREF');
 }finally{io.dispose();}
});
test('G04 CF03 missing compact mesh or reference preserves other authored components and warnings',()=>{
 const reference=binaryGlbReference('ref.glb',makeGlb()),state={model:{routes:[],components:[solid(),{id:'support',type:'SUPPORT',geometry:{origin:{x:0,y:0,z:0}}}],guides:[],reference},selection:{ids:[]}};
 const {json,rest}=chunks(embedEngineeringProject(makeGlb(),state,{compact:true}));json.asset.extras.engineeringProject.meshAssets=[];
 const recovered=readEngineeringProject(makeGlb(json,rest[0].bytes));assert.ok(recovered.warnings.some(w=>/mesh/i.test(w)));assert.ok(recovered.warnings.some(w=>/Reference unavailable/.test(w)));assert.equal(recovered.project.model.components.length,2);assert.equal(recovered.project.model.reference,undefined);
});
test('G04 GF01 plain external GLB and legacy metadata remain interoperable; configuration selects legacy',async()=>{
 const io=client();try{assert.equal(await io.readGlb(makeGlb()),null);io.settings.update({compactPortableProjects:0});
 const state={model:{routes:[],components:[solid()],guides:[]},selection:{ids:[]}},result=await io.embedGlb(makeGlb(),state);assert.equal(result.warning,undefined);assert.equal(chunks(result.buffer).json.asset.extras.engineeringProject.version,1);assert.deepEqual((await io.readGlb(result.buffer)).project,readEngineeringProject(embedEngineeringProject(makeGlb(),state)).project);
 }finally{io.dispose();}
});
test('G04 GF02 re-embedding replaces EREF without multiplying reference chunks or BIN bytes',()=>{
 const first=binaryGlbReference('first',makeGlb(undefined,[5,6,7,8])),second=binaryGlbReference('second',makeGlb(undefined,[9,10,11,12])),state=ref=>({model:{routes:[],components:[solid()],guides:[],reference:ref},selection:{ids:[]}}),base=makeGlb();
 const output=embedEngineeringProject(embedEngineeringProject(base,state(first),{compact:true}),state(second),{compact:true});
 const parts=chunks(output).rest;assert.equal(parts.filter(x=>x.type===0x46455245).length,1);assert.deepEqual(parts[0],chunks(base).rest[0]);assert.deepEqual(glbReferenceBytes(readEngineeringProject(output).project.model.reference),glbReferenceBytes(second));
});
