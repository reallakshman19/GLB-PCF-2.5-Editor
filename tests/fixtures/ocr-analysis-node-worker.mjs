import {unpackOcrRequest,packOcrResult} from '../../runtime/cad/ocr-wire.js';
import {parentPort} from 'node:worker_threads';
import {runOcrTransportRequest} from '../../runtime/cad/ocr-analysis-protocol.js';
parentPort.on('message',({id,request})=>{
 try{const packet=packOcrResult(runOcrTransportRequest(unpackOcrRequest(request)));parentPort.postMessage({id,result:packet.value},packet.transfer);}
 catch(e){parentPort.postMessage({id,error:String(e?.message||e)});}
});
