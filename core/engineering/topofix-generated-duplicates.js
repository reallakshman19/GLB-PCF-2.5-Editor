// A staged generated PIPE may duplicate a complete finite instrument.
 // This is a provenance repair, not a large-gap snap or short-element drop.
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite),same=(a,b)=>finite(a)&&finite(b)&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=1e-6,key=r=>JSON.stringify([r.routeId,r.nodeId]);
const physical=new Set(['INSTRUMENT','VALVE','FLANGE','GASKET','REDUCER','ELBOW','BEND','TEE','OLET']);
export function inspectGeneratedDuplicates(model,p){
 const source=model.uxmlSource?.graph,inv=source?.document?.sjsonInventory;if(!inv)return [];
 const rows=new Map(inv.rows.map(r=>[r.id,r])),owners=new Map([...p.byId.values()].map(o=>[o.sourceId,o])),routes=new Map(model.routes.map(r=>[r.id,r])),removed=new Set((source.document.topofixRemovals||[]).map(x=>x.sourceId)),result=[];
 const attrs=id=>source.components[id]?.rawAttributes?.attributes||{},role=(o,r)=>o?.ports.find(p=>p.role===r);
 const refsByNode=new Map();for(const port of p.ports.values()){if(!refsByNode.has(port.node))refsByNode.set(port.node,[]);refsByNode.get(port.node).push(port);}
 for(const b of inv.branches){
  const order=b.ordered.filter(id=>rows.get(id)?.type!=='SUPPORT'&&!removed.has(id));
  for(let i=0;i<order.length;i++){
   const id=order[i],raw=attrs(id),o=owners.get(id);if(o?.type!=='PIPE'||String(raw.AUTO_GENERATED_PIPE)!=='true')continue;
   const matches=[order[i-1],order[i+1]].filter(peer=>{const c=owners.get(peer),a=attrs(peer);return physical.has(c?.type)&&same(raw.APOS,a.APOS)&&same(raw.LPOS,a.LPOS)&&!same(raw.APOS,raw.LPOS);});
   if(matches.length!==1)continue;
   const retained=owners.get(matches[0]),a=role(o,'EP1'),z=role(o,'EP2'),pa=role(retained,'EP1'),pz=role(retained,'EP2'),route=routes.get(a?.ref.routeId);
   const lengthMm=Math.hypot(raw.LPOS.x-raw.APOS.x,raw.LPOS.y-raw.APOS.y,raw.LPOS.z-raw.APOS.z);
   let reason=null;
   if(!a||!z||!pa||!pz||a.ref.routeId!==z.ref.routeId||!route||route.nodes.length!==2||route.segments.length!==1||route.engineering?.length)reason='Generated route no longer has a complete independent span';
   else if(!same(a.point,pa.point)||!same(z.point,pz.point)||!same(a.point,raw.APOS)||!same(z.point,raw.LPOS))reason='Live or source geometry changed; inspect manually';
   else if(route.nodes.some(n=>n.fixed||n.locked)||route.segments.some(s=>s.fixed||s.locked)||a.closed||z.closed)reason='Protected generated route';
   else if(!a.od||!z.od||!pa.od||!pz.od||Math.abs(a.od-pa.od)>.5||Math.abs(z.od-pz.od)>.5)reason='Source mating diameter mismatch or unavailable';
   else if([a,z,pa,pz].some(q=>(refsByNode.get(q.node)||[]).length!==1))reason='Shared physical port identity; review';
   else if((model.components||[]).some(c=>Object.values(c.metadata?.portRefs||{}).some(ref=>ref.routeId===route.id)))reason='Bound fitting ownership must be retained';
   const supportIds=(inv.supportStations?.observations||[]).filter(s=>s.candidates?.some(c=>c.componentId===id)).map(s=>s.id);
   result.push({id,ownerId:o.id,retainedId:retained.id,retainedSourceId:retained.sourceId,routeId:route?.id,branchId:b.id,lengthMm,supportIds,eligible:!reason,reason,ports:[a,z].filter(Boolean).map(q=>q.key),retainedPorts:[pa,pz].filter(Boolean).map(q=>q.key)});
  }
 }
 return result;
}
export function prepareGeneratedDuplicate(capture,p){
 const {command,originals,components,connections,uxmlSource}=capture,model={routes:originals,components,connections,uxmlSource},fail=reason=>({kind:'network',routes:[],components:[],connections,warnings:[reason+'; original generated pipe retained']});
 const row=inspectGeneratedDuplicates(model,p).find(x=>x.id===command.sourceId);
 if(!row?.eligible||row.retainedSourceId!==command.retainedSourceId)return fail(row?.reason||'Duplicate source witness changed');
 const raw=uxmlSource.graph.components[row.id],portMap=new Map(row.ports.map((k,i)=>[p.ports.get(k).node,p.ports.get(row.retainedPorts[i]).ref]));
 const incident=connections.filter(l=>l.a.routeId===row.routeId||l.b.routeId===row.routeId),next=[],used=new Set(),nodePoints=new Map(originals.flatMap(r=>r.nodes.map(n=>[key({routeId:r.id,nodeId:n.id}),n])));
 for(const l of connections){
  const a=portMap.get(key(l.a))||l.a,b=portMap.get(key(l.b))||l.b;
  if(a.routeId===row.routeId||b.routeId===row.routeId||key(a)===key(b))return fail('Duplicate has a nontransferable link');
  const k=JSON.stringify([key(a),key(b)].sort());if(used.has(k))continue;used.add(k);
  if(a!==l.a||b!==l.b){if(!same(nodePoints.get(key(a)),nodePoints.get(key(b))))return fail('Transferred source interface does not coincide');next.push({...l,a:{...a},b:{...b},gapAtLink:0,topofix:{policy:'EXACT_GENERATED_DUPLICATE',removedSourceId:row.id,retainedSourceId:row.retainedSourceId}});}
  else next.push(l);
 }
 // Replacing one redundant record must not create competing physical contacts.
 for(const ref of portMap.values()){const count=next.filter(l=>key(l.a)===key(ref)||key(l.b)===key(ref)).length;if(count>1)return fail('Retained instrument port has competing connections');}
 const graph=uxmlSource.graph,inventory=graph.document.sjsonInventory,receipt={sourceId:row.id,ownerId:row.ownerId,type:'PIPE',lengthMm:row.lengthMm,authority:'EXACT_GENERATED_DUPLICATE',retainedSourceId:row.retainedSourceId,component:raw,anchors:raw.anchorIds.map(id=>graph.anchors[id]),links:graph.topologyLinks.filter(l=>l.anchorIds.some(id=>raw.anchorIds.includes(id))),transferredConnections:incident,supportIds:row.supportIds};
 // Keep all support occurrences/coordinates. An advisory candidate is not a
 // structural host constraint; record the displaced candidate explicitly.
 const observations=(inventory.supportStations?.observations||[]).map(o=>row.supportIds.includes(o.id)?{...o,candidates:o.candidates.filter(c=>c.componentId!==row.id),historicalCandidates:[...(o.historicalCandidates||[]),...o.candidates.filter(c=>c.componentId===row.id)],status:o.candidates.filter(c=>c.componentId!==row.id).length===1?'unique-geometric-candidate':o.candidates.filter(c=>c.componentId!==row.id).length?'ambiguous':'no-exact-pipe-host'}:o);
 const nextSource={...uxmlSource,graph:{...graph,document:{...graph.document,topofixRemovals:[...(graph.document.topofixRemovals||[]),receipt],sjsonInventory:{...inventory,supportStations:{...inventory.supportStations,observations}}}}};
 return {kind:'network',routes:[],components:[],connections:next,removedRouteIds:[row.routeId],removedComponentIds:[],uxmlSource:nextSource,warnings:[],topofixRemoval:receipt};
}
