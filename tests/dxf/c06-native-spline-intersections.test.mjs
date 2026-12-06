import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSpline,nativeSplineSubcurve,intersectNativeSplineLine,intersectNativeSplineConic} from '../../geometry/cad/native-curves.js';
import {conicBasis} from '../../geometry/cad/affine3d.js';
import {findEntityIntersections,findLineBoundaryIntersections} from '../../core/geometry/cad-intersections.js';
const p=(x,y,z=5)=>({x,y,z}),near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b);
const q={degree:2,knots:[0,0,0,1,1,1],controlPoints:[p(-2,1),p(0,-1),p(2,1)],weights:[1,1,1]};
const quarter={degree:2,knots:[2,2,2,4,4,4],controlPoints:[p(1,0),p(1,1),p(0,1)],weights:[1,Math.SQRT1_2,1]};
const line=(a,b)=>({type:'LINE',geometry:{start:a,end:b}}),spline=g=>({type:'SPLINE',geometry:g});
test('spline line tangency is a single root, secant is two',()=>{
 const h=intersectNativeSplineLine(q,p(-5,0),p(5,0));assert.equal(h.length,1);near(h[0].parameter,.5);
 const k=intersectNativeSplineLine(q,p(-5,.25),p(5,.25));assert.equal(k.length,2);near(k[0].parameter,.25);near(k[1].parameter,.75);
 assert.equal(intersectNativeSplineLine(q,p(-.5,.25),p(.5,.25)).length,0);
});
test('non-unit knot domain and native conic intersection including coincident curve',()=>{
 const c=conicBasis({type:'CIRCLE',geometry:{center:p(0,0),radius:1}});
 assert.equal(intersectNativeSplineConic(quarter,c).length,0);
 const e=conicBasis({type:'ELLIPSE',geometry:{center:p(0,0),majorAxis:p(2,0,0),ratio:.25,startParam:0,endParam:Math.PI/2}});
 const h=intersectNativeSplineConic(quarter,e);assert.equal(h.length,1);assert.ok(h[0].parameter>2&&h[0].parameter<4);near(h[0].point.x**2+h[0].point.y**2,1);
 near(h[0].point.x**2/4+h[0].point.y**2/.25,1);
});
test('exact rational subcurve retains coordinates and domain',()=>{
 const g=nativeSplineSubcurve(quarter,2.5,3.5);near(g.knots[0],2.5);near(g.knots.at(-1),3.5);
 for(let i=0;i<=20;i++){const t=2.5+i/20,a=evaluateSpline(quarter,t),b=evaluateSpline(g,t);near(a.x,b.x);near(a.y,b.y);}
});
test('existing intersections retain native parameters and plane checks',()=>{
 const e=spline(q),l=line(p(-5,.25),p(5,.25));const h=findEntityIntersections(e,l);assert.equal(h.length,2);near(h[0].parameterA,.25);near(findEntityIntersections(l,e)[1].parameterB,.75);
 assert.equal(findEntityIntersections(e,line(p(-5,.25,0),p(5,.25,0))).length,0);
 const ray=findLineBoundaryIntersections(p(-10,.25),p(-9,.25),e);assert.equal(ray.length,2);near(ray[0].t,9);
});
test('repeated knot endpoint intersection is deduplicated',()=>{
 const g={degree:2,knots:[0,0,0,.5,.5,1,1,1],controlPoints:[p(-2,1),p(-1,.5),p(0,0),p(1,.5),p(2,1)]};
 const h=intersectNativeSplineLine(g,p(-4,0),p(4,0));assert.equal(h.length,1);near(h[0].parameter,.5);
});
