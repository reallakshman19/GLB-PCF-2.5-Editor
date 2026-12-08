// Two actual browser tabs share IndexedDB, not a simulated storage adapter.
export async function runConcurrentRecovery(context,address){
 const a=await context.newPage(),b=await context.newPage();
 const setup=async page=>{
  await page.goto(address);
  await page.evaluate(async()=>{
   const {EngineeringProjectClient}=await import('/runtime/engineering/project-client.js'),{createRouteEngine}=await import('/editor/route-engine.js');
   const {createRuntimeSettings}=await import('/core/engineering/runtime-settings.js');const settings=createRuntimeSettings();settings.update({recoveryBatchRecords:100});
   const statuses=[],engine=createRouteEngine(),client=new EngineeringProjectClient({settings,onStatus:s=>statuses.push(s)});
   const wait=async predicate=>{const until=performance.now()+20000;while(performance.now()<until){if(predicate())return;await new Promise(r=>setTimeout(r,10));}throw Error('Recovery status timeout '+JSON.stringify(statuses.slice(-5)));};
   window.session={engine,client,statuses,wait};
  });
 };
 try{
  await setup(a);await setup(b);
  const first=await a.evaluate(async()=>{const {engine,client,wait}=window.session,id=engine.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0}],{size:'100'});client.sync(engine.getState());await wait(()=>client.ack===1);return {id,projectId:client.projectId};});
  await b.evaluate(async({projectId})=>{const {engine,client}=window.session,loaded=await client.load(projectId);client.resume(loaded);engine.replaceProject(loaded.project);},first);
  await a.evaluate(async()=>{const {engine,client,wait}=window.session,r=engine.getActiveRoute();await engine.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:r.id,nodeId:r.nodes[1].id,dz:100}}]);client.sync(engine.getState());await wait(()=>client.ack===2);});
  const fork=await b.evaluate(async({projectId})=>{const {engine,client,wait,statuses}=window.session,r=engine.getActiveRoute();await engine.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:r.id,nodeId:r.nodes[1].id,dz:250}}]);client.sync(engine.getState());await wait(()=>client.projectId!==projectId&&client.ack===1);const saved=await client.load(client.projectId);return {forkId:client.projectId,warning:statuses.some(s=>s.recoveryWarning),lineage:saved.recovery.lineage,z:saved.project.model.routes[0].nodes[1].z,history:saved.project.history.undoStack.length};},first);
  const original=await a.evaluate(async({projectId})=>{const saved=await window.session.client.load(projectId);return {z:saved.project.model.routes[0].nodes[1].z,revision:saved.recovery.revision};},first);
  if(original.z!==100||original.revision!==2||fork.z!==250||!fork.warning||fork.lineage.parentProjectId!==first.projectId||fork.lineage.parentRevision!==1||fork.history<1)throw Error('Concurrent recovery lost data '+JSON.stringify({original,fork}));
  const streamed=await a.evaluate(async()=>{const {engine,client,wait}=window.session;client.fork('streamed-recovery');const id='streamed-route',nodes=Array.from({length:251},(_,i)=>({id:'n'+i,x:i*100,y:0,z:0})),segments=Array.from({length:250},(_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'}));engine.replaceProject({model:{routes:[{id,nodes,segments,engineering:[],spec:{size:'100'}}],components:[],guides:[]},selection:{activeRouteId:id,ids:[]}});client.sync(engine.getState());await wait(()=>client.ack===1);const saved=await client.load(client.projectId);if(saved.project.model.routes[0].segments.length!==250||saved.project.model.routes[0].nodes[250].x!==25000)throw Error('Streamed recovery mismatch');return {revision:saved.recovery.revision,nodes:saved.project.model.routes[0].nodes.length,segments:saved.project.model.routes[0].segments.length};});
  return {original,fork,streamed};
 }finally{for(const page of [a,b]){await page.evaluate(()=>{window.session?.client.dispose();window.session?.engine.dispose();}).catch(()=>{});await page.close();}}
}
