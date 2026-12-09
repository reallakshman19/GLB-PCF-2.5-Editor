import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {encodeOcrRows,decodeOcrRows,packOcrRequest,unpackOcrRequest,packOcrResult,unpackOcrResult} from '../../runtime/cad/ocr-wire.js';
import {captureOcrRecords,runOcrRequest} from '../../runtime/cad/ocr-analysis-protocol.js';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';
import {buildAdjacency,extractGeometricPaths} from '../../core/geometry/ocr-reconstruct/graph-contours.js';
import {junctionAnchors,requiredJunctions} from '../../core/geometry/ocr-reconstruct/junction-topology.js';
import {snapAndFilterLines} from '../../core/geometry/ocr-reconstruct/dedup-and-snap.js';
import {verifyFiniteReplacement} from '../../core/geometry/ocr-reconstruct/finite-deviation.js';
const point=(x,y,z=0)=>({x,y,z}),line=(id,a,b,style)=>({id,type:'LINE',layerId:'0',geometry:{start:point(...a),end:point(...b)},style});
const opts={textMode:'skip',endpointGapTol:.05};
const cloud=n=>Array.from({length:n},(_,i)=>{const a=2*Math.PI*((i*.6180339887498949)%1),j=2*Math.PI*((i*.7548776662466927)%1),r=.021*Math.sqrt((i+.5)/n);return line('c'+i,[r*Math.cos(j),r*Math.sin(j)],[1000*Math.cos(a),1000*Math.sin(a)]);});
const factory=()=>new Worker(new URL('../fixtures/ocr-analysis-node-worker.mjs',import.meta.url),{type:'module'});
const receive=({value,transfer})=>structuredClone(value,{transfer});
test('R05F CF01 transferred wire preserves metadata, Float64, undefined, keys, style and source data',()=>{
 const rows=Array.from({length:1300},(_,i)=>({id:'L'+i,type:i%2?'POINT':'LINE',geometry:{start:{x:-0,y:NaN,z:undefined},end:{x:1e-300,y:Infinity,z:-Infinity}},style:{color:7,lineWeight:null,names:['雪','°','A']},ocrContextAnchors:[point(i,-0)],optional:undefined}));
 const request={records:rows,options:opts};const packet=packOcrRequest(request);assert.ok(packet.transfer.length);const sent=receive(packet);assert.ok(packet.transfer.every(b=>b.byteLength===0));assert.deepEqual(unpackOcrRequest(sent),request);assert.equal(Object.is(rows[0].geometry.start.x,-0),true);assert.equal(Object.hasOwn(rows[0],'optional'),true);
});
test('R05F CF02 actual compact worker retains entire direct plan including proof and lineage',async()=>{
 const rows=cloud(1800),request={records:captureOcrRecords(rows),options:opts};const expected=runOcrRequest(request);assert.ok(expected.plan.createdSpecs.length>=1024);const packet=packOcrResult(expected);assert.ok(packet.transfer.length);assert.deepEqual(unpackOcrResult(receive(packet)),expected);
 const client=new OcrAnalysisClient(factory);try{assert.deepEqual(await client.run(request),expected);assert.deepEqual(runOcrRequest(request),expected);}finally{client.dispose();}
});
test('R05F CF03 multi-junction source maps stay independent and preserve source-specific endpoints',()=>{
 const rows=[line('center',[0,0],[10,0]),line('left1',[-5,0],[0,0]),line('left2',[0,0],[0,5]),line('right1',[10,0],[15,0]),line('right2',[10,0],[10,5])];
 const {segments}=snapAndFilterLines(rows,opts),{adj}=buildAdjacency(segments,false),a=junctionAnchors(segments,adj);assert.equal(a.count,2);assert.equal(requiredJunctions({sourceIds:['center']},a.bySource).size,2);assert.equal(requiredJunctions({sourceIds:['left1']},a.bySource).size,1);assert.equal(requiredJunctions({sourceIds:['right2']},a.bySource).size,1);assert.deepEqual([...a.bySource.get('left1').keys()],['[0,0,0]']);assert.deepEqual([...a.bySource.get('right2').keys()],['[10,0,0]']);
});
test('R05F CF04 single-segment continuous proof rejects extension and preserves exact finite bounds',()=>{
 const source=line('L',[0,0],[10,0]),byId=new Map([['L',source]]),spec=(a,b)=>({type:'LINE',geometry:{start:point(...a),end:point(...b)},sourceIds:['L']});
 const p=verifyFiniteReplacement(spec([0,.025],[10,.025]),byId,.05);assert.equal(p.ok,true);assert.equal(p.upperBound,.025);assert.equal(p.forward.sampled,.025);assert.equal(p.reverse.sampled,.025);assert.equal(verifyFiniteReplacement(spec([0,0],[100,0]),byId,.05).ok,false);
});
test('R05F CF05 compact request cancellation and reusable worker keep independent request data',async()=>{
 const client=new OcrAnalysisClient(factory),request={records:captureOcrRecords(cloud(16000)),options:opts};try{const pending=client.run(request),cancel=assert.rejects(pending,{name:'AbortError'});const second={records:captureOcrRecords(cloud(1200)),options:opts};const next=client.run(second);await cancel;assert.deepEqual(await next,runOcrRequest(second));assert.equal(request.records.length,16000);assert.ok(Number.isFinite(request.records[0].geometry.start.x));}finally{client.dispose();}
});
test('R05F GF01 stream paths preserve eager extraction order and geometry',()=>{
 const rows=[line('a',[0,0],[5,0]),line('b',[5,0],[10,0]),line('c',[20,0],[20,4]),line('d',[30,0],[32,0]),line('e',[32,0],[32,2]),line('f',[32,2],[30,2]),line('g',[30,2],[30,0])];const {segments}=snapAndFilterLines(rows,opts),{adj,nodePos}=buildAdjacency(segments,false);assert.equal(nodePos,null);const flags=new Uint8Array(segments.length),eager=extractGeometricPaths(segments,adj,flags,opts),lazy=extractGeometricPaths(segments,adj,flags,opts,new Set(),true);assert.deepEqual({...lazy,collinearRuns:[...lazy.collinearRuns]},eager);
});
test('R05F GF02 uncommon nonplain data and small rows keep normal structured clone',()=>{
 const small=[{id:'x'}];assert.equal(encodeOcrRows(small),null);const rows=Array.from({length:1024},()=>({a:1}));rows[0].a=new Map([['x',1]]);const request={records:rows,options:opts},packet=packOcrRequest(request);assert.equal(packet.transfer.length,0);assert.deepEqual(unpackOcrRequest(receive(packet)),request);assert.deepEqual(decodeOcrRows(small),small);
});
