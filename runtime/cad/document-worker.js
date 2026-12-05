import {DirectSessionTransport} from './session-transport.js';
import {decodeCommand} from './session-command-codec.js';
import {EnvelopeType,createErrorEnvelope,SessionErrorCode} from './session-envelope.js';
const host=new DirectSessionTransport();
// Do not transfer authority-owned arrays: only the defensive Save output is transferable.
host.onMessage(response=>{
 const cs=response.data?.changeSet;if(cs)response={...response,data:{...response.data,changeSet:{...cs,affectedIds:cs.affectedIds}}};
 const bytes=response.type===EnvelopeType.SAVE_RESPONSE?response.data?.bytes:null;
 self.postMessage(response,bytes instanceof Uint8Array?[bytes.buffer]:[]);
});
self.addEventListener('message',event=>{
 const request=event.data;
 try{
  if(request.type===EnvelopeType.COMMAND_REQUEST)request.payload.command=decodeCommand(request.payload.command);
  host.send(request);
 }catch(err){self.postMessage(createErrorEnvelope({requestId:request?.requestId||'unknown',documentId:request?.documentId,code:SessionErrorCode.EXECUTION_FAILED,message:err.message}));}
});
