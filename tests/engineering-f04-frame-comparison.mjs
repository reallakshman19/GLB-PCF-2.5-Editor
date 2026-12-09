// Same scene, same camera, same physical records, alternating display
// representations. Measurements are advisory software-WebGL observations,
// not latency gates. Include GPU completion separately from submission.
export async function compareOverviewFrames(renderer,frame,{repeats=3,frames=10}={}){
 const batches=renderer._pipeBatches,overview=batches.overview,gl=renderer._renderer.getContext(),original=overview.compact,rows=[];
 const summarize=a=>{const s=[...a].sort((a,b)=>a-b);return {samples:s.length,median:s.length%2?s[s.length>>1]:(s[s.length/2-1]+s[s.length/2])/2,p95:s[Math.ceil(.95*s.length)-1],max:s.at(-1)};};
 const frozen=renderer._camera.matrixWorld.elements.slice(),projection=renderer._camera.projectionMatrix.elements.slice(),{Vector3}=await import('three'),sample=[];
 for(const e of batches.entries.values()){const g=e.comp.geometry,p=g.ep1,q=g.ep2;sample.push(new Vector3((p.y+q.y)*.0005,(p.z+q.z)*.0005,(p.x+q.x)*.0005).project(renderer._camera));if(sample.length===3)break;}
 try{
  for(let repeat=0;repeat<repeats;repeat++)for(const compact of repeat%2?[true,false]:[false,true]){
   const t=performance.now();overview.setCompact(compact);const switchMs=performance.now()-t;
   renderer.renderNow();gl.finish();await frame();
   const cpu=[],drain=[],lod=[],submit=[],pick=[],hits=[];
   for(let i=0;i<frames;i++){
    const start=performance.now();renderer.renderNow();const timing=renderer._lastFrameProfile;cpu.push(timing.totalCpuMs);lod.push(timing.lodMs);submit.push(timing.webglSubmissionMs);gl.finish();drain.push(performance.now()-start);
    const q=sample[i%sample.length],at=performance.now(),hit=renderer.pick(q.x,q.y);pick.push(performance.now()-at);hits.push(hit?.comp?.id??null);await frame();
   }
   rows.push({repeat,compact,switchMs,sourceSegments:overview.stats.sourceSegments,renderedSegments:overview.stats.renderedSegments,bufferBytes:overview.stats.allocatedBytes,drawCalls:renderer._renderer.info.render.calls,cpu,drain,lod,submit,pick,hits});
  }
  const stableCamera=frozen.every((v,i)=>Math.abs(v-renderer._camera.matrixWorld.elements[i])<=1e-8*Math.max(1,Math.abs(v)))&&projection.every((v,i)=>Math.abs(v-renderer._camera.projectionMatrix.elements[i])<=1e-8*Math.max(1,Math.abs(v)));
  const groups=[false,true].map(compact=>{const r=rows.filter(v=>v.compact===compact),first=r[0];return {compact,sourceSegments:first.sourceSegments,renderedSegments:first.renderedSegments,bufferBytes:first.bufferBytes,drawCalls:first.drawCalls,switchMs:r.map(v=>v.switchMs),cpu:summarize(r.flatMap(v=>v.cpu)),gpuCompletion:summarize(r.flatMap(v=>v.drain)),lod:summarize(r.flatMap(v=>v.lod)),submission:summarize(r.flatMap(v=>v.submit)),pick:summarize(r.flatMap(v=>v.pick)),pickedIds:r.flatMap(v=>v.hits)};});
  if(!stableCamera||groups.some(g=>g.sourceSegments!==batches.size)||groups[1].renderedSegments>groups[0].renderedSegments||JSON.stringify(groups[0].pickedIds)!==JSON.stringify(groups[1].pickedIds)||!groups[0].pickedIds.some(Boolean))throw Error('Controlled overview comparison lost physical/pick parity '+JSON.stringify(groups));
  return {stableCamera,groups};
 }finally{overview.setCompact(original);renderer.renderNow();}
}
