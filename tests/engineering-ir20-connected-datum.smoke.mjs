import test from 'node:test';
import assert from 'node:assert/strict';
import {propagateConnectedNodes} from '../core/engineering/connected-node-edit.js';
const route=(id,x=0,z=0)=>({id,nodes:[{id:'n',x,y:0,z,elevationBasis:'UNRESOLVED'}],segments:[],engineering:[]});
const link=(a,b)=>({id:a+b,a:{routeId:a,nodeId:'n'},b:{routeId:b,nodeId:'n'}});
const resolved=(r,z=r.nodes[0].z)=>({...r,nodes:[{id:'n',x:r.nodes[0].x,y:0,z}]});
test('IR20 explicit same-coordinate datum resolution crosses link without displacement',()=>{const a=route('A'),b=route('B'),r=propagateConnectedNodes([a,b],[resolved(a),b],[link('A','B')]);assert.equal(r.routes[1].nodes[0].elevationBasis,undefined);assert.equal(r.routes[1].nodes[0].z,0);});
test('IR20 transitive explicitly linked datum follows resolved displacement',()=>{const a=route('A'),b=route('B'),c=route('C'),r=propagateConnectedNodes([a,b,c],[resolved(a,250),b,c],[link('A','B'),link('B','C')]);assert.ok(r.routes.every(x=>x.nodes[0].z===250&&!x.nodes[0].elevationBasis));});
test('IR20 noncoincident and unlinked nodes do not acquire datum',()=>{const a=route('A'),b=route('B',100),c=route('C'),r=propagateConnectedNodes([a,b,c],[resolved(a),b,c],[link('A','B')]);assert.ok(r.routes.slice(1).every(x=>x.nodes[0].elevationBasis==='UNRESOLVED'));});
