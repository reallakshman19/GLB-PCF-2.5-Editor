import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfDocumentParser as P} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {BINARY_DXF_SIGNATURE,joinByteChunks} from '../../formats/dxf/dxf-binary-tags.js';
import {encodeNativeTagBlock} from '../../formats/dxf/writer/dxf-native-encoding.js';
import {evaluateSpline,nativeSplineSubcurve} from '../../geometry/cad/native-curves.js';
import {sourcePaths,pathDistance} from '../../formats/dxf/spatial/native-selection-geometry.js';
import {decodeHatchPayload} from '../../formats/dxf/hatch-boundary-tags.js';
import {measureHatch} from '../../geometry/cad/native-hatch.js';
import {sectionReportRows} from '../../js/ui/cad/cad-property-exporter.js';
const p=(x,y,z=0)=>({x,y,z});
const near=(a,b,t=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=t,a+' != '+b);
const g={degree:2,knots:[0,0,0,1,1,1],controlPoints:[p(1,0),p(1,1),p(0,1)],weights:[1,Math.SQRT1_2,1],fitPoints:[]};
const spline={type:'SPLINE',geometry:g,attributes:{flags:12}};
test('native curves and native face/mesh selection coexist',()=>{
 near(pathDistance(p(2,2),sourcePaths(spline)[0]),Math.sqrt(8)-1,1e-5);
 const ellipse={type:'ELLIPSE',geometry:{center:p(0,0),majorAxis:p(4,0),ratio:.5,startParam:0,endParam:2*Math.PI}};
 near(pathDistance(p(0,3),sourcePaths(ellipse)[0]),1);
 const v=[p(0,0),p(4,0,3),p(4,2,3),p(0,2)];
 assert.equal(sourcePaths({type:'3DFACE',geometry:{points:v}})[0].points.length,4);
 assert.equal(sourcePaths({type:'MESH',geometry:{vertices:v,faces:[[0,1,2,3]]}})[0].points.length,4);
});
test('decoded native HATCH annulus measurement and selection coexist',()=>{
 const tags=[[2,'SOLID'],[70,1],[71,0],[30,0],[91,2],[92,1],[93,1],[72,2],[10,0],[20,0],[40,5],[50,0],[51,360],[73,1],[97,0],[92,1],[93,1],[72,2],[10,0],[20,0],[40,3],[50,0],[51,360],[73,0],[97,0],[75,0],[76,1],[98,0]].map(([code,value])=>({code,value:String(value)}));
 const e={type:'HATCH',...decodeHatchPayload(tags)};
 near(measureHatch(e.geometry,e.attributes).area,16*Math.PI);
 assert.equal(sourcePaths(e).length,2);
});
test('binary structural rewrite of a rational SPLINE subcurve preserves native precision and weight count',()=>{
 const pairs=[[0,'SECTION'],[2,'HEADER'],[9,'$ACADVER'],[1,'AC1027'],[9,'$HANDSEED'],[5,'FF'],[0,'ENDSEC'],[0,'SECTION'],[2,'ENTITIES'],[0,'SPLINE'],[5,'A1'],[8,'0'],[70,12],[71,2],[72,6],[73,3],[74,0],...g.knots.map(k=>[40,k]),...g.weights.map(w=>[41,w]),...g.controlPoints.flatMap(q=>[[10,q.x],[20,q.y],[30,q.z]]),[12,0],[22,1],[32,0],[13,-1],[23,0],[33,0],[1001,'APP'],[1000,'opaque'],[0,'ENDSEC'],[0,'EOF']];
 const text=pairs.flat().join('\n')+'\n';
 const bytes=joinByteChunks([new TextEncoder().encode(BINARY_DXF_SIGNATURE),encodeNativeTagBlock(text,{binary:true,binaryCodeWidth:2,encoding:'utf-8'})]);
 const d=P.parse(bytes);assert.deepEqual(W.writeBytes(d),bytes);
 const e=d.entities[0];e.geometry=nativeSplineSubcurve(e.geometry,.25,.75);e.markModified();
 const q=P.parse(W.writeBytes(d)),s=q.entities[0];
 assert.equal(q.source.format,'binary');assert.equal(s.geometry.weights.length,s.geometry.controlPoints.length);
 assert.equal(s.source.rawTags.filter(t=>t.code===41).length,s.geometry.controlPoints.length);
 assert.ok(s.source.rawTags.some(t=>t.code===1000&&t.value==='opaque'));
 assert.ok(!s.source.rawTags.some(t=>t.code===12||t.code===13));
 for(let i=0;i<=20;i++){const u=.25+i/40,a=evaluateSpline(g,u),b=evaluateSpline(s.geometry,u);near(a.x,b.x);near(a.y,b.y);}
});
test('section report retains occurrence lineage alongside face/mesh export code',()=>{
 const rows=sectionReportRows({method:'native-parametric-green-integrals',unit:'mm',mmPerUnit:1,unitBasis:'drawing',densityKgM3:null,contourCount:1,holeCount:0,sourceEntityIds:['root'],occurrenceLineage:[{rootEntityId:'root',leafEntityId:'leaf'}],excludedAnnotationOccurrences:[],properties:null,issues:[]});
 assert.ok(rows.some(r=>r[0]==='Occurrence lineage'&&r[1].includes('leaf')));
});
