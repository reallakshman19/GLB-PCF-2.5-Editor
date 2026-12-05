import {DocumentSessionClient} from './document-session-client.js';
import {WorkerSessionTransport,DirectSessionTransport} from './session-transport.js';
/** Select a real browser worker when available; callers can explicitly request direct mode.
 * Startup fallback does not replay mutations or replace a live authority after a crash.
 */
export function createDocumentClient(options={}){
 if(options.worker!==false&&typeof Worker!=='undefined'){
  try{return new DocumentSessionClient({...options,transport:new WorkerSessionTransport(new Worker(new URL('./document-worker.js',import.meta.url),{type:'module'}))});}
  catch{/* direct startup fallback */}
 }
 return new DocumentSessionClient({...options,transport:new DirectSessionTransport(options)});
}
