import {parentPort} from 'node:worker_threads';
import {runOcrRequest} from '../../runtime/cad/ocr-analysis-protocol.js';
parentPort.on('message',({id,request})=>{
 try{parentPort.postMessage({id,result:runOcrRequest(request)});}
 catch(e){parentPort.postMessage({id,error:String(e?.message||e)});}
});
