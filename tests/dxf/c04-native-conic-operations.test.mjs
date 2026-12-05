import test from 'node:test';
import assert from 'node:assert/strict';
import {conicBasis,conicPoint} from '../../geometry/cad/affine3d.js';
import {projectNativeConic,intersectNativeConics,intersectNativeLineConic} from '../../geometry/cad/native-curves.js';
import {findEntityIntersections} from '../../core/geometry/cad-intersections.js';
import {CadSnapService,extractEntitySnaps} from '../../core/geometry/cad-snaps.js';
import {pathDistance,sourcePaths} from '../../formats/dxf/spatial/native-selection-geometry.js';
const p=(x,y,z=0)=>({x,y,z}),near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b);
const ellipse=(x=0,y=0,a=4,r=.5,start=0,end=2*Math.PI)=>({id:'E',type:'ELLIPSE',geometry:{center:p(x,y),majorAxis:p(a,0),ratio:r,startParam:start,endParam:end}});
const line=(a,b)=>({id:'L',type:'LINE',geometry:{start:a,end:b}});
test('line/ellipse secant, tangent, finite clipping and reversed caller order',()=>{
 const e=ellipse(),l=line(p(-8,0),p(8,0)),h=findEntityIntersections(l,e);
 assert.equal(h.length,2);near(h[0].x,-4);near(h[1].x,4);near(h[0].tA,.25);
 near(findEntityIntersections(e,l)[0].tB,.25);
 assert.equal(findEntityIntersections(line(p(-8,2),p(8,2)),e).length,1);
 assert.equal(findEntityIntersections(line(p(-1,0),p(1,0)),e).length,0);
 assert.equal(findEntityIntersections(line(p(-8,0,1),p(8,0,1)),e).length,0);
});
test('partial ellipse clips both line and conic hits',()=>{
 const e=ellipse(0,0,4,.5,0,Math.PI/2);
 const h=findEntityIntersections(line(p(-8,1),p(8,1)),e);
 assert.equal(h.length,1);near(h[0].x,Math.sqrt(12));
 const c={type:'CIRCLE',geometry:{center:p(0,0),radius:3}};
 assert.equal(findEntityIntersections(e,c).length,1);
});
test('conic/conic four intersections, tangency, disjoint and coincident',()=>{
 const a=conicBasis(ellipse()),c=conicBasis({type:'CIRCLE',geometry:{center:p(0,0),radius:3}});
 const h=intersectNativeConics(a,c);assert.equal(h.length,4);
 for(const q of h){near(Math.hypot(q.point.x,q.point.y),3);near(q.point.x**2/16+q.point.y**2/4,1);}
 assert.equal(intersectNativeConics(a,conicBasis(ellipse(8))).length,1);
 assert.equal(intersectNativeConics(a,conicBasis(ellipse(9))).length,0);
 assert.equal(intersectNativeConics(a,a).length,0);
});
test('projection finds global nearest on thin ellipse and finite arc endpoints',()=>{
 const a=conicBasis(ellipse(0,0,100,.001)),q=p(0,3);
 const h=projectNativeConic(a,q,{projectXY:true});near(h.point.x,0);near(h.point.y,.1);
 const b=conicBasis(ellipse(0,0,4,.5,0,Math.PI/2));
 const v=projectNativeConic(b,p(-4,0));near(v.point.x,0);near(v.point.y,2);
});
test('ellipse snapping and selection reuse native projection',()=>{
 const e=ellipse(),q=p(0,2.2),s=new CadSnapService();
 near(s.calculateNearestPoint(e,q).y,2);
 near(pathDistance(q,sourcePaths(e)[0]),.2);
 assert.equal(extractEntitySnaps(e,['QUAD']).length,4);
 assert.equal(extractEntitySnaps(ellipse(0,0,4,.5,0,Math.PI/2),['END']).length,2);
 assert.equal(s.snap({cursorPoint:p(4,0),entities:[e,line(p(4,-3),p(4,3))],activeModes:['INT'],tolerance:.1}).mode,'INT');
});
test('rotated and sheared conic basis intersects native line without faceting',()=>{
 const b={center:p(3,4),u:p(4,2),v:p(1,3),start:0,sweep:2*Math.PI};
 const h=intersectNativeLineConic(p(-5,0),p(11,8),b);
 assert.equal(h.length,2);near(h[0].point.x,-1);near(h[0].point.y,2);near(h[1].point.x,7);near(h[1].point.y,6);
});
