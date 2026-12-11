import {replaceBoundAssembly} from './bound-assembly-replacement.js';
import {assemblyChain,removeCatalogueAssembly} from './catalogue-assembly-removal.js';
import {insertFlangedAssembly} from './catalogue-assembly-insertion.js';
import {resolvePipeAttachment,segmentFrame} from './pipe-attachments.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export function replaceCatalogueAssembly(route,payload){
 const selected=route.engineering?.find(e=>e.id===payload.id),id=selected?.payload?.assemblyId,group=id&&assemblyChain(route,id),fail=message=>({route,warnings:[message+'; original assembly retained']});
 if(!group||!payload.assembly)return fail('Select a complete catalogue assembly and exact replacement sources');
 const terminal=payload.assembly.kind==='TERMINAL_BLIND';
 if(group.terminal!==terminal)return fail('Choose a replacement with the same terminal topology, or explicitly remove and re-author');
 const left=route.segments.find(s=>s.to===group.inlet),right=group.outlet&&route.segments.find(s=>s.from===group.outlet),a=routeNode(route,group.inlet),b=group.terminal?resolvePipeAttachment(route,group.rows.at(-1)).ep2:routeNode(route,group.outlet);
 if(!left||!a||!b||!terminal&&!right)return fail('Assembly boundary unresolved');
 const index0=routeDependencies(route),referenced=[...group.ports].some(n=>(payload.protectedPorts||[]).includes(n)||routeNode(route,n,index0)?.fixed||routeNode(route,n,index0)?.locked||(index0.byNode.get(n)||[]).some(x=>!group.rows.some(e=>e.id===x)));
 if(referenced)return replaceBoundAssembly(route,group,payload);
 const centre={x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2};
 const healed=removeCatalogueAssembly(route,id,{...payload,heal:true,removeOnHealFailure:false});
 if(healed.route===route)return healed;
 const host=healed.route.segments.find(s=>s.from===left.from&&(terminal?s.id===left.id:s.to===right.to));
 if(!host)return fail('Replacement host could not be identified');
 const draft=structuredClone(healed.route),index=routeDependencies(healed.route),get=(kind,k)=>draft[kind]?.[(kind==='nodes'?index.nodes:kind==='segments'?index.segments:index.attachments).get(k)],access={index,get,frame:{nodes:{get:k=>get('nodes',k)},segments:{get:k=>get('segments',k)}}},frame=segmentFrame(draft,host.id,access.frame);
 const result=insertFlangedAssembly(draft,{...payload,id,segmentId:host.id,stationMm:distance(frame.a,centre)},access);
 if(!result.records?.length)return fail(result.warnings?.join('; ')||'Replacement does not fit');
 return {route:draft,warnings:['Assembly replaced atomically; original group identity retained',...result.warnings]};
}
