import {routeRecords,connectionRecords,componentRecords} from './network-record-index.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {fittingRefs} from './legacy-fitting-ports.js';
const eps=1e-6,key=r=>JSON.stringify([r.routeId,r.nodeId]),finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite)&&p.elevationBasis!=='UNRESOLVED';
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),mag=p=>Math.hypot(p.x,p.y,p.z),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const unit=p=>{const n=mag(p);return n>eps?{x:p.x/n,y:p.y/n,z:p.z/n}:null;};
export function occupiedFittingPortKeys(links,fittings,componentId){const occupied=new Set();for(const l of links)for(const r of [l.a,l.b])if(r)occupied.add(key(r));for(const c of fittings)if(c.id!==componentId)for(const r of fittingRefs(c))occupied.add(key(r));return occupied;}
export function nativeCopyPortCandidates(model,component,{referencesOnly=false}={}){
 const g=component?.geometry||{},result={ep1:[],ep2:[]};
 if(!component?.metadata?.nativeSource?.copyOnly||!['VALVE','FLANGE'].includes(component.type)||component.fixed||component.locked||!finite(g.ep1)||!finite(g.ep2)||!(g.odMm>0&&g.wallThicknessMm>0&&g.wallThicknessMm<g.odMm/2))return result;
 const axis=unit(sub(g.ep2,g.ep1));if(!axis)return result;
 const refs=fittingRefs(component),ids=new Set(refs.map(r=>r.routeId)),routes=referencesOnly?[...ids].map(id=>routeRecords(model.routes||[]).get(id)).filter(Boolean):model.routes||[];
 const links=referencesOnly?[...new Set([...ids].flatMap(id=>connectionRecords(model.connections||[]).get(id)||[]))]:model.connections||[];
 const fittings=referencesOnly?[...new Set([...ids].flatMap(id=>componentRecords(model.components||[]).bound.get(id)||[]))]:model.components||[];
 const occupied=occupiedFittingPortKeys(links,fittings,component.id);
 for(const route of routes){
  const d=routeDependencies(route),used=new Set((route.engineering||[]).flatMap(e=>Object.values(e.ports||{})));
  const nodes=referencesOnly?refs.filter(r=>r.routeId===route.id).map(r=>routeNode(route,r.nodeId,d)).filter(Boolean):route.nodes||[];
  for(const n of nodes){
   if(!finite(n)||used.has(n.id))continue;const ref={routeId:route.id,nodeId:n.id};if(occupied.has(key(ref)))continue;
   const roles=['ep1','ep2'].filter(role=>mag(sub(n,g[role]))<=eps);if(!roles.length)continue;
   const ids=d.incident.get(n.id)||[];if(ids.length!==1)continue;const s=route.segments[d.segments.get(ids[0])];if(!s||s.kind&&s.kind!=='PIPE')continue;
   const far=routeNode(route,s.from===n.id?s.to:s.from,d);if(!finite(far))continue;const direction=unit(sub(far,n)),spec=effectivePipeSpecification(route,s);
   if(!direction||!Number.isFinite(spec.odMm)||!Number.isFinite(spec.wallThicknessMm)||Math.abs(spec.odMm-g.odMm)>eps||Math.abs(spec.wallThicknessMm-g.wallThicknessMm)>eps)continue;
   for(const role of roles)if(dot(direction,axis)*(role==='ep1'?-1:1)>1-1e-8)result[role].push({...ref,segmentId:s.id});
  }
 }
 return result;
}
export function bindNativeCopyPorts(model,component,selection){
 if(!component?.metadata?.nativeSource?.copyOnly||!['VALVE','FLANGE'].includes(component.type)||component.fixed||component.locked)throw Error('Select an editable native fitting copy');
 if(selection===null){const metadata={...component.metadata};delete metadata.portRefs;const warnings=[...new Set([...(metadata.warnings||[]),...(component.warnings||[])].filter(w=>!String(w).startsWith('Explicitly connected native copy')&&!String(w).startsWith('Explicitly mapped native block;')).concat('Native copy pipe connections explicitly released; geometry retained; body profile unresolved.'))];return {...component,warnings,metadata:{...metadata,warnings}};}
 const candidates=nativeCopyPortCandidates(model,component),refs={};
 for(const role of ['ep1','ep2']){const r=selection?.[role],match=r&&candidates[role].find(v=>key(v)===key(r));if(!match)throw Error('Select an explicit coincident, aligned, compatible and available pipe end for '+role+'; original geometry retained');refs[role]={routeId:match.routeId,nodeId:match.nodeId};}
 if(key(refs.ep1)===key(refs.ep2))throw Error('Fitting faces require distinct pipe endpoints');
 const warnings=[...new Set([...(component.metadata.warnings||[]),...(component.warnings||[])])].filter(w=>!String(w).startsWith('Explicitly mapped native block;')&&!String(w).startsWith('Native copy pipe connections')&&!String(w).startsWith('Explicitly connected native copy'));
 const nextWarnings=[...warnings,'Explicitly connected native copy; native body profile remains unresolved. Original source snapshot retained.'];return {...component,warnings:nextWarnings,metadata:{...component.metadata,portRefs:refs,warnings:nextWarnings}};
}

// Existing references are evidence, not a guarantee of current compatibility.
export function nativeCopyConnectionStatus(model,component,candidates=nativeCopyPortCandidates(model,component,{referencesOnly:true})){
 const refs=component.metadata?.portRefs||{};
 return ['ep1','ep2'].map(role=>{const ref=refs[role];return {role,ref:ref??null,status:!ref?'UNCONNECTED':candidates[role].some(r=>key(r)===key(ref))?'CONNECTED':'UNRESOLVED'};});
}
