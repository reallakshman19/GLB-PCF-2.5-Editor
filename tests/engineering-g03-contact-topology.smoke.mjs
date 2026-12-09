import test from 'node:test';
import assert from 'node:assert/strict';
import {createContactTopology,engineeringNodeKey} from '../core/engineering/authored-port-index.js';
import {analyzeMeshContacts} from '../core/engineering/mesh-surface-contact.js';
import {appendAuthoredTopology} from '../formats/engineering/export-topology.js';
const point={x:0,y:0,z:0}, node=id=>({id,...point}), route=(id,ids)=>({id,nodes:ids.map(node),segments:[]});
const c=(id,routeId,nodeId)=>({id,type:'VALVE',attributes:{ROUTE_ID:routeId},metadata:{ports:{ep1:nodeId}}});
const link={id:'link',a:{routeId:'R',nodeId:'n1'},b:{routeId:'S',nodeId:'n2'}};
const g={positions:new Float64Array([0,0,0,1,0,0,0,1,0]),indices:new Uint32Array([0,1,2]),bounds:[0,0,0,1,1,0]};
const matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
async function scan(model,a,b){
 const t=createContactTopology(model);
 const entities=[a,b].map(x=>({id:x.id,type:x.type,routeId:x.attributes.ROUTE_ID,ports:[point],portNodeKeys:t.keysFor(x),parts:[{geometry:0,matrix}]}));
 const report=await analyzeMeshContacts({geometries:[g],entities,connectionPairs:t.connectionPairs},{maxVolumePairs:0,maxEstimatePairs:0});
 assert.equal(report.rows.length,1);return report.rows[0].code;
}
test('G03E CF01 coincident same-route distinct nodes are not connected',async()=>{
 const model={routes:[route('R',['n1','n2'])]};assert.equal(await scan(model,c('a','R','n1'),c('b','R','n2')),'MESH_SURFACE_CONTACT');
});
test('G03E CF02 same-node identity and explicit cross-route link classify real surface contact',async()=>{
 const model={routes:[route('R',['n1']),route('S',['n2'])],connections:[link]};
 assert.equal(await scan(model,c('a','R','n1'),c('b','R','n1')),'CONNECTED_SURFACE_CONTACT');
 assert.equal(await scan(model,c('a','R','n1'),c('b','S','n2')),'CONNECTED_SURFACE_CONTACT');
});
test('G03E CF03 missing referenced node does not create connectivity',async()=>{
 const model={routes:[route('R',['n1']),route('S',['other'])],connections:[link]};
 assert.equal(await scan(model,c('a','R','n1'),c('b','S','n2')),'MESH_SURFACE_CONTACT');
 assert.equal(await scan(model,c('a','R','missing'),c('b','R','missing')),'MESH_SURFACE_CONTACT');
});
test('G03E GF01 removal of explicit link and insulation contact are not hidden',async()=>{
 const model={routes:[route('R',['n1']),route('S',['n2'])],connections:[link]};
 assert.equal(await scan({...model,connections:[]},c('a','R','n1'),c('b','S','n2')),'MESH_SURFACE_CONTACT');
 assert.equal(await scan(model,c('a','R','n1'),{...c('b','S','n2'),type:'INSULATION'}),'MESH_SURFACE_CONTACT');
});
test('G03E GF02 native topology uses the same authored segment and cross-route port references',()=>{
 const model={routes:[{...route('R',['n0','n1']),segments:[{id:'p',from:'n0',to:'n1'}]},route('S',['n2'])],connections:[link]};
 const a={id:'a',attributes:{ROUTE_ID:'R',SEGMENT_ID:'p'}},b=c('b','S','n2');
 const t=createContactTopology(model);assert.deepEqual(t.keysFor(a),[engineeringNodeKey('R','n0'),engineeringNodeKey('R','n1')]);
 const graph={components:{a:{anchorIds:['a1','a2']},b:{anchorIds:['b1']}},anchors:{a1:{role:'EP1'},a2:{role:'EP2'},b1:{role:'EP1'}}};
 appendAuthoredTopology(graph,model,[a,b]);assert.deepEqual(graph.topologyLinks.map(l=>l.anchorIds),[['a2','b1']]);
});
