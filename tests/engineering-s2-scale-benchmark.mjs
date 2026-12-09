import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {editLocalNodes} from '../editor/local-node-command.js';
import {routeDependencies} from '../core/engineering/route-dependencies.js';
import {recordPositions,replaceFixedRecords} from '../editor/fixed-collection-change.js';
import {routeRecordDelta,applyRouteRecordDelta} from '../core/engineering/route-record-delta.js';
import {routeMetrics} from '../editor/route-metrics.js';
// Deterministic generated workload; analytic oracle independent of implementation.
// Each size/distribution/seed is isolated in its own Node process. No timing gate.
function fixture(count,distribution){
 const routes=[],width=distribution==='long-route'?count:100;
 for(let offset=0;offset<count;offset+=width){
  const n=Math.min(width,count-offset),id='r'+offset,y=offset*10;
  const nodes=Array.from({length:n+1},(_,i)=>({id:'n'+i,x:i*100,y,z:0}));
  const segments=Array.from({length:n},(_,i)=>({id:'s'+i,from:nodes[i].id,to:nodes[i+1].id,kind:'PIPE',orientation:'HORIZONTAL'}));
  routes.push({id,nodes,segments,engineering:[],spec:{size:'150'}});
 }
 return routes;
}
const now=()=>performance.now(),round=n=>Number(n.toFixed(3)),bytes=x=>Buffer.byteLength(JSON.stringify(x));
const stats=a=>({medianMs:round(a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)]),maxMs:round(Math.max(...a))});
function measure(count,distribution,seed){
 const routes=fixture(count,distribution),routeIndex=(seed*7919)%routes.length,route=routes[routeIndex],nodeIndex=1+(seed*3571)%(route.nodes.length-2),node=route.nodes[nodeIndex],dz=seed*10;
 global.gc?.();const before=process.memoryUsage(),captureStart=now();
 const index=recordPositions(routes);routeDependencies(route);
 const captureMs=now()-captureStart,cmd={type:'ROUTE_NODE_MOVE',payload:{routeId:route.id,nodeId:node.id,dz}};
 const compute=[],publication=[],transport=[];let edited,delta,merged;
 for(let i=0;i<5;i++){
  let t=now();edited=editLocalNodes(route,cmd);compute.push(now()-t);
  t=now();delta=routeRecordDelta(route,edited);const decoded=JSON.parse(JSON.stringify(delta));transport.push(now()-t);
  t=now();const received=applyRouteRecordDelta(route,decoded);merged=replaceFixedRecords(routes,[[index.get(route.id),received]]);publication.push(now()-t);
 }
 const after=merged[routeIndex],expected=(route.segments.length-2)*100+2*Math.hypot(100,dz);
 // CF01 identity and station, CF02 independent physical length, CF03 exact
 // sparse receipt; GF01 unaffected references, GF02 inverse replay.
 assert.equal(after.nodes[nodeIndex].z,dz);assert.equal(node.z,0);
 const actual=routeMetrics(after).totalLength;assert.ok(Math.abs(actual-expected)<1e-6);
 assert.equal(delta.records.nodes.upserts.length,1);assert.equal(delta.records.segments.upserts.length,2);
 assert.deepEqual(after.nodes[nodeIndex],edited.nodes[nodeIndex]);
 assert.equal(after.nodes[0],route.nodes[0]);assert.equal(after.segments.at(-1),route.segments.at(-1));
 if(routes.length>1)assert.equal(merged[(routeIndex+1)%routes.length],routes[(routeIndex+1)%routes.length]);
 const inverse=routeRecordDelta(edited,route),restored=applyRouteRecordDelta(edited,inverse);
 assert.equal(restored.nodes[nodeIndex].z,0);assert.equal(routeMetrics(restored).totalLength,route.segments.length*100);
 const end=process.memoryUsage();
 return {segments:count,distribution,seed,routeCount:routes.length,editedRouteSegments:route.segments.length,captureMs:round(captureMs),compute:stats(compute),encodeDecode:stats(transport),publication:stats(publication),routeBytes:bytes(route),deltaBytes:bytes(delta),beforeHeapMiB:round(before.heapUsed/1048576),afterHeapMiB:round(end.heapUsed/1048576),peakRssMiB:round(process.resourceUsage().maxRSS/1024),lengthErrorMm:actual-expected,changedNodes:1,changedSegments:2,falsifiersPassed:5};
}
if(process.argv[2]==='--case'){
 try{console.log('IR_S2_D_BENCH '+JSON.stringify(measure(Number(process.argv[3]),process.argv[4],Number(process.argv[5]))));}
 catch(e){console.error(e);process.exitCode=1;}
}else{
 let passed=0,failed=0;
 for(const distribution of ['long-route','distributed-routes'])for(const count of [1000,10000,50000,100000,500000])for(const seed of [1,2,3]){
  const p=spawnSync(process.execPath,['--expose-gc',fileURLToPath(import.meta.url),'--case',String(count),distribution,String(seed)],{encoding:'utf8'});
  process.stdout.write(p.stdout||'');process.stderr.write(p.stderr||'');
  if(p.status===0)passed++;else{failed++;console.log('IR_S2_D_FAILED '+JSON.stringify({count,distribution,seed,status:p.status,signal:p.signal,error:p.error?.message}));}
 }
 console.log('IR_S2_D_SUMMARY '+JSON.stringify({planned:30,passed,failed}));
 if(failed)process.exitCode=1;
}
