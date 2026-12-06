import test from 'node:test';
import assert from 'node:assert/strict';
import {conicBasis,conicPoint} from '../../geometry/cad/affine3d.js';
import {planConicTrim,planConicBreak} from '../../core/commands/cad/edit-commands/conic-edit-intervals.js';
import {findLineBoundaryIntersections} from '../../core/geometry/cad-intersections.js';
const p=(x,y,z=5)=>({x,y,z}),near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b);
const ellipse=(start=0,end=2*Math.PI)=>({type:'ELLIPSE',geometry:{center:p(0,0),majorAxis:p(4,0,0),ratio:.5,startParam:start,endParam:end}});
const at=(e,t)=>conicPoint(conicBasis(e),t);
test('closed ellipse trim retains complementary native sweep across seam',()=>{
 const e=ellipse(),pieces=planConicTrim(e,[at(e,Math.PI/2),at(e,3*Math.PI/2)],p(-4,0));
 assert.equal(pieces.length,1);assert.equal(pieces[0].type,'ELLIPSE');
 const b=conicBasis(pieces[0]);near(b.start,3*Math.PI/2);near(b.sweep,Math.PI);near(conicPoint(b,b.start+b.sweep/2).x,4);
});
test('partial ellipse middle trim splits two exact native pieces',()=>{
 const e=ellipse(0,Math.PI),pieces=planConicTrim(e,[at(e,Math.PI/4),at(e,3*Math.PI/4)],p(0,2));
 assert.equal(pieces.length,2);
 near(conicBasis(pieces[0]).sweep,Math.PI/4);near(conicBasis(pieces[1]).start,3*Math.PI/4);
 assert.equal(pieces[1].geometry.ratio,.5);
});
test('ellipse break split, gap, closed seam, and endpoint constraints',()=>{
 const e=ellipse(0,Math.PI),a=planConicBreak(e,p(0,2),null);
 assert.equal(a.length,2);near(conicBasis(a[0]).sweep,Math.PI/2);near(conicBasis(a[1]).start,Math.PI/2);
 const full=ellipse(),b=planConicBreak(full,at(full,3*Math.PI/2),at(full,Math.PI/2));
 assert.equal(b.length,1);near(conicBasis(b[0]).start,Math.PI/2);near(conicBasis(b[0]).sweep,Math.PI);
 assert.throws(()=>planConicBreak(full,p(4,0),null));
 assert.throws(()=>planConicBreak(e,p(4,0),null));
});
test('arc trim preserves radius and exact parameter intervals',()=>{
 const e={type:'ARC',geometry:{center:p(0,0),radius:4,startAngle:0,endAngle:180}};
 const a=planConicTrim(e,[p(0,4)],p(4,0));assert.equal(a.length,1);near(a[0].geometry.startAngle,90);near(a[0].geometry.radius,4);
});
test('extend ray intersects finite curved boundaries without clipping the ray',()=>{
 const e=ellipse(),hits=findLineBoundaryIntersections(p(-10,0),p(-9,0),e);
 assert.equal(hits.length,2);near(hits[0].t,6);near(hits[1].t,14);
 const partial=ellipse(0,Math.PI/2);const h=findLineBoundaryIntersections(p(-10,1),p(-9,1),partial);
 assert.equal(h.length,1);near(h[0].point.x,Math.sqrt(12));
 const l={type:'LINE',geometry:{start:p(2,1),end:p(2,3)}};
 assert.equal(findLineBoundaryIntersections(p(0,0),p(1,0),l).length,0);
});
