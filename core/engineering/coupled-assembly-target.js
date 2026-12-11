import {assemblyChain} from './catalogue-assembly-removal.js';
import {flangedAssemblyLayout} from './catalogue-assembly-layout.js';
import {routeNode,routeDependencies} from './route-dependencies.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
const eps=1e-6,key=(r,n)=>JSON.stringify([r,n]),sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),add=(a,b,s=1)=>({x:a.x+b.x*s,y:a.y+b.y*s,z:a.z+b.z*s}),mag=a=>Math.hypot(a.x,a.y,a.z);
const fixed=e=>!!(e?.fixed||e?.locked||e?.payload?.fixed||e?.payload?.locked);
// Build exact relative port constraints from the existing catalogue layout.
// The virtual span is an algebraic construction only, never published.
export function assemblyRelativeTarget(route,edit){
 const fail=reason=>({reason}),selected=route?.engineering?.find(e=>e.id===edit.id),group=selected?.payload?.assemblyId&&assemblyChain(route,selected.payload.assemblyId);
 if(!group||group.terminal||edit.assembly?.kind==='TERMINAL_BLIND'||group.rows.some(fixed))return fail('Coupled network relief requires a movable through assembly');
 const a=routeNode(route,group.inlet),b=routeNode(route,group.outlet),L=a&&b&&mag(sub(b,a));if(!(L>eps))return fail('Assembly axis unresolved');
 const axis=add({x:0,y:0,z:0},sub(b,a),1/L),idx=routeDependencies(route),ids=new Set(group.rows.map(e=>e.id)),ports=group.rows.map(e=>e.ports.runIn).concat(group.outlet);
 if(new Set(ports).size!==ports.length)return fail('Assembly port chain is not unique');
 // Same cardinality only: never drop a connected intermediate face.
 const args={...edit.assembly,assemblyId:selected.payload.assemblyId},first=flangedAssemblyLayout({...args,a,b,stationMm:L/2}),length=first.totalLengthMm;
 if(!(length>eps))return fail(first.warnings.join('; '));
 const margin=L+length,layout=flangedAssemblyLayout({...args,a:add(a,axis,-margin),b:add(a,axis,length+margin),stationMm:margin+length/2});
 if(layout.parts.length!==group.rows.length)return fail(layout.parts.length?'Different constituent count requires explicit local replacement':layout.warnings.join('; '));
 const nom=String(edit.assembly.flange?.size??'');
 for(const port of [group.inlet,group.outlet])for(const sid of idx.incident.get(port)||[]){const s=route.segments[idx.segments.get(sid)],spec=effectivePipeSpecification(route,s),size=String(spec.size??'').replace(/^DN\s*/i,'');if(size&&nom&&size!==nom)return fail('Assembly nominal size differs from connected pipe');}
 for(const [i,p] of layout.parts.entries())if(p.payload.id!==group.rows[i].id&&(idx.byNode.get(ports[i])||[]).some(id=>!ids.has(id)))return fail('Referenced member role would change');
 const relative=layout.parts.map((part,i)=>({a:key(route.id,ports[i]),b:key(route.id,ports[i+1]),delta:sub(sub(part.ep2,part.ep1),sub(routeNode(route,ports[i+1]),routeNode(route,ports[i])))}));
 const delta=add(add({x:0,y:0,z:0},axis,length),sub(a,b));return {relative,excluded:[...ids].map(id=>key(route.id,id)),group,ports,parts:layout.parts,warnings:layout.warnings,anchorOptions:[0,.5,1].map(fraction=>({mode:['inlet','centre','outlet'][fraction*2],prescribed:new Map([[key(route.id,group.inlet),add({x:0,y:0,z:0},delta,-fraction)],[key(route.id,group.outlet),add({x:0,y:0,z:0},delta,1-fraction)]])}))};
}
export function publishCoupledAssembly(route,target){
 const ids=new Set(target.group.rows.map(e=>e.id)),records=[];
 for(const [i,part] of target.parts.entries()){
  const a=routeNode(route,target.ports[i]),b=routeNode(route,target.ports[i+1]);
  if(!a||!b||mag(sub(sub(b,a),sub(part.ep2,part.ep1)))>eps)return null;
  const p={...part.payload,routeId:route.id},old=target.group.rows[i];
  records.push({id:p.id,type:p.component,payload:p,anchor:null,ports:{runIn:a.id,runOut:b.id},lastPoint:add(a,sub(b,a),.5),sourceSegmentId:old.sourceSegmentId,geometryStatus:'SPAN_MATCHED',placement:{mode:'coupled-assembly',nominalLengthMm:p.length,installedLengthMm:p.length}});
 }
 return {...route,engineering:[...route.engineering.filter(e=>!ids.has(e.id)),...records]};
}
