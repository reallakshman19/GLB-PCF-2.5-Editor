import {EngineeringDiagnostics} from '../../core/engineering/network-diagnostics.js';
const diagnostics=new EngineeringDiagnostics();
let revision=0,tail=Promise.resolve();
self.onmessage=({data:m})=>{
 const run=async()=>{try{
  if(m.baseRevision!==revision)throw Error('Diagnostics revision mismatch');
  for(const id of m.removed)diagnostics.removeRoute(id);
  for(const r of m.routes)diagnostics.updateRoute(r);
  if(m.inline!==undefined)diagnostics.updateInline(m.inline);
  if(m.connections!==undefined)diagnostics.updateConnections(m.connections);
  const result=await diagnostics.result({yieldControl:()=>new Promise(r=>setTimeout(r,0))});
  revision=m.revision;self.postMessage({id:m.id,revision,result});
 }catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}};
 tail=tail.then(run,run);
};
