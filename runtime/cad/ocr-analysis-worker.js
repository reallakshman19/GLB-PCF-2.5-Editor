import {runOcrRequest} from './ocr-analysis-protocol.js';
self.onmessage=({data:{id,request}})=>{
 try{self.postMessage({id,result:runOcrRequest(request)});}
 catch(error){self.postMessage({id,error:String(error?.message||error)});}
};
