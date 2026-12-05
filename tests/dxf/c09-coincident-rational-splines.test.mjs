import test from 'node:test';import assert from 'node:assert/strict';
import {intersectNativeSplines,insertSplineKnot} from '../../geometry/cad/native-curves.js';
const p=(x,y,z=0)=>({x,y,z}),s=(pts,weights=[])=>({degree:pts.length-1,knots:[...pts.map(()=>0),...pts.map(()=>1)],controlPoints:pts,weights});
const a=s([p(0,0),p(1,2),p(2,0)]);
for(const [name,b] of [['degree elevation',s([p(0,0),p(2/3,4/3),p(4/3,4/3),p(2,0)])],['fractional linear weights',s(a.controlPoints,[1,3,9])],['knot refinement',insertSplineKnot(a,.5)],['reversed',s([...a.controlPoints].reverse())]]){
test(name+' exact overlap',()=>{const r=intersectNativeSplines(a,b);assert.ok(r.complete);assert.equal(r.hits.length,0);assert.ok(Math.abs(r.overlaps.reduce((n,o)=>n+o.a[1]-o.a[0],0)-1)<1e-8);});}
test('separated curves not coincident',()=>assert.equal(intersectNativeSplines(a,s([p(0,.001),p(1,2.001),p(2,.001)])).overlaps.length,0));