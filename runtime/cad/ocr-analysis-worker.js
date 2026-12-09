import {unpackOcrRequest,packOcrResult} from './ocr-wire.js';
import {runOcrRequest} from './ocr-analysis-protocol.js';
self.onmessage=({data:{id,request}})=>{
 try{const packet=packOcrResult(runOcrRequest(unpackOcrRequest(request)));self.postMessage({id,result:packet.value},packet.transfer);}
 catch(error){self.postMessage({id,error:String(error?.message||error)});}
};
