import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeOcrConversion} from '../../core/geometry/ocr-reconstruct/index.js';
import {createCadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {DxfEntity} from '../../formats/dxf/model/dxf-entity.js';
import {AddEntityCommand,ConvertOcrToNativeCommand,EditTextCommand} from '../../core/commands/cad/index.js';
import {DxfDocumentWriter} from '../../formats/dxf/writer/dxf-document-writer.js';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
let n=0;
const p=(x,y)=>({x,y,z:0});
const l=(x,y,u,v)=>({id:'L'+(++n),type:'LINE',layerId:'0',geometry:{start:p(x,y),end:p(u,v)}});
const word=()=>[l(0,3,0,0),l(0,0,2,0),l(3,3,4,0),l(4,0,5,3)];
const convert=(rows,extra={})=>analyzeOcrConversion(rows,{textMode:'ocr-labels',...extra});
test('R04B CF01 single diagonal, vertical and horizontal strokes are never converted into text',()=>{
 const rows=[l(0,0,2,3),l(10,0,10,3),l(20,0,23,0)];
 const r=convert(rows,{selectedTextSet:true});assert.equal(r.stats.textLabels,0);assert.equal(r.sourceEntityIds.length,0);
});
test('R04B CF02 exact glyph lookalikes do not authorize whole-drawing labels',()=>{
 const box=x=>[l(x,0,x+2,0),l(x+2,0,x+2,3),l(x+2,3,x,3),l(x,3,x,0)];
 const rows=[...box(0),...box(3)],r=convert(rows);
 assert.equal(r.stats.textLabels,0);assert.ok(r.stats.textReviewCount>0);assert.equal(r.sourceEntityIds.length,0);
});
test('R04B CF03 individual ambiguity is not hidden by average word similarity',()=>{
 const rows=word();const r=convert(rows,{selectedTextSet:true,textMarginMin:.5});
 assert.equal(r.stats.textLabels,0);assert.equal(r.sourceEntityIds.length,0);assert.ok(r.textCandidates.some(w=>w.reasons.includes('ambiguous-glyph')));
});
test('R04B GF01 known selected LV word becomes exact editable MTEXT, native export and undo',()=>{
 const s=createCadDocumentSession();s.createBlankDocument('text.dxf');
 for(const e of word())s.executeCommand(new AddEntityCommand(new DxfEntity(e)));
 const before=s.document.entities.map(e=>({id:e.id,geometry:e.geometry}));
 const r=convert(s.document.entities,{selectedTextSet:true,textTranscription:'LV'});assert.equal(r.stats.textLabels,1);assert.equal(r.createdSpecs[0].attributes.text,'LV');
 s.executeCommand(new ConvertOcrToNativeCommand({sourceEntityIds:r.sourceEntityIds,createdSpecs:r.createdSpecs}));
 const mt=s.document.entities[0];assert.equal(mt.type,'MTEXT');s.executeCommand(new EditTextCommand(mt.id,{text:'LV-01',styleName:'STANDARD'}));
 assert.equal(DxfDocumentParser.parse(DxfDocumentWriter.write(s.document)).entities[0].attributes.text,'LV-01');
 s.undo();s.undo();assert.deepEqual(s.document.entities.map(e=>({id:e.id,geometry:e.geometry})),before);
});
test('R04B GF02 text review retains source, skip keeps geometry-only option, unrelated circle still converts',()=>{
 const rows=word(),ids=rows.map(e=>e.id);for(let i=0;i<32;i++){const a=2*Math.PI*i/32,b=2*Math.PI*(i+1)/32;rows.push(l(30+10*Math.cos(a),10*Math.sin(a),30+10*Math.cos(b),10*Math.sin(b)));}
 const r=analyzeOcrConversion(rows);assert.equal(r.stats.textLabels,0);assert.equal(r.stats.circles,1);assert.ok(ids.every(id=>!r.sourceEntityIds.includes(id)));
 assert.equal(analyzeOcrConversion(rows,{textMode:'skip'}).stats.textReviewCount,0);
});
