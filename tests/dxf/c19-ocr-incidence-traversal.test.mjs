import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfEntity} from '../../formats/dxf/model/dxf-entity.js';
import {reconcileNativeIncidence} from '../../core/geometry/ocr-reconstruct/document-topology-context.js';
const point=(x,y,z=0)=>({x,y,z});
const line=(id,a,b,extra={})=>new DxfEntity({id,type:'LINE',geometry:{start:a,end:b},...extra});
const spec=(ids,a,b)=>({type:'LINE',sourceIds:ids,geometry:{start:a,end:b}});
const p0=point(0,0),p1=point(1,0),p2=point(2,0),up=point(1,1);
const runs=()=>[line('a',p0,p1),line('b',p1,p2)];
const merged=()=>spec(['a','b'],p0,p2);

test('G2-06 CF01 different proposals sharing a native endpoint cannot erase it',()=>{
 const rows=runs(),a=spec(['a'],p0,point(.9,0)),b=spec(['b'],p1,p2);
 assert.deepEqual(reconcileNativeIncidence([a,b],rows),{specs:[b],retained:1,recovered:0});
});
test('G2-06 CF02 retained native LINE and polyline endpoints still constrain owned groups',()=>{
 for(const external of [line('c',p1,up),new DxfEntity({id:'c',type:'LWPOLYLINE',geometry:{vertices:[p1,up],elevation:0}})]){
  assert.deepEqual(reconcileNativeIncidence([merged()],[...runs(),external]),{specs:[],retained:2,recovered:0});
 }
});
test('G2-06 CF03 open ARC, ELLIPSE and rational SPLINE endpoints remain authoritative',()=>{
 const curves=[new DxfEntity({id:'c',type:'ARC',geometry:{center:up,radius:1,startAngle:270,endAngle:360}}),
  new DxfEntity({id:'c',type:'ELLIPSE',geometry:{center:up,majorAxis:point(0,-1),ratio:.5,startParam:0,endParam:Math.PI/2}}),
  new DxfEntity({id:'c',type:'SPLINE',geometry:{degree:1,knots:[0,0,1,1],controlPoints:[p1,up],weights:[1,2]}})];
 for(const curve of curves)assert.deepEqual(reconcileNativeIncidence([merged()],[...runs(),curve]),{specs:[],retained:2,recovered:0},curve.type);
});
test('G2-06 CF04 repeated context ID cannot suppress external incidence evidence',()=>{
 const earlier=line('a',p1,up),a=line('a',point(10,0),point(11,0)),b=line('b',p0,p1);
 const sa=spec(['a'],a.geometry.start,a.geometry.end),sb=spec(['b'],p0,point(.9,0));
 assert.deepEqual(reconcileNativeIncidence([sa,sb],[earlier,a,b]),{specs:[sa],retained:1,recovered:0});
});
test('G2-06 GF01 other owner, paper space, layout, elevation and interior crossing are not invented anchors',()=>{
 for(const external of [line('c',p1,up,{ownerHandle:'F1'}),line('c',p1,up,{space:'paper'}),line('c',p1,up,{layoutId:'other'}),line('c',point(1,0,1),point(1,1,1)),line('c',point(1,-1),point(1,1))]){
  const s=merged();assert.deepEqual(reconcileNativeIncidence([s],[...runs(),external]),{specs:[s],retained:0,recovered:0});
 }
});
test('G2-06 GF02 unshared and same-group internal points require no recovery; anchored recovery remains intact',()=>{
 const s=merged();let calls=0;const recovery=()=>{calls++;return {type:'LWPOLYLINE',sourceIds:['a','b'],geometry:{vertices:[p0,p1,p2],elevation:0}};};
 assert.deepEqual(reconcileNativeIncidence([s],runs(),recovery),{specs:[s],retained:0,recovered:0});assert.equal(calls,0);
 const rows=runs();rows[0].ocrContextAnchors=[p1];const result=reconcileNativeIncidence([s],rows,recovery);assert.equal(result.retained,0);assert.equal(result.recovered,1);assert.equal(calls,1);assert.deepEqual(result.specs[0].geometry.vertices,[p0,p1,p2]);
});
