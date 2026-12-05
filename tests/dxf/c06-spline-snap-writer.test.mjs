import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfEntity} from '../../formats/dxf/model/dxf-entity.js';
import {CadSnapService,extractEntitySnaps} from '../../core/geometry/cad-snaps.js';
import {SplineWriter} from '../../formats/dxf/writer/entity-writers/misc-writers.js';
const p=(x,y,z=5)=>({x,y,z});
const e=()=>new DxfEntity({id:'s',type:'SPLINE',attributes:{flags:12},geometry:{degree:2,knots:[2,2,2,4,4,4],controlPoints:[p(1,0),p(1,1),p(0,1)],weights:[1,Math.SQRT1_2,1],fitPoints:[]}});
test('native spline END MID NEA and INT snaps',()=>{
 const s=e(),c=new CadSnapService();assert.equal(extractEntitySnaps(s,['END','MID']).length,3);
 const h=c.calculateNearestPoint(s,p(2,2));assert.ok(Math.abs(h.x-Math.SQRT1_2)<1e-4);assert.ok(Math.abs(h.y-Math.SQRT1_2)<1e-4);
 const l=new DxfEntity({id:'l',type:'LINE',geometry:{start:p(-1,.6),end:p(2,.6)}});
 assert.equal(c.snap({cursorPoint:p(.8,.6),entities:[s,l],activeModes:['INT'],tolerance:.1}).mode,'INT');
});
test('typed SPLINE writer emits exact rational weights once',()=>{
 const lines=[];SplineWriter.write(e(),lines);const tags=[];
 for(let i=0;i<lines.length;i+=2)tags.push([Number(lines[i]),lines[i+1]]);
 assert.deepEqual(tags.filter(t=>t[0]===41).map(t=>Number(t[1])),[1,Math.SQRT1_2,1]);
 assert.equal(tags.find(t=>t[0]===72)[1],'6');
});
