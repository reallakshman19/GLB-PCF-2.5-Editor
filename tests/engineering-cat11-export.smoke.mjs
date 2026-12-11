import test from 'node:test';
import assert from 'node:assert/strict';
import {buildEngineeringExportGraph,serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {pcfComponentsToCeg} from '../formats/pcf/pcf-to-ceg.js';
import {portablePortLinks,restorePortablePortLinks} from '../formats/pcf/engineering-port-links.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {appendAuthoredTopology} from '../formats/engineering/export-topology.js';
import {writeEngineeringPcf} from '../formats/pcf/engineering-pcf-writer.js';
const point=(x,y,z=0)=>({x,y,z}),n=(id,x,y)=>({id,...point(x,y)});
function model(linked){const route=(id,a,b)=>({id,spec:{size:'100',odMm:114.3,wallThicknessMm:6.02},nodes:[a,b],segments:[{id:'s',from:a.id,to:b.id,kind:'PIPE'}],engineering:[]});return {routes:[route('A',n('a',0,0),n('b',1000,0)),route('B',n('a',1000,0),n('b',2000,0))],components:[],guides:[],connections:linked?[{id:'L',a:{routeId:'A',nodeId:'b'},b:{routeId:'B',nodeId:'a'}}]:[]};}
// Reconstruct the previous unoptimized graph-merge path using real converter
// and actual authored model; independent output comparison, not a fake export.
function prior(m){const entries=routeModelToComponents(m.routes,m.components,m.guides),graph=pcfComponentsToCeg([],{name:'Engineering export'}).graph,added=pcfComponentsToCeg(entries,{name:'Authored engineering'}).graph;
 for(const [id,a] of Object.entries(added.anchors))graph.anchors[id]={...a,id};
 for(const [id,c] of Object.entries(added.components))graph.components[id]={...c,anchorIds:[...c.anchorIds],derived:{...c.derived,engineeringAttributes:{...c.attributes}}};
 appendAuthoredTopology(graph,m,entries);return graph;}
for(const linked of [false,true])test('CAT11 graph-only output equivalence linked='+linked,()=>{const m=model(linked),expected=prior(m),actual=buildEngineeringExportGraph({model:m});assert.deepEqual(actual,expected);assert.deepEqual(serializeEngineeringExport('pcf',{model:m}).text,writeEngineeringPcf(expected).text);assert.equal(actual.topologyLinks.length,Number(linked));assert.equal(portablePortLinks(actual).size,Number(linked));});
test('CAT11 imported envelope collision remains preserved',()=>{const m=model(true),source=prior(model(false)),before=structuredClone(source),out=buildEngineeringExportGraph({sourceGraph:source,model:m});assert.deepEqual(source,before);assert.equal(Object.keys(out.components).length,4);assert.equal(Object.keys(out.anchors).length,8);assert.ok(out.topologyLinks.some(l=>l.metadata?.connectionId==='L'&&l.anchorIds.every(id=>Object.hasOwn(out.anchors,id))));});
test('CAT11 sparse linked-anchor owners retain same-role ordinal and unresolved diagnostic',()=>{const graph={components:{a:{id:'a',anchorIds:['a0','a1']},b:{id:'b',anchorIds:['b0']}},anchors:{a0:{role:'EP1'},a1:{role:'EP1'},b0:{role:'EP2'}},topologyLinks:[{anchorIds:['a1','b0'],metadata:{kind:'link'}}],diagnostics:[]};const links=portablePortLinks(graph).get('a');assert.equal(links[0].refs[0].ordinal,1);const next={...graph,topologyLinks:[],diagnostics:[]};restorePortablePortLinks(next,[{id:'a',metadata:{engineeringPortLinks:links}}]);assert.deepEqual(next.topologyLinks,graph.topologyLinks);const missing={...next,components:{a:graph.components.a},topologyLinks:[],diagnostics:[]};restorePortablePortLinks(missing,[{id:'a',metadata:{engineeringPortLinks:links}}]);assert.equal(missing.topologyLinks.length,0);assert.equal(missing.diagnostics[0].code,'ENGINEERING_CONNECTION_UNRESOLVED');});
test('CAT11 graph-only path is opt-in; native import still returns renderer records',()=>{const c=routeModelToComponents(model(true).routes,[],[]),full=pcfComponentsToCeg(c),only=pcfComponentsToCeg(c,{graphOnly:true});assert.deepEqual(only.graph,full.graph);assert.equal(only.components,undefined);assert.equal(full.components.length,2);});
