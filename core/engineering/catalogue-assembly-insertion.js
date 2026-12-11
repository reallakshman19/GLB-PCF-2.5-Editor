import {insertTerminalBlind} from './catalogue-terminal-blind.js';
import {flangedAssemblyLayout} from './catalogue-assembly-layout.js';
import {insertPipeAttachment,segmentFrame} from './pipe-attachments.js';
import {inheritElevation} from '../../editor/route-elevation.js';
import {createRouteNode} from '../../editor/route-contract.js';
import {uid} from '../../editor/route-engine-utils.js';
// The route is the existing copy-on-write transaction draft. First calculate
// the entire chain, then reuse the existing physical host-cut/support-remap
// kernel once. The transient cut record is replaced by real part occurrences.
export function insertFlangedAssembly(route,payload,access){
 const f=segmentFrame(route,payload.segmentId,access?.frame);
 if(!f||f.segment.kind&&f.segment.kind!=='PIPE')return {warnings:['Select an actual pipe span for the assembly']};
 const assemblyId=payload.id,stationMm=Number(payload.stationMm),layout=flangedAssemblyLayout({...payload.assembly,assemblyId,stationMm,a:f.a,b:f.b});
 if(!layout.parts.length)return {warnings:layout.warnings};
 const occupied=new Set((route.engineering||[]).map(e=>e.id));
 if(occupied.has(assemblyId)||layout.parts.some(p=>occupied.has(p.payload.id)))throw Error('Assembly occurrence identity already exists');
 const row=payload.assembly.valve??payload.assembly.flange,hostSize=String(f.segment.properties?.size??route.spec?.size??'').trim().toUpperCase();
 const nominal=String(hostSize.startsWith('NPS')?row.nominalNps:row.size).trim().toUpperCase();
 if(hostSize&&nominal&&hostSize.replace(/^(DN|NPS)\s*/,'')!==nominal)return {warnings:['Selected assembly nominal size differs from host; pipe retained']};
 if(payload.assembly.kind==='TERMINAL_BLIND')return insertTerminalBlind(route,payload,f,layout,access);
 const cut=insertPipeAttachment(route,{component:'VALVE',id:assemblyId,segmentId:payload.segmentId,stationMm,length:layout.totalLengthMm},access);
 if(!cut.ports){route.engineering=route.engineering.filter(e=>e!==cut);return {warnings:[cut.warning||'Assembly host cut unresolved',...layout.warnings]};}
 const nodeIds=[cut.ports.runIn];
 for(const p of layout.parts.slice(0,-1)){const v=p.ep2,n=inheritElevation(createRouteNode(uid('assembly-port'),v.x,v.y,v.z),f.a,f.b);route.nodes.splice(Math.max(0,route.nodes.length-1),0,n);nodeIds.push(n.id);}
 nodeIds.push(cut.ports.runOut);
 const records=layout.parts.map((p,i)=>({id:p.payload.id,type:p.payload.component,payload:{...p.payload,routeId:route.id},
  anchor:null,ports:{runIn:nodeIds[i],runOut:nodeIds[i+1]},lastPoint:{x:(p.ep1.x+p.ep2.x)/2,y:(p.ep1.y+p.ep2.y)/2,z:(p.ep1.z+p.ep2.z)/2},
  sourceSegmentId:payload.segmentId,geometryStatus:'SPAN_MATCHED',placement:{mode:'assembly',nominalLengthMm:p.payload.length,installedLengthMm:p.payload.length},
  ...(layout.warnings.some(w=>w.startsWith(p.payload.assemblyRole))?{warning:layout.warnings.filter(w=>w.startsWith(p.payload.assemblyRole)).join('; ')}:{})}));
 route.engineering=route.engineering.filter(e=>e!==cut).concat(records);
 return {records,warnings:layout.warnings};
}
