import {parentPort,workerData} from 'node:worker_threads';
globalThis.self={postMessage:data=>parentPort.postMessage(data)};
await import(workerData.module);
parentPort.on('message',data=>globalThis.self.onmessage({data}));
