import test from 'node:test';
import assert from 'node:assert/strict';
import {intersectNativeSplines} from '../../geometry/cad/native-curves.js';
import {findEntityIntersections} from '../../core/geometry/cad-intersections.js';
import {booleanRegions} from '../../core/geometry/cad-region-boolean.js';
import {reconstructContours} from '../../core/geometry/cad-contours.js';
const p=(x,y,z=0)=>({x,y,z}),s=(cp)=>({degree:cp.length-1,knots:[...cp.map(()=>0),...cp.map(()=>1)],controlPoints:cp});
const a=s([p(-1,1),p(0,-1),p(1,1)]),b=s([p(-1,.25),p(1,.25)]);
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b);
test('spline pairs return both native parameters',()=>{
 const r=intersectNativeSplines(a,b);assert.ok(r.complete);assert.equal(r.hits.length,2);near(r.hits[0].parameterA,.25);near(r.hits[1].parameterA,.75);
 assert.equal(findEntityIntersections({type:'SPLINE',geometry:a},{type:'SPLINE',geometry:b}).length,2);
});
test('tangent, separated and identical spline pairs',()=>{
 const r=intersectNativeSplines(a,s([p(-1,0),p(1,0)]));assert.ok(r.complete);assert.equal(r.hits.length,1);near(r.hits[0].parameterA,.5);
 assert.equal(intersectNativeSplines(a,s([p(-1,-.1),p(1,-.1)])).hits.length,0);
 assert.equal(intersectNativeSplines(a,a).overlaps.length,1);
});
test('quadratic versus quadratic crossing',()=>{
 const c=s([p(-1,.25),p(0,.75),p(1,.25)]),r=intersectNativeSplines(a,c);
 assert.ok(r.complete);assert.equal(r.hits.length,2);near(r.hits[0].parameterA,.5-Math.sqrt(.1));near(r.hits[1].parameterA,.5+Math.sqrt(.1));
});
test('HATCH annulus is a native contour and Boolean operand',()=>{
 const e={id:'H',type:'HATCH',geometry:{boundaries:[{kind:'edges',flags:1,closed:true,edges:[{type:2,center:p(0,0),radius:5,startAngle:0,endAngle:360,ccw:true}]},{kind:'edges',flags:0,closed:true,edges:[{type:2,center:p(0,0),radius:3,startAngle:0,endAngle:360,ccw:true}]}]},attributes:{hatchStyle:0}};
 near(reconstructContours([e],1e-7).areaMm2,16*Math.PI);
 const c={id:'C',type:'CIRCLE',geometry:{center:p(0,0),radius:2}};
 near(booleanRegions([e],[c],'union').area,20*Math.PI);
});
