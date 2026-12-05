import test from 'node:test';
import assert from 'node:assert/strict';
import {booleanRegions,normalizeOffsetRegion} from '../../core/geometry/cad-region-boolean.js';
const p=(x,y,z=0)=>({x,y,z}),rect=(id,x,y,w,h)=>({id,type:'LWPOLYLINE',geometry:{closed:true,vertices:[p(x,y),p(x+w,y),p(x+w,y+h),p(x,y+h)]}}),circle=(id,x,y,r)=>({id,type:'CIRCLE',geometry:{center:p(x,y),radius:r}});
const near=(a,b)=>assert.ok(Math.abs(a-b)<=1e-5*Math.max(1,Math.abs(b)),a+' != '+b);
test('XOR overlapping rectangles',()=>{const a=[rect('a',0,0,4,3)],b=[rect('b',2,1,4,3)],r=booleanRegions(a,b,'xor');near(r.area,16);assert.equal(r.loops.length,2);near(booleanRegions(a,b,'union').area,20);near(booleanRegions(a,b,'difference').area,8);});
test('point touching union preserves separate loops',()=>{const r=booleanRegions([rect('a',0,0,2,2)],[rect('b',2,2,2,2)],'union');near(r.area,8);assert.equal(r.loops.length,2);});
test('native circular hole and intersection',()=>{const r=booleanRegions([circle('a',0,0,5)],[circle('b',0,0,3)],'difference');near(r.area,16*Math.PI);assert.equal(r.loops.filter(l=>l.role==='hole').length,1);near(booleanRegions([circle('a',0,0,2)],[circle('b',2,0,2)],'intersection').area,8*Math.PI/3-2*Math.sqrt(3));});
test('self-crossing offset normalization',()=>{const r=normalizeOffsetRegion([p(0,0),p(4,4),p(0,4),p(4,0)]);near(r.area,8);assert.equal(r.loops.length,2);});
