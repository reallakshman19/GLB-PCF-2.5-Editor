import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {SolidContactGrid} from '../core/engineering/solid-contact-index.js';
// Deterministic mixed physical-envelope dimensions, not a whole-app model.
// Run separately by scale: node --expose-gc tests/engineering-g03-contact-index-benchmark.mjs 1000000
const sizes=[[6,.168,.168],[.3,.3,.3],[.5,.4,.2],[.2,.2,3],[4,.32,.32]];
function envelope(i){const x=(i%1000)*3,y=(Math.floor(i/1000)%1000)*3,z=Math.floor(i/1000000)*5;const d=sizes[i%5];return [x,y,z,x+d[0],y+d[1],z+d[2]];}
const n=Number(process.argv[2]);assert.ok(Number.isSafeInteger(n)&&n>0,'Specify positive object count');
const grid=new SolidContactGrid(20),t0=performance.now();for(let i=0;i<n;i++)grid.upsert(String(i),envelope(i));const initMs=performance.now()-t0;
const samples=[],counts=[];let falsifiers=0;
for(let k=0;k<100;k++){const i=(k*7919)%n,id=String(i),b=envelope(i);b[1]+=.15;b[4]+=.15;const t=performance.now();grid.upsert(id,b);const result=[...grid.query(b,1e-7)];samples.push(performance.now()-t);counts.push(result.length);
 if(k<5){const exact=[];for(const [other,{bounds:a}] of grid.records){if(a[0]<=b[3]+1e-7&&a[3]>=b[0]-1e-7&&a[1]<=b[4]+1e-7&&a[4]>=b[1]-1e-7&&a[2]<=b[5]+1e-7&&a[5]>=b[2]-1e-7)exact.push(other);}assert.deepEqual(result.sort(),exact.sort());falsifiers++;}
}
const quantile=(v,p)=>v.slice().sort((a,b)=>a-b)[Math.ceil(v.length*p)-1];
global.gc?.();console.log('G03E_CONTACT_INDEX '+JSON.stringify({objects:n,initialIndexMs:+initMs.toFixed(3),localEditQueryP95Ms:+quantile(samples,.95).toFixed(4),maxCandidates:Math.max(...counts),bruteForceMatches:falsifiers,heapMiB:+(process.memoryUsage().heapUsed/1048576).toFixed(1),overflow:grid.overflow.size,cells:grid.cells.size}));
