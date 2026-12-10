import assert from 'node:assert/strict';
import {solveAxisSpanDisplacements} from '../core/engineering/reducer-axis-span-fit.js';
// Connected collinear oblique stress fixture; actual production constraint kernel.
// Excludes graph construction, UI and nonlinear/inequality optimization.
const key=n=>JSON.stringify(['R',String(n)]),v=[100,200,300],disp={x:1,y:2,z:3},axes=['x','y','z'];
for(const count of [10000,50000,100000]){
 const nodes=Array.from({length:count+1},(_,i)=>({id:String(i),x:i*v[0],y:i*v[1],z:i*v[2]})),segments=Array.from({length:count},(_,i)=>({id:'s'+i,from:String(i),to:String(i+1),kind:'PIPE'})),points=new Map(nodes.map((n,i)=>[key(i),n])),route={id:'R',nodes,segments,engineering:[]};
 const input={keys:new Set(points.keys()),graph:{resolve:k=>points.get(k),adj:new Map()},records:new Map([['R',route]]),links:[],components:[],rootId:'R',oldId:'none',protectedPorts:[String(count)],protectedItem:()=>false,fittingRefs:()=>[],prescribed:new Map([[key(0),disp]])};
 const heapBefore=process.memoryUsage().heapUsed,t=performance.now(),result=solveAxisSpanDisplacements(input),elapsedMs=performance.now()-t,heapAfter=process.memoryUsage().heapUsed;
 assert.equal(result.warning,undefined);assert.deepEqual(result.shifts.get(key(0)),disp);assert.equal(result.shifts.has(key(count)),false);let residual=0,minLength=Infinity;const length=Math.hypot(...v);
 for(let i=0;i<count;i++){const a=result.shifts.get(key(i))||{x:0,y:0,z:0},b=result.shifts.get(key(i+1))||{x:0,y:0,z:0},w=v.map((x,j)=>x+b[axes[j]]-a[axes[j]]),along=w.reduce((s,x,j)=>s+x*v[j],0)/length;residual=Math.max(residual,Math.hypot(...w.map((x,j)=>x-along*v[j]/length)));minLength=Math.min(minLength,along);}
 assert.ok(residual<1e-6&&minLength>0);console.log('IR15_SPATIAL_SCALE '+JSON.stringify({spans:count,nodes:count+1,elapsedMs,heapBefore,heapAfter,maxResidualMm:residual,minLengthMm:minLength,movedNodes:result.shifts.size}));
}
