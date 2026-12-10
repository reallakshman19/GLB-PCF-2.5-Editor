import assert from 'node:assert/strict';
import {solveAxisSpanDisplacements} from '../core/engineering/reducer-axis-span-fit.js';
// Actual production kernel on connected mixed XYZ spans. Not a full renderer
// or arbitrary loop-heavy feasibility proof. Fixture sizes are test inputs.
const key=n=>JSON.stringify(['R',String(n)]),axes=['x','y','z'],vectors=[[300,0,0],[0,200,0],[100,200,300],[0,0,400],[200,100,0],[0,-200,0]],disp={x:1,y:0,z:0};
for(const count of [10000,50000,100000]){
 const nodes=[{id:'0',x:0,y:0,z:0}],segments=[];
 for(let i=0;i<count;i++){const a=nodes[i],v=vectors[i%vectors.length];nodes.push({id:String(i+1),x:a.x+v[0],y:a.y+v[1],z:a.z+v[2]});segments.push({id:'s'+i,from:String(i),to:String(i+1),kind:'PIPE'});}
 const points=new Map(nodes.map((n,i)=>[key(i),n])),route={id:'R',nodes,segments,engineering:[]};
 const input={keys:new Set(points.keys()),graph:{resolve:k=>points.get(k),adj:new Map()},records:new Map([['R',route]]),links:[],components:[],rootId:'R',oldId:'none',protectedPorts:[String(count)],protectedItem:()=>false,fittingRefs:()=>[],prescribed:new Map([[key(0),disp]])};
 const before=process.memoryUsage(),start=performance.now(),result=solveAxisSpanDisplacements(input),ms=performance.now()-start,after=process.memoryUsage();
 assert.equal(result.warning,undefined);assert.deepEqual(result.shifts.get(key(0)),disp);assert.equal(result.shifts.has(key(count)),false);
 let residual=0,minLength=Infinity;
 for(let i=0;i<count;i++){const v=vectors[i%vectors.length],length=Math.hypot(...v),a=result.shifts.get(key(i))||{x:0,y:0,z:0},b=result.shifts.get(key(i+1))||{x:0,y:0,z:0},w=v.map((x,j)=>x+b[axes[j]]-a[axes[j]]),along=w.reduce((s,x,j)=>s+x*v[j],0)/length;residual=Math.max(residual,Math.hypot(...w.map((x,j)=>x-along*v[j]/length)));minLength=Math.min(minLength,along);}
 assert.ok(residual<1e-6&&minLength>0);
 console.log('IR17_MIXED_SCALE '+JSON.stringify({spans:count,ms,residual,minLength,movedNodes:result.shifts.size,heapBefore:before.heapUsed,heapAfter:after.heapUsed,rssBefore:before.rss,rssAfter:after.rss,processPeakRssKiB:process.resourceUsage().maxRSS}));
}
