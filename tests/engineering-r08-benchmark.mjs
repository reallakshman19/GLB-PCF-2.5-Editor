import {performance} from 'node:perf_hooks';
import {prepareRouteCommand} from '../editor/scoped-route-command.js';
import {routeRecordDelta} from '../core/engineering/route-record-delta.js';
import {projectImmutableRoute} from '../editor/immutable-route-projection.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
const measure=(fn,n=5)=>{const times=[];for(let i=0;i<n;i++){const t=performance.now();fn();times.push(performance.now()-t);}return Number(median(times).toFixed(3));};
for(const n of [1000,10000,50000]){
 const route={id:'r',spec:{size:'150',schedule:'40'},nodes:Array.from({length:n+1},(_,i)=>({id:'n'+i,x:i*100,y:0,z:0})),segments:Array.from({length:n},(_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE',orientation:'HORIZONTAL'}))};
 const command={type:'ROUTE_NODE_MOVE',payload:{routeId:'r',nodeId:'n'+Math.floor(n/2),dx:0,dy:0,dz:100}};
 const run=r=>prepareRouteCommand({id:'r',original:r,commands:[command]}).route;
 run(route);run(structuredClone(route));
 const local=measure(()=>run(route)),cloneThenEdit=measure(()=>run(structuredClone(route)));
 const edited=run(route),delta=routeRecordDelta(route,edited);
 const fullBytes=Buffer.byteLength(JSON.stringify(edited)),deltaBytes=Buffer.byteLength(JSON.stringify(delta));
 const first=projectImmutableRoute(route);
 // Compare full recomputation against a changed immutable route with a warmed
 // dependency cache. Create new route each sample; never time a whole-route hit.
 const cold=measure(()=>routeModelToComponents([run(route)]),3);
 const warm=measure(()=>projectImmutableRoute(run(route)),3);
 const reused=projectImmutableRoute(edited).filter((c,i)=>c===first[i]).length;
 console.log('R08_BENCH '+JSON.stringify({segments:n,localEditMs:local,cloneThenEditMs:cloneThenEdit,fullProjectionWithEditMs:cold,cachedProjectionWithEditMs:warm,fullBytes,deltaBytes,reusedPipeRecords:reused}));
}
