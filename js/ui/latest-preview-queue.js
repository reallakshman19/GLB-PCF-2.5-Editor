// One real preview at a time. A newer pending request replaces the obsolete
// queued request; the running operation is not interrupted or misrepresented.
export function createLatestPreviewQueue(){
 let pending=null,running=false,generation=0;
 async function pump(){
  if(running||!pending)return;
  running=true;const job=pending;pending=null;
  try{const result=await job.run();if(job.generation===generation)job.success(result);}
  catch(error){if(job.generation===generation)job.failure(error);}
  finally{running=false;void pump();}
 }
 return {submit(run,success,failure){pending={run,success,failure,generation:++generation};void pump();},clear(){generation++;pending=null;}};
}
