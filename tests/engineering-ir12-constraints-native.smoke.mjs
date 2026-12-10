import test from 'node:test';
import assert from 'node:assert/strict';
import {buildEngineeringExportGraph,serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {parsePcfText} from '../js/vendor/parsePcfText.js';
import {normalizePcfModel} from '../js/vendor/normalizePcfModel.js';
import {toGenericComponent} from '../core/component-model.js';
import {pcfComponentsToCeg} from '../formats/pcf/pcf-to-ceg.js';
import {portablePortLinks} from '../formats/pcf/engineering-port-links.js';
import {solveAxisSpanDisplacements} from '../core/engineering/reducer-axis-span-fit.js';
const node=(id,x,y,z)=>({id,x,y,z}),k=(r,n)=>JSON.stringify([r,n]);
test('IR02 PCF native roundtrip retains distinct explicit link identity on same anchors',()=>{
 const make=(id,a,b)=>({id,spec:{size:'100',odMm:114.3,wallThicknessMm:6.02},nodes:[a,b],segments:[{id:'s',kind:'PIPE',from:a.id,to:b.id}],engineering:[]});
 const routes=[make('A',node('a',0,0,0),node('b',1000,0,0)),make('B',node('a',1000,0,0),node('b',2000,0,0))];
 const l={a:{routeId:'A',nodeId:'b'},b:{routeId:'B',nodeId:'a'}},model={routes,connections:[{...l,id:'L1'},{...l,id:'L2'}],components:[],guides:[]};
 const before=buildEngineeringExportGraph({model});assert.equal(before.topologyLinks.length,2);
 const result=serializeEngineeringExport('pcf',{model}),parsed=normalizePcfModel(parsePcfText(result.text)),after=pcfComponentsToCeg(parsed.components.map(toGenericComponent),{graphOnly:true}).graph;
 assert.deepEqual(after.topologyLinks.filter(l=>l.metadata.kind==='engineering-connection').map(l=>l.metadata.connectionId).sort(),['L1','L2']);
});
test('IR02 unresolved portable anchors reported rather than silently discarded',()=>{const warnings=[];const graph={components:{A:{id:'A',anchorIds:['a']}},anchors:{a:{role:'EP1'}},topologyLinks:[{anchorIds:['a','missing'],metadata:{connectionId:'broken'}}]};assert.equal(portablePortLinks(graph,warnings).size,0);assert.match(warnings.join(' '),/broken/);});
test('IR01 closed orthogonal loop can absorb differential displacement without opening',()=>{
 const r={id:'R',nodes:[node('a',0,0,0),node('b',100,0,0),node('c',100,100,0),node('d',0,100,0)],segments:[{id:'bc',from:'b',to:'c',kind:'PIPE'},{id:'cd',from:'c',to:'d',kind:'PIPE'},{id:'da',from:'d',to:'a',kind:'PIPE'}],engineering:[]};
 const points=new Map(r.nodes.map(n=>[k('R',n.id),n])),graph={resolve:id=>points.get(id),adj:new Map()};
 const result=solveAxisSpanDisplacements({keys:new Set(points.keys()),graph,records:new Map([['R',r]]),links:[],components:[],rootId:'R',oldId:'reducer',protectedPorts:['a'],protectedItem:()=>false,fittingRefs:()=>[],prescribed:new Map([[k('R','a'),{x:0,y:0,z:0}],[k('R','b'),{x:10,y:20,z:0}]])});
 assert.equal(result.warning,undefined);assert.deepEqual(result.shifts.get(k('R','b')),{x:10,y:20,z:0});assert.equal(result.shifts.get(k('R','a')),undefined);
 for(const s of r.segments){const a=points.get(k('R',s.from)),b=points.get(k('R',s.to)),da=result.shifts.get(k('R',s.from))||{x:0,y:0,z:0},db=result.shifts.get(k('R',s.to))||{x:0,y:0,z:0};const axis=['x','y','z'].find(c=>b[c]!==a[c]);for(const c of ['x','y','z'])if(c!==axis)assert.equal(db[c]-da[c],0);assert.ok((b[axis]-a[axis])*(b[axis]+db[axis]-a[axis]-da[axis])>0);}
});
