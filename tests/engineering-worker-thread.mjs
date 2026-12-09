import {parentPort,workerData} from 'node:worker_threads';
globalThis.self={postMessage:(data,transfer)=>parentPort.postMessage(data,transfer)};
await import(workerData.module);
parentPort.on('message',data=>globalThis.self.onmessage({data}));
