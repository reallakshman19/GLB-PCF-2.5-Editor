import {Worker} from 'node:worker_threads';
export function liveWorker(module='../runtime/engineering/live-authority-worker.js'){
 const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL(module,import.meta.url).href}});
 const a={postMessage:(m,transfer)=>w.postMessage(m,transfer),terminate:()=>w.terminate()};w.on('message',data=>a.onmessage?.({data}));w.on('error',e=>a.onerror?.(e));return a;
}
