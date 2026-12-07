// Real Chromium worker benchmark, not a simulated renderer or production data.
// A matched full-route replacement and a compact delta apply the same edit.
export async function runLargeInventoryBenchmark(){
 const {EngineeringInventoryClient}=await import('/runtime/engineering/inventory-client.js');
 const {copyRouteNodes}=await import('/editor/route-copy-on-write.js');
 const results=[];
 for(const size of [50000,100000,500000]){
  const routes=Array.from({length:size/1000},(_,j)=>({id:'route-'+j,spec:{size:'100',odMm:100,wallThicknessMm:5,materialDensityKgM3:7850,fluidDensityKgM3:0,insulationThickness:0},nodes:Array.from({length:1001},(_,i)=>({id:'n'+i,x:i*100,y:j*1000,z:0})),segments:Array.from({length:1000},(_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'}))}));
  const client=new EngineeringInventoryClient(),model={routes,components:[],connections:[]};
  const now=()=>performance.now(),heap=()=>performance.memory?.usedJSHeapSize??null;
  try{
   let t=now(),initial=await client.report(model),initialMs=now()-t;
   if(initial.source!=='worker'||initial.componentCount!==size||initial.quantities.dryMassKg.known!==size)throw Error('Large inventory initial coverage '+size);
   const samples=[];
   let current=routes[0],view=routes;
   for(let i=0;i<4;i++){
    // Alternate ordering while applying precisely equivalent node displacements.
    const mode=i===0||i===3?'full':'delta',next=copyRouteNodes(current,['n500'],n=>({...n,z:n.z===0?50:0}));
    const sent=mode==='full'?structuredClone(next):next;
    view=[sent,...view.slice(1)];t=now();const r=await client.report({...model,routes:view}),ms=now()-t;
    const count=size+(next.nodes[500].z?3:0),expectedLength=size*100+(next.nodes[500].z?2*(Math.hypot(100,50)-100):0);
    if(r.source!=='worker'||r.componentCount!==count||Math.abs(r.pipeLengthMm-expectedLength)>1e-4||r.quantities.dryMassKg.known!==size)throw Error('Large inventory result differs '+size+' '+mode+' '+r.componentCount+' '+r.pipeLengthMm);
    if(mode==='delta'&&r.transport.deltaRoutes!==1||mode==='full'&&r.transport.fullRoutes!==1)throw Error('Benchmark did not exercise requested path');
    samples.push({mode,ms,projected:r.work.projectedComponents-(i?samples.at(-1).cumulative:initial.work.projectedComponents),cumulative:r.work.projectedComponents});current=sent;
   }
   results.push({size,initialMs,initialBatches:initial.transferBatches,samples,heapBytes:heap()});
  }finally{client.dispose();}
 }
 return results;
}
