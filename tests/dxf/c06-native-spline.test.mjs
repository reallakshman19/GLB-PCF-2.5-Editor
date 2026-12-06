import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSpline,evaluateSplineDerivative,insertSplineKnot,splitNativeSpline,nativeSplineBezierSpans,projectNativeSpline} from '../../geometry/cad/native-curves.js';
const p=(x,y,z=0)=>({x,y,z}),near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b);
const quarter={degree:2,knots:[0,0,0,1,1,1],controlPoints:[p(1,0),p(1,1),p(0,1)],weights:[1,Math.SQRT1_2,1]};
const multi={degree:2,knots:[0,0,0,.3,.7,1,1,1],controlPoints:[p(0,0),p(1,4),p(3,-2),p(5,4),p(6,0)],weights:[1,.8,1.2,.9,1]};
test('rational quarter circle derivative tangent and finite difference',()=>{
 const h=evaluateSplineDerivative(quarter,.5);near(h.point.x,Math.SQRT1_2);near(h.point.y,Math.SQRT1_2);near(h.point.x*h.derivative.x+h.point.y*h.derivative.y,0);
 const a=evaluateSpline(quarter,.5-1e-6),b=evaluateSpline(quarter,.5+1e-6);near(h.derivative.x,(b.x-a.x)/2e-6,1e-7);
 const line={degree:1,knots:[2,2,4,4],controlPoints:[p(1,3),p(5,7)]};near(evaluateSplineDerivative(line,4).derivative.x,2);
});
test('exact knot insertion preserves weighted multi-span geometry',()=>{
 const q=insertSplineKnot(multi,.5);assert.equal(q.controlPoints.length,6);
 for(let i=0;i<=100;i++){const t=i/100,a=evaluateSpline(multi,t),b=evaluateSpline(q,t);near(a.x,b.x);near(a.y,b.y);}
});
test('exact split preserves both original parameter intervals including existing knot',()=>{
 for(const cut of [.3,.5,.7]){const [l,r]=splitNativeSpline(multi,cut);for(let i=0;i<=100;i++){const t=i/100,a=evaluateSpline(multi,t),b=evaluateSpline(t<=cut?l:r,t);near(a.x,b.x);near(a.y,b.y);}
 assert.equal(l.knots.at(-1),cut);assert.equal(r.knots[0],cut);}
});
test('Bezier spans and global rational projection',()=>{
 assert.equal(nativeSplineBezierSpans(multi).length,3);
 const h=projectNativeSpline(quarter,p(2,2),{tolerance:1e-7});
 near(h.point.x,Math.SQRT1_2,2e-4);near(h.distance,Math.sqrt(8)-1,1e-7);assert.ok(h.converged);
 const e=projectNativeSpline(quarter,p(3,-1));near(e.parameter,0);near(e.point.x,1);
});
test('projection reports numerical budget rather than claiming exactness',()=>{
 const h=projectNativeSpline(multi,p(2,1),{maxNodes:1,tolerance:1e-12});assert.ok(Number.isFinite(h.distance));assert.ok(h.errorBound>=0);assert.equal(h.converged,false);
});
