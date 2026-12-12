// Shared test helper, using the real imported source route model. Select an
// admissible source-derived endpoint extension; no dummy geometry or pipe spec.
export async function findAsimEndpointEdit(engine,components,excluded=[]){
 const before=engine.getState().model,attempts=[];
 const connected=new Set((before.connections||[]).flatMap(c=>[c.a,c.b]).filter(Boolean).map(p=>p.routeId+'|'+p.nodeId));
 const candidates=[];
 for(const c of components){const a=c.attributes||{},r=before.routes.find(r=>r.id===a.ROUTE_ID),s=r?.segments.find(s=>s.id===a.SEGMENT_ID);if(c.type!=='PIPE'||!s||excluded.includes(JSON.stringify([r.id,s.id])))continue;
  const start=r.nodes.find(n=>n.id===s.from),end=r.nodes.find(n=>n.id===s.to);if(!start||!end)continue;
  const d={x:end.x-start.x,y:end.y-start.y,z:end.z-start.z},length=Math.hypot(d.x,d.y,d.z);if(length<250)continue;
  for(const [index,n,sign] of [[1,end,1],[0,start,-1]]){const point=Object.fromEntries(['x','y','z'].map(k=>[k,n[k]+sign*25*d[k]/length]));candidates.push({id:c.id,routeId:r.id,segmentId:s.id,sourceSpanKey:JSON.stringify([r.id,s.id]),nodeId:n.id,index,point,original:{x:n.x,y:n.y,z:n.z},connected:connected.has(r.id+'|'+n.id),length});}
 }
 candidates.sort((a,b)=>Number(b.connected)-Number(a.connected)||b.length-a.length);
 for(const c of candidates){const cmd={type:'fitSpan',routeId:c.routeId,segmentId:c.segmentId,operation:'endpoint',nodeId:c.nodeId,point:c.point};
  try{const preview=await engine.previewNetwork(cmd),node=preview.routes.find(r=>r.id===c.routeId)?.nodes.find(n=>n.id===c.nodeId);
   const exact=node&&Math.hypot(node.x-c.point.x,node.y-c.point.y,node.z-c.point.z)<1e-6;
   attempts.push({id:c.id,nodeId:c.nodeId,connected:c.connected,exact:Boolean(exact),warnings:preview.warnings||[]});
   if(engine.getState().model!==before)throw Error('ASIM preview mutated source');
   if(exact)return {...c,command:cmd,changedRoutes:preview.routes.length,attempts};
  }catch(e){attempts.push({id:c.id,nodeId:c.nodeId,error:e.message});}
 }
 return {attempts};
}
