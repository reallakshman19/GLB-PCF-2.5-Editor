// Explicit designer edits reuse the production axis-span solver. No new routing engine.
import {solveAxisSpanDisplacements} from './reducer-axis-span-fit.js';
import {connectedPortGraph,routeRecords} from './network-record-index.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {fittingRefs,translateBoundFittings} from './legacy-fitting-ports.js';
import {copyRouteNodes} from '../../editor/route-copy-on-write.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
export function spanEditPrescriptions(route,segment,command,nodeOf){
 const a=nodeOf(route,segment.from),b=nodeOf(route,segment.to),v={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z},length=Math.hypot(v.x,v.y,v.z),finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite),zero={x:0,y:0,z:0},key=n=>JSON.stringify([route.id,n.id]),out=new Map();
 if(!(length>1e-7)||![a,b].every(finite))throw Error('Selected pipe span has unresolved or degenerate XYZ');
 if(command.operation==='length'){
  const target=command.lengthMm;if(!(Number.isFinite(target)&&target>1e-7)||!['start','end','centre'].includes(command.fixedEnd))throw Error('Enter positive length and choose fixed end');
  const f=(target-length)/length,d={x:v.x*f,y:v.y*f,z:v.z*f};
  const t=command.fixedEnd==='start'?0:command.fixedEnd==='end'?1:.5;
  out.set(key(a),{x:-t*d.x,y:-t*d.y,z:-t*d.z});out.set(key(b),{x:(1-t)*d.x,y:(1-t)*d.y,z:(1-t)*d.z});
 }else if(command.operation==='translate'){
  if(!finite(command.delta))throw Error('Enter finite XYZ displacement');out.set(key(a),command.delta);out.set(key(b),command.delta);
 }else if(command.operation==='endpoint'){
  const n=command.nodeId===a.id?a:command.nodeId===b.id?b:null;if(!n||!finite(command.point))throw Error('Select a pipe endpoint and finite XYZ');
  out.set(key(n),{x:command.point.x-n.x,y:command.point.y-n.y,z:command.point.z-n.z});
 }else throw Error('Unknown constrained span edit');
 return out;
}
const key=(r,n)=>JSON.stringify([r,n]),zero={x:0,y:0,z:0},eps=1e-7;
const protectedItem=e=>!!(e?.fixed||e?.locked||e?.payload?.fixed||e?.payload?.locked||/SUPPORT|ANCHOR|NOZZLE|EQUIPMENT/i.test(e?.type||''));
export function chooseSpanPlacement(attempts,originals){
 const old=new Map(originals.map(r=>[r.id,new Map(r.nodes.map(n=>[n.id,n]))])),rank=[];
 for(const {mode,result} of attempts){if(result.warnings?.length)continue;let movedNodes=0,maxDisplacement=0,totalDisplacement=0;for(const r of result.routes||[]){const rows=old.get(r.id);for(const n of r.nodes){const p=rows?.get(n.id);if(!p)continue;const d=Math.hypot(n.x-p.x,n.y-p.y,n.z-p.z);if(d>1e-7)movedNodes++;maxDisplacement=Math.max(maxDisplacement,d);totalDisplacement+=d;}}rank.push({mode,result,movedNodes,maxDisplacement,totalDisplacement});}
 return rank.sort((a,b)=>a.totalDisplacement-b.totalDisplacement||a.maxDisplacement-b.maxDisplacement||a.movedNodes-b.movedNodes)[0]??null;
}
export function prepareConnectedSpanEdit(capture){
 if(capture.command.operation==='length'&&capture.command.fixedEnd==='auto'){
  const attempts=['start','end','centre'].map(mode=>({mode,result:prepareConnectedSpanEdit({...capture,command:{...capture.command,fixedEnd:mode}})})),chosen=chooseSpanPlacement(attempts,capture.originals);
  if(chosen)return {...chosen.result,placement:{mode:chosen.mode,movedNodes:chosen.movedNodes,maxDisplacement:chosen.maxDisplacement,totalDisplacement:chosen.totalDisplacement}};
  return {kind:'network',routes:[],components:[],connections:capture.connections||[],warnings:['No feasible spool placement: '+attempts.map(a=>a.mode+': '+a.result.warnings.join('; ')).join(' | ')]};
 }

 const {command,originals,components=[],connections=[],localConnections}=capture,links=localConnections??connections,records=routeRecords(originals),root=records.get(command.routeId),deps=routeDependencies(root),segment=root.segments[deps.segments.get(command.segmentId)];
 const fail=message=>({kind:'network',routes:[],components:[],connections,warnings:[message+'; original geometry retained']});
 if(!segment||segment.kind&&segment.kind!=='PIPE')return fail('Select a physical pipe span');
 const prescribed=spanEditPrescriptions(root,segment,command,routeNode);
 return preparePrescribedSpanEdit({originals,components,connections,localConnections:links,rootId:root.id,prescribed});
}
// Shared constrained displacement path for designer span and fitting edits.
export function preparePrescribedSpanEdit({originals,components=[],connections=[],localConnections=connections,rootId,prescribed,relative=[],excludeFittings}){
 const links=localConnections,records=routeRecords(originals),graph=connectedPortGraph(originals,links,components,{excludeFittings});
 const fail=message=>({kind:'network',routes:[],components:[],connections,warnings:[message+'; original geometry retained']});
 const keys=new Set([...prescribed.keys(),...relative.flatMap(r=>[r.a,r.b])]),queue=[...keys];
 const visit=k=>{if(!keys.has(k)){keys.add(k);queue.push(k);}};
 for(let i=0;i<queue.length;i++){const k=queue[i],[rid,nid]=JSON.parse(k),r=records.get(rid);if(!r||!graph.resolve(k))return fail('Unresolved connected port '+k);const d=routeDependencies(r);
  for(const next of graph.adj.get(k)||[])visit(next);
  for(const sid of d.incident.get(nid)||[]){const s=r.segments[d.segments.get(sid)];visit(key(rid,s.from===nid?s.to:s.from));}
 }
 if(queue.some(k=>graph.resolve(k)?.elevationBasis==='UNRESOLVED'))return fail('Resolve the engineering datum before axis-constrained adjustment');
 const fit=solveAxisSpanDisplacements({keys,graph,records,links,components,rootId,oldId:null,protectedPorts:[],protectedItem,fittingRefs,prescribed,relative,excludeFittings});
 if(fit.warning)return fail(fit.warning);
 const shifts=fit.shifts,byRoute=new Map();
 for(const [k,d] of shifts){const [rid,nid]=JSON.parse(k);if(!byRoute.has(rid))byRoute.set(rid,new Map());byRoute.get(rid).set(nid,d);}
 for(const c of components){const owner=c.attributes?.ROUTE_ID||c.metadata?.source?.routeId;if(byRoute.has(owner)&&!fittingRefs(c).length)return fail('Unbound engineering component '+c.id);}
 const shifted=(p,d)=>p&&[p.x,p.y,p.z].every(Number.isFinite)?{...p,x:p.x+d.x,y:p.y+d.y,z:p.z+d.z}:p;
 let problem=null;
 const routes=originals.map(r=>{
  const ds=byRoute.get(r.id);if(!ds)return r;
  const index=routeDependencies(r),edits=[];
  for(const [i,e] of (r.engineering||[]).entries()){
   if(excludeFittings?.has(key(r.id,e.id)))continue;
   const ports=Object.values(e.ports||{}),s=r.segments[index.segments.get(e.anchor?.segmentId)],refs=ports.length?ports:s?[s.from,s.to]:[],moves=refs.map(n=>ds.get(n)||zero);
   if(!moves.some(d=>Math.hypot(d.x,d.y,d.z)>eps))continue;
   const d=moves[0];if(protectedItem(e)||moves.some(v=>Math.hypot(v.x-d.x,v.y-d.y,v.z-d.z)>eps)){problem='Rigid or protected attachment '+e.id;continue;}
   const next={...e,lastPoint:shifted(e.lastPoint,d),payload:{...e.payload}};
   for(const k of ['point','origin','ep1','ep2','cp','bp','supportCoord','center'])if(next.payload[k])next.payload[k]=shifted(next.payload[k],d);
   if(Array.isArray(next.payload.points))next.payload.points=next.payload.points.map(p=>shifted(p,d));
   edits.push([i,next]);
  }
  const next=copyRouteNodes(r,ds.keys(),n=>shifted(n,ds.get(n.id)));return edits.length?{...next,engineering:replaceFixedRecords(r.engineering,edits)}:next;
 });
 if(problem)return fail(problem);
 const moved=translateBoundFittings(components.filter(c=>fittingRefs(c).some(r=>keys.has(key(r.routeId,r.nodeId)))),originals,routes);if(moved.warnings.length)return fail(moved.warnings.join('; '));
 return {kind:'network',routes:routes.filter((r,i)=>r!==originals[i]),components:moved.updated,connections,warnings:[]};
}
