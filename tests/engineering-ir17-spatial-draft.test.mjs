import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleEngineeringArc} from '../geometry/engineering-draft-arc.js';
import {draftBendCenterline} from '../domains/piping/draft2d-renderer.js';
import {toThree} from '../geometry/pipe-geometry.js';
const p=(x,y,z)=>({x,y,z}),plus=(a,b,s=1)=>p(a.x+s*b.x,a.y+s*b.y,a.z+s*b.z),near=(a,b,t=1e-7)=>assert.ok(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<t,JSON.stringify({a,b})),origin=p(123,-456,789);
const planes=[[p(1,0,0),p(0,1,0),p(0,0,1)],[p(1,0,0),p(0,0,1),p(0,-1,0)],[p(1/Math.sqrt(2),1/Math.sqrt(2),0),p(0,0,1),p(1/Math.sqrt(2),-1/Math.sqrt(2),0)]];
for(const [i,[u,v,n]] of planes.entries())for(const deg of [45,90,135]){
 const a=deg*Math.PI/180,R=200,ep1=plus(origin,u,R),ep2=plus(plus(origin,u,R*Math.cos(a)),v,R*Math.sin(a));
 test('native spatial arc plane '+i+' angle '+deg,()=>{
  const pts=sampleEngineeringArc({ep1,cp:origin,ep2,extrusion:n},48);
  assert.equal(pts.length,49);near(pts[0],ep1);near(pts.at(-1),ep2);near(pts[24],plus(plus(origin,u,R*Math.cos(a/2)),v,R*Math.sin(a/2)));
 });
 test('tangent elbow plane '+i+' angle '+deg,()=>{
  const tangent=R*Math.tan(a/2),cp=origin,start=plus(cp,u,-tangent),end=plus(plus(cp,u,tangent*Math.cos(a)),v,tangent*Math.sin(a)),center=plus(start,v,R);
  const pts=draftBendCenterline({ep1:start,cp,ep2:end},48);
  assert.equal(pts.length,49);near(pts[0],toThree(start));near(pts.at(-1),toThree(end));
  const expected=plus(plus(center,v,-R*Math.cos(a/2)),u,R*Math.sin(a/2));near(pts[24],toThree(expected));
 });
}
test('unresolved geometry does not invent circular curve',()=>{
 assert.deepEqual(sampleEngineeringArc({ep1:p(0,0,0),cp:p(0,1,0),ep2:p(2,0,0)},48),[]);
 assert.deepEqual(draftBendCenterline({ep1:p(0,0,0),cp:p(100,0,0),ep2:p(100,200,0)},48),[]);
});
