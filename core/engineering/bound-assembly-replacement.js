import {flangedAssemblyLayout} from './catalogue-assembly-layout.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {resolvePipeAttachment,segmentFrame} from './pipe-attachments.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {uid} from '../../editor/route-engine-utils.js';
const eps=1e-6,sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),add=(a,b,s)=>({x:a.x+b.x*s,y:a.y+b.y*s,z:a.z+b.z*s}),mag=a=>Math.hypot(a.x,a.y,a.z),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const fixed=e=>!!(e?.fixed||e?.locked||e?.payload?.fixed||e?.payload?.locked);
export function replaceBoundAssembly(route,group,payload){
 const fail=reason=>({route,warnings:[reason+'; original assembly retained']}),idx=routeDependencies(route),ids=new Set(group.rows.map(e=>e.id)),pinned=new Set(payload.protectedPorts||[]),id=group.rows[0].payload.assemblyId;
 if(group.rows.some(fixed)||payload.hasUnboundRouteComponents)return fail('Fixed constituent or unbound external geometry');
 for(const n of group.ports)if(fixed(routeNode(route,n,idx))||(idx.byNode.get(n)||[]).some(e=>!ids.has(e))||(n!==group.inlet&&n!==group.outlet&&(idx.incident.get(n)||[]).length))pinned.add(n);
 const a=routeNode(route,group.inlet,idx),b=group.terminal?resolvePipeAttachment(route,group.rows.at(-1)).ep2:routeNode(route,group.outlet,idx),left=route.segments.find(s=>s.to===group.inlet),right=group.outlet&&route.segments.find(s=>s.from===group.outlet);
 if(!a||!b||!left||!group.terminal&&!right)return fail('Assembly boundary unresolved');
 const l=segmentFrame(route,left.id),r=right&&segmentFrame(route,right.id),L=mag(sub(b,a));if(!l||!(L>eps)||!group.terminal&&!r)return fail('Adjacent pipe span unresolved');
 const axis=add({x:0,y:0,z:0},sub(b,a),1/L);if(dot(axis,l.axis)<1-1e-8||r&&dot(axis,r.axis)<1-1e-8)return fail('Non-collinear assembly boundary');
 const hostA=l.a,hostB=group.terminal?b:r.b,s0=dot(sub(a,hostA),axis),s1=s0+L;
 const selected=payload.assembly.valve??payload.assembly.flange,nom=String(selected?.size??'');
 for(const s of [left,right].filter(Boolean)){const spec=effectivePipeSpecification(route,s),size=String(spec.size??'').trim().replace(/^DN\s*/i,'');if(size&&nom&&size!==nom)return fail('Replacement nominal size differs from host');}
 const args={...payload.assembly,assemblyId:id,a:hostA,b:hostB,stationMm:(s0+s1)/2},initial=flangedAssemblyLayout(args),target=initial.totalLengthMm;if(!(target>0))return fail(initial.warnings.join('; '));
 let station=(s0+s1)/2;
 if(!group.terminal){if(pinned.has(group.inlet)&&pinned.has(group.outlet)&&Math.abs(target-L)>eps)return fail('Both connected faces fixed; installed length differs');if(pinned.has(group.inlet))station=s0+target/2;else if(pinned.has(group.outlet))station=s1-target/2;}
 const layout=flangedAssemblyLayout({...args,stationMm:station});if(!layout.parts.length)return fail(layout.warnings.join('; '));
 const oldPorts=group.rows.map(e=>e.ports.runIn);if(!group.terminal)oldPorts.push(group.outlet);
 const count=layout.parts.length+(group.terminal?0:1),interior=oldPorts.filter(n=>n!==group.inlet&&n!==group.outlet);
 if(count!==oldPorts.length&&interior.some(n=>pinned.has(n)||(idx.incident.get(n)||[]).length))return fail('Referenced internal port cannot be remapped');
 const newPorts=count===oldPorts.length?oldPorts:[group.inlet,...Array.from({length:count-(group.terminal?1:2)},()=>uid('assembly-port')),...(group.terminal?[]:[group.outlet])],positions=new Map(layout.parts.map((part,i)=>[newPorts[i],part.ep1]));if(!group.terminal)positions.set(group.outlet,layout.parts.at(-1).ep2);
 for(const n of oldPorts){const prior=routeNode(route,n,idx),next=positions.get(n);if(pinned.has(n)&&(!next||mag(sub(next,prior))>eps))return fail('Referenced port '+n+' would move');if(next&&mag(sub(next,prior))<=eps)positions.set(n,prior);}
 const nodeMap=new Map(route.nodes.map(n=>[n.id,n])),removed=new Set(oldPorts.filter(n=>!positions.has(n))),nodes=route.nodes.filter(n=>!removed.has(n.id)).map(n=>positions.has(n.id)?{...n,...positions.get(n.id)}:n);
 for(const [n,pos] of positions)if(!nodeMap.has(n))nodes.push({...a,...pos,id:n});
 const others=route.engineering.filter(e=>!ids.has(e.id));
 for(const [i,e] of others.entries()){const frame=e.anchor?.segmentId===left.id?l:right&&e.anchor?.segmentId===right.id?r:null;if(!frame)continue;const nextA=positions.get(frame.a.id)||frame.a,nextB=positions.get(frame.b.id)||frame.b,span=dot(sub(nextB,nextA),axis),point=add(frame.a,frame.axis,e.anchor.fraction*frame.length),offset=dot(sub(point,nextA),axis);if(!(span>eps)||offset< -eps||offset>span+eps)return fail('Existing attachment would lie outside replacement pipe');others[i]={...e,anchor:{...e.anchor,fraction:Math.max(0,Math.min(1,offset/span))}};}
 for(const s of [left,right].filter(Boolean))if(fixed(s)&&[s.from,s.to].some(n=>positions.has(n)&&mag(sub(positions.get(n),routeNode(route,n)))>eps))return fail('Protected pipe span would change');
 const records=layout.parts.map((part,i)=>{const terminal=group.terminal&&i===layout.parts.length-1,old=group.rows.find(e=>e.id===part.payload.id),p={...part.payload,routeId:route.id};return {...(old?{sourceSegmentId:old.sourceSegmentId}:{}),id:p.id,type:p.component,payload:p,anchor:null,ports:terminal?{runIn:newPorts[i]}:{runIn:newPorts[i],runOut:newPorts[i+1]},lastPoint:terminal?part.ep1:add(part.ep1,sub(part.ep2,part.ep1),.5),geometryStatus:terminal?'CLOSED_END':'SPAN_MATCHED',placement:{mode:'bound-assembly',nominalLengthMm:p.length,installedLengthMm:p.length},...(terminal?{closure:{kind:'ASSEMBLY_BLIND',thicknessMm:p.length}}:{})};});
 return {route:{...route,nodes,engineering:[...others,...records]},warnings:['Assembly replaced atomically; referenced port identities retained',...layout.warnings]};
}
