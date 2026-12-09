// node tests/ocr-p132-benchmark.mjs "D:/CodeF/P132-valve-isometric-sheet-space(1).dxf"
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {createCadDocumentSession} from '../js/ui/cad/cad-document-session.js';
import {DxfDocumentParser} from '../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter} from '../formats/dxf/writer/dxf-document-writer.js';
import {analyzeOcrConversion,autoSuggestOcrOptions} from '../core/geometry/ocr-reconstruct/index.js';
import {ConvertOcrToNativeCommand} from '../core/commands/cad/index.js';
const path=process.argv[2]||process.env.OCR_BENCHMARK_DXF;
if(!path)throw Error('Provide the original DXF path or OCR_BENCHMARK_DXF');
const raw=fs.readFileSync(path,'utf8'),session=createCadDocumentSession();
const t=performance.now();session.loadDxf(raw,'P132.dxf');const doc=session.document,parseMs=performance.now()-t;
const describe=e=>({id:e.id,type:e.type,layerId:e.layerId,geometry:JSON.stringify(e.geometry)});
const before=doc.entities.map(describe);
const eligible=doc.entities.filter(e=>!e.state?.deleted&&!doc.getLayer(e.layerId)?.locked&&!doc.getLayer(e.layerId)?.frozen);
const options=autoSuggestOcrOptions(eligible),comparisons=[];
const mode=process.argv[3]||'fixed';
assert.ok(['fixed','partition','local'].includes(mode),'Expected fixed, partition or local tolerance strategy');
let plan,analysisMs;
for(const strategy of ['fixed','partition','local']){
 const a=performance.now(),candidate=analyzeOcrConversion(eligible,{...options,toleranceMode:strategy}),elapsed=performance.now()-a;
 comparisons.push({strategy,analysisMs:elapsed,stats:candidate.stats,warnings:candidate.warnings});
 if(strategy===mode){plan=candidate;analysisMs=elapsed;}
}
assert.equal(plan.stats.inputLineCount,16002);
assert.equal(new Set(plan.sourceEntityIds).size,plan.sourceEntityIds.length);
assert.equal(plan.stats.inputEntityCount-plan.sourceEntityIds.length+plan.createdSpecs.length,plan.stats.outputEntityCount);
const cmd=new ConvertOcrToNativeCommand({sourceEntityIds:plan.sourceEntityIds,createdSpecs:plan.createdSpecs,replaceMode:'replace'});
const start=performance.now();session.executeCommand(cmd);const applyMs=performance.now()-start;
const exportStart=performance.now(),out=DxfDocumentWriter.write(doc),exportMs=performance.now()-exportStart;
const reopened=DxfDocumentParser.parse(out,{fileName:'P132-converted.dxf'});
const retainedSpline=before.filter(e=>e.type==='SPLINE').length;assert.equal(reopened.entities.filter(e=>e.type==='SPLINE').length,retainedSpline);
session.undo();assert.equal(doc.entities.length,before.length);assert.deepEqual(doc.entities.map(describe),before);
console.log(JSON.stringify({mode,comparisons,parseMs,analysisMs,applyMs,exportMs,stats:plan.stats,warnings:plan.warnings,retainedSpline,undoExact:true,exportBytes:Buffer.byteLength(out),reopenedCount:reopened.entities.length},null,2));
