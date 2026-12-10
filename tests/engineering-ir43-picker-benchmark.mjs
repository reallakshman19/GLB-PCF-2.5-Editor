import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {createScenePicker,scenePickCandidates} from '../js/ui/designer-scene-overview.js';
for(const count of [10000,50000,100000]){
 const items=Array.from({length:count},(_,i)=>{const x=i%500,y=Math.floor(i/500);return {row:{routeId:'R'+Math.floor(i/500),componentId:String(i)},points:[[x,y],[x+.8,y+.3]]};});
 const start=performance.now(),pick=createScenePicker(items),buildMs=performance.now()-start,linear=[],indexed=[];
 for(let i=0;i<120;i++){const x=(i*37)%500,y=(i*17)%Math.ceil(count/500),r=.8;let t=performance.now();const a=scenePickCandidates(items,x,y,r);linear.push(performance.now()-t);t=performance.now();const b=pick(x,y,r);indexed.push(performance.now()-t);assert.deepEqual(b,a);}
 const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
 console.log('IR43_PICK '+JSON.stringify({count,queries:120,buildMs,linearMedianMs:median(linear),indexedMedianMs:median(indexed),parity:true,heapUsed:process.memoryUsage().heapUsed}));
}
