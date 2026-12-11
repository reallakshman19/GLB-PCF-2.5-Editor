import {removePipeAttachment,resolvePipeAttachment,segmentFrame} from './pipe-attachments.js';
import {routeDependencies} from './route-dependencies.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const fixed=x=>x?.fixed||x?.locked||x?.payload?.fixed||x?.payload?.locked;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Follow actual shared port IDs; array order and assembly role labels are not topology.
export function assemblyChain(route,id){
 const rows=(route.engineering||[]).filter(e=>e.payload?.assemblyId===id);
 if(!rows.length)return null;
 const byIn=new Map(rows.map(e=>[e.ports?.runIn,e])),outs=new Set(rows.map(e=>e.ports?.runOut).filter(Boolean)),starts=rows.filter(e=>!outs.has(e.ports?.runIn));
 if(byIn.size!==rows.length||starts.length!==1||rows.some(e=>!e.ports?.runIn||e.ports.branch))return null;
 const chain=[],seen=new Set();let e=starts[0];
 while(e&&!seen.has(e.id)){chain.push(e);seen.add(e.id);e=byIn.get(e.ports.runOut);}
 if(chain.length!==rows.length||e)return null;
 const end=chain.at(-1),terminal=end.closure?.kind==='ASSEMBLY_BLIND';
 if(!end.ports.runOut&&!terminal||chain.slice(0,-1).some(e=>e.closure))return null;
 return {rows:chain,inlet:chain[0].ports.runIn,outlet:end.ports.runOut,terminal,ports:new Set(chain.flatMap(e=>Object.values(e.ports)))};
}
export function removeCatalogueAssembly(route,assemblyId,payload){
 const group=assemblyChain(route,assemblyId),warn=message=>({route,warnings:[message+'; original assembly retained']});
 if(!group)return warn('Assembly topology unresolved');
 const {rows,inlet,outlet,terminal,ports}=group,ids=new Set(rows.map(e=>e.id)),idx=routeDependencies(route),protectedPorts=new Set(payload.protectedPorts||[]);
 if(rows.some(fixed))return warn('Fixed assembly member retained');
 const others=(route.engineering||[]).filter(e=>!ids.has(e.id)),used=new Set([...route.segments.flatMap(s=>[s.from,s.to]),...others.flatMap(e=>Object.values(e.ports||{})),...protectedPorts]);
 const open=()=>({...route,engineering:others,nodes:route.nodes.filter(n=>!ports.has(n.id)||used.has(n.id)||fixed(n))});
 if(!payload.heal)return {route:open(),warnings:['Entire assembly removed; existing pipe ends retained']};
 const fail=message=>payload.removeOnHealFailure?{route:open(),warnings:[message+'; assembly removed with original pipe ends retained']}:warn(message);
 if(payload.hasUnboundRouteComponents||[...ports].some(n=>protectedPorts.has(n)||fixed(route.nodes[idx.nodes.get(n)])||(idx.byNode.get(n)||[]).some(e=>!ids.has(e))))return fail('External or fixed assembly port cannot be moved or healed');
 const left=route.segments.filter(s=>s.to===inlet),right=outlet?route.segments.filter(s=>s.from===outlet):[];
 const incident=route.segments.filter(s=>ports.has(s.from)||ports.has(s.to));
 if(left.length!==1||incident.length!==(terminal?1:2)||!terminal&&right.length!==1||incident.some(s=>fixed(s)||s.kind&&s.kind!=='PIPE'))return fail('Assembly is not bounded by compatible straight pipe');
 if(terminal){
  const s=left[0],frame=segmentFrame(route,s.id),closure=resolvePipeAttachment(route,rows.at(-1)),end=closure.ep2;
  if(!frame||!end||closure.warning)return fail('Terminal back face unresolved');
  const v={x:end.x-frame.b.x,y:end.y-frame.b.y,z:end.z-frame.b.z},along=v.x*frame.axis.x+v.y*frame.axis.y+v.z*frame.axis.z;
  if(!(along>0)||Math.hypot(v.x-along*frame.axis.x,v.y-along*frame.axis.y,v.z-along*frame.axis.z)>1e-6)return fail('Terminal back face is not collinear');
  const next=open(),L=frame.length+along;
  next.nodes=next.nodes.map(n=>n.id===inlet?{...n,x:end.x,y:end.y,z:end.z}:n);
  next.engineering=next.engineering.map(e=>e.anchor?.segmentId===s.id?{...e,anchor:{...e.anchor,fraction:e.anchor.fraction*frame.length/L}}:e);
  return {route:next,warnings:['Terminal assembly removed; pipe extended to original blind back face']};
 }
 if(!same(effectivePipeSpecification(route,left[0]),effectivePipeSpecification(route,right[0])))return fail('Pipe dimensions differ across assembly');
 // Reuse exact existing straight-pipe healing and support station remapping.
 const bridge={id:rows[0].id,type:'VALVE',ports:{runIn:inlet,runOut:outlet}};
 const next={...route,nodes:route.nodes.slice(),segments:route.segments.slice(),engineering:[...others.map(e=>({...e,anchor:e.anchor?{...e.anchor}:e.anchor})),bridge]};
 if(!removePipeAttachment(next,bridge.id,{heal:true}))return fail('Assembly pipe alignment or source properties differ');
 const keep=new Set([...next.segments.flatMap(s=>[s.from,s.to]),...next.engineering.flatMap(e=>Object.values(e.ports||{}))]);
 next.nodes=next.nodes.filter(n=>!ports.has(n.id)||keep.has(n.id));
 return {route:next,warnings:['Entire assembly removed; straight pipe healed']};
}
