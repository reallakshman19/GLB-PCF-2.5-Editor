import test from 'node:test';
import assert from 'node:assert/strict';
import {buildEngineeringExportGraph,serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {parsePcfText} from '../js/vendor/parsePcfText.js';
import {normalizePcfModel} from '../js/vendor/normalizePcfModel.js';
import {DxfDocumentParser} from '../formats/dxf/parser/dxf-document-parser.js';
import {EngineeringInventory} from '../core/engineering/inventory.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
const p=(x,y=0,z=0)=>({x,y,z});
function fixture(i,linked){
 const length=1000+i*100,make=(id,a,b)=>({id,spec:{size:'100',odMm:114.3,wallThicknessMm:6.02,materialDensityKgM3:7850},nodes:[{id:'a',...a},{id:'b',...b}],segments:[{id:'s',kind:'PIPE',from:'a',to:'b'}],engineering:[]});
 const routes=[make('A',p(0),p(length)),make('B',p(length),p(length*2))],connections=linked?[{id:'L',a:{routeId:'A',nodeId:'b'},b:{routeId:'B',nodeId:'a'}}]:[];
 return {model:{routes,connections,components:[],guides:[]},length};
}
for(let i=0;i<6;i++){
 const {model,length}=fixture(i,i%2===0),linked=i%2===0;
 test('connected '+i+' graph and PCF native explicit link',()=>{const graph=buildEngineeringExportGraph({model});assert.equal(graph.topologyLinks.length,linked?1:0);const result=serializeEngineeringExport('pcf',{model}),rows=normalizePcfModel(parsePcfText(result.text)).components;assert.equal(rows.length,2);assert.equal(rows.filter(c=>c.attributes['ENGINEERING-PORT-LINKS']).length,linked?1:0);assert.equal(rows[0].ep2.x,length);assert.equal(rows[1].ep1.x,length);});
 test('connected '+i+' DXF native centreline',()=>{const d=DxfDocumentParser.parse(serializeEngineeringExport('dxf',{model,policy:{exportDxfPipeMeshes:0}}).text);const lines=d.entities.filter(e=>e.type==='LINE');assert.equal(lines.length,2);assert.equal(lines[0].geometry.end.x,length);assert.equal(lines[1].geometry.start.x,length);});
 test('connected '+i+' portable authored topology recovery',()=>{const r=parseProject(serializeProject(createProject({model,selection:{ids:[]}}))).project.model;assert.deepEqual(r.connections,model.connections);assert.deepEqual(r.routes,model.routes);});
 test('connected '+i+' independent MTO mass and length',()=>{const inv=new EngineeringInventory();for(const r of model.routes)inv.updateRoute(r);const result=inv.result(),mass=Math.PI/4*(.1143**2-(.1143-2*.00602)**2)*2*length/1000*7850;assert.equal(result.pipeLengthMm,2*length);assert.equal(result.componentCount,2);assert.ok(Math.abs(result.quantities.dryMassKg.value-mass)<1e-8);});
}
test('physical MTO separates rating, facing and catalogue record',()=>{const inv=new EngineeringInventory(),c={id:'a',type:'FLANGE',geometry:{},attributes:{SIZE:'100',RATING:'150',FACING:'RF','CATALOGUE-RECORD-ID':'source-a'}};inv.updateInline([c,{...c,id:'b',attributes:{...c.attributes,RATING:'300','CATALOGUE-RECORD-ID':'source-b'}}]);assert.equal(inv.result().physicalRows.length,2);});

import {createAuthoredNozzle,createAuthoredEquipmentShell} from '../core/engineering/authored-nozzle.js';
import {readEngineeringDxfProject} from '../formats/dxf/engineering-project-record.js';
const shell=createAuthoredEquipmentShell({id:'V100',equipment:'V100',start:p(0,0,0),end:p(0,0,3000),odMm:2000,wallThicknessMm:12});
const nozzle=createAuthoredNozzle({id:'N1',equipment:'V100',tag:'N1',root:p(1000,0,1500),face:p(1200,0,1500),odMm:114.3,wallThicknessMm:6.02,size:'100'});
test('IR29 authored equipment native DXF centerline and physical meshes preserve identity',()=>{
 const model={routes:[],connections:[],guides:[],components:[shell,nozzle]};
 const line=serializeEngineeringExport('dxf',{model,policy:{exportDxfPipeMeshes:0}}),doc=DxfDocumentParser.parse(line.text);
 assert.equal(doc.entities.filter(e=>e.type==='LINE').length,2);assert.deepEqual(readEngineeringDxfProject(line.text).project.model,model);
 const solid=serializeEngineeringExport('dxf',{model,policy:{exportDxfPipeMeshes:1}});
 assert.equal(solid.metrics.meshes,2);assert.equal(DxfDocumentParser.parse(solid.text).entities.filter(e=>e.type==='MESH').length,2);assert.deepEqual(readEngineeringDxfProject(solid.text).project.model,model);
});
test('IR29 unresolved wall never fabricates equipment solid',()=>{
 const c=createAuthoredEquipmentShell({id:'E',equipment:'E',start:p(0),end:p(1000),odMm:500});
 const model={routes:[],connections:[],guides:[],components:[c]},d=serializeEngineeringExport('dxf',{model,policy:{exportDxfPipeMeshes:1}});
 assert.equal(d.metrics.meshes,0);assert.equal(d.metrics.unresolved,1);assert.equal(DxfDocumentParser.parse(d.text).entities.filter(e=>e.type==='LINE').length,1);
 assert.throws(()=>createAuthoredEquipmentShell({id:'E',equipment:'E',start:p(0),end:p(0),odMm:500}),/distinct/);
});
test('IR29 PCF equipment extensions retain explicit native component identifiers',()=>{
 const model={routes:[],connections:[],guides:[],components:[shell,nozzle]},r=serializeEngineeringExport('pcf',{model});
 assert.match(r.text,/ENGINEERING-COMPONENT-TYPE EQUIPMENT-SHELL/);assert.match(r.text,/ENGINEERING-COMPONENT-TYPE NOZZLE/);
 assert.match(r.text,/ENGINEERING-ID N1/);assert.ok(r.warnings.some(w=>w.includes('external readers')));
});
