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
