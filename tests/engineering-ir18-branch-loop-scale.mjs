import assert from 'node:assert/strict';
import {solveAxisSpanDisplacements} from '../core/engineering/reducer-axis-span-fit.js';
import {connectedPortGraph,routeRecords} from '../core/engineering/network-record-index.js';
const key=(r,n)=>JSON.stringify([r,n]),axes=['x','y','z'],zero={x:0,y:0,z:0};
function network(count){
 const nodes=[],segments=[],add=(id,x,y,z)=>{nodes.push({id,x,y,z});return id;},edge=(from,to)=>segments.push({id:'s'+segments.length,from,to,kind:'PIPE'});
 let start=add('root',0,0,0);
 // Ten spans per module: four trunk, four closed-loop, two branch.
 for(let i=0;i<count/10;i++){
  const x=i*1000,a=add(i+'a',x+250,0,0),b=add(i+'b',x+500,0,0),c=add(i+'c',x+750,0,0),d=add(i+'d',x+1000,0,0);
  edge(start,a);edge(a,b);edge(b,c);edge(c,d);start=d;
  const l=add(i+'l',x+500,150,0),m=add(i+'m',x+650,150,100),n=add(i+'n',x+650,0,100);
  edge(b,l);edge(l,m);edge(m,n);edge(n,b);
  const j=add(i+'j',x+750,-150,100),k=add(i+'k',x+750,-150,300);edge(c,j);edge(j,k);
 }
 // Split first trunk span into distinct authored route with explicit shared root.
 const first=segments.shift(),a=nodes.find(n=>n.id===first.to),other={id:'A',nodes:[{...nodes[0]},{...a}],segments:[{...first}],engineering:[]};
 const main={id:'R',nodes:nodes.slice(1),segments,engineering:[]};
 const links=[{id:'L',a:{routeId:'A',nodeId:a.id},b:{routeId:'R',nodeId:a.id}}];
 return {routes:[other,main],links,last:start};
}
for(const count of [10000,50000,100000]){
 const {routes,links,last}=network(count),graph=connectedPortGraph(routes,links,[]),records=routeRecords(routes),keys=new Set(routes.flatMap(r=>r.nodes.map(n=>key(r.id,n.id)))),disp={x:1,y:0,z:0};
 const input={keys,graph,records,links,components:[],rootId:'R',oldId:'none',protectedPorts:[last],protectedItem:()=>false,fittingRefs:()=>[],prescribed:new Map([[key('A','root'),disp]])};
 for(let sample=0;sample<2;sample++){
  const before=process.memoryUsage(),t=performance.now(),result=solveAxisSpanDisplacements(input),ms=performance.now()-t,after=process.memoryUsage();
  assert.equal(result.warning,undefined,result.warning);assert.deepEqual(result.shifts.get(key('A','root')),disp);assert.equal(result.shifts.has(key('R',last)),false);
  assert.deepEqual(result.shifts.get(key('A','0a'))||zero,result.shifts.get(key('R','0a'))||zero);
  let residual=0,minLength=Infinity;for(const r of routes)for(const s of r.segments){const a=graph.resolve(key(r.id,s.from)),b=graph.resolve(key(r.id,s.to)),da=result.shifts.get(key(r.id,s.from))||zero,db=result.shifts.get(key(r.id,s.to))||zero,v=axes.map(k=>b[k]-a[k]),len=Math.hypot(...v),w=v.map((x,i)=>x+db[axes[i]]-da[axes[i]]),along=w.reduce((sum,x,i)=>sum+x*v[i],0)/len;residual=Math.max(residual,Math.hypot(...w.map((x,i)=>x-along*v[i]/len)));minLength=Math.min(minLength,along);}
  assert.ok(residual<1e-6&&minLength>0);console.log('IR18_BRANCH_LOOP_SCALE '+JSON.stringify({count,sample,loops:count/10,branches:count/10,ms,residual,minLength,moved:result.shifts.size,rssBefore:before.rss,rssAfter:after.rss,heapAfter:after.heapUsed,peakRssKiB:process.resourceUsage().maxRSS}));
 }
}
