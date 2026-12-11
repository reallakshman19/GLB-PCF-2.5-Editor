import {chooseSpanPlacement} from './connected-span-edit.js';
import {solveAxisSpanDisplacements} from './reducer-axis-span-fit.js';
import {connectedPortGraph,routeRecords} from './network-record-index.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {radialFittingDirection} from './fitting-direction.js';
import {physicalGeometryFields} from './physical-dimensions.js';
import {replacePipeFitting} from './replace-pipe-fitting.js';
import {effectivePipeSpecification,writePipeSpecification,propagatePipeSpecification} from './connected-pipe-specification.js';
import {copyRouteNodes} from '../../editor/route-copy-on-write.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
import {fittingRefs,translateBoundFittings} from './legacy-fitting-ports.js';
const key=(r,n)=>JSON.stringify([r,n]),sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const mag=v=>Math.hypot(v.x,v.y,v.z),scale=(v,k)=>({x:v.x*k,y:v.y*k,z:v.z*k});
const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const unit=v=>mag(v)>1e-7?scale(v,1/mag(v)):null;
const protectedItem=e=>e.fixed||e.locked||e.payload?.fixed||e.payload?.locked||/SUPPORT|ANCHOR|NOZZLE|EQUIPMENT/i.test(e.type||e.payload?.component||'');
function walk(seed,graph,records){
 const seen=new Set([seed]),q=[seed];function visit(n){if(!seen.has(n)){seen.add(n);q.push(n);}}
 for(let i=0;i<q.length;i++){const k=q[i],[rid,nid]=JSON.parse(k),r=records.get(rid),d=routeDependencies(r);
  for(const n of graph.adj.get(k)||[])visit(n);
  for(const sid of d.incident.get(nid)||[]){const s=r.segments[d.segments.get(sid)];visit(key(rid,s.from===nid?s.to:s.from));}
 }return seen;
}
function adjacent(r,n,d){const ids=d.incident.get(n.id)||[];if(ids.length!==1)return null;const s=r.segments[d.segments.get(ids[0])];if(s.kind&&s.kind!=='PIPE')return null;const other=routeNode(r,s.from===n.id?s.to:s.from,d);return other?{s,other}:null;}
export function prepareReducerReplacement(capture){
 if(capture.command.payload.placementMode!=='auto')return prepareReducerMode(capture);
 const attempts=['centre','inlet','outlet'].map(mode=>({mode,result:prepareReducerMode({...capture,command:{...capture.command,payload:{...capture.command.payload,placementMode:mode}}})}));
 const chosen=chooseSpanPlacement(attempts,capture.originals);
 if(chosen)return {...chosen.result,placement:{mode:chosen.mode,movedNodes:chosen.movedNodes,maxDisplacement:chosen.maxDisplacement,totalDisplacement:chosen.totalDisplacement}};
 return {...attempts[0].result,warnings:['No feasible reducer placement: '+attempts.map(a=>a.mode+': '+a.result.warnings.join('; ')).join(' | ')]};
}
function prepareReducerMode({command,originals,components,connections,localConnections}){
 const records=routeRecords(originals),root=records.get(command.routeId),d=routeDependencies(root),p=command.payload,i=d.attachments.get(p.id),old=root.engineering[i],base=replacePipeFitting(root,{...p,placementMode:'keep'}),record=base.route.engineering[i],v=record.payload;
 const unresolved=reason=>({kind:'network',routes:[{...base.route,engineering:replaceFixedRecords(base.route.engineering,[[i,{...record,geometryStatus:'UNRESOLVED',warning:reason}]])}],components:[],connections,warnings:[reason]});
 if(!old?.ports||old.ports.branch||old.closure)return unresolved('Reducer requires two authored through ports; physical geometry retained');
 const a=routeNode(root,old.ports.runIn,d),b=routeNode(root,old.ports.runOut,d);if(!a||!b)return unresolved('Unresolved run ports');
 const inlet=adjacent(root,a,d),outlet=adjacent(root,b,d);if(!inlet||!outlet)return unresolved('One authored pipe required at each run port; physical geometry retained');
 const axis=unit(sub(a,inlet.other)),exit=unit(sub(outlet.other,b));if(!axis||!exit||dot(axis,exit)<1-1e-7)return unresolved('Parallel forward pipe axes required; physical geometry retained');
 const f=physicalGeometryFields(v),D=f.odMm,D2=f.reducerSmallOdMm,t=f.wallThicknessMm,t2=f.reducerSmallWallThicknessMm,L=Number(v.length??v.faceToFaceMm),ecc=/ECC/i.test(v.subtype||'');
 if(!(D>D2&&D2>0&&t>0&&t<D/2&&t2>0&&t2<D2/2&&L>0&&v.branchSize)||!(/CONC|ECC/i.test(v.subtype||'')))return unresolved('Explicit reducer subtype, both ODs, walls, outlet size and axial length required; no fabricated geometry');
 const upstream=effectivePipeSpecification(root,inlet.s);if(Math.abs((upstream.odMm??-1)-D)>1e-6||Math.abs((upstream.wallThicknessMm??-1)-t)>1e-6)return unresolved('Inlet pipe and fitting OD/wall do not match');
 const radial=ecc?radialFittingDirection(axis,v.eccentricDirection??v.eccentricFacing):null;if(ecc&&!radial)return unresolved('Choose explicit eccentric flat-side direction perpendicular to pipe axis');
 const delta=sub(add(scale(axis,L),radial?scale(radial,(D-D2)/2):{x:0,y:0,z:0}),sub(b,a));
 const links=localConnections??connections,graph=connectedPortGraph(originals,links,components,{excludeFitting:{routeId:root.id,id:old.id}}),left=walk(key(root.id,a.id),graph,records),right=walk(key(root.id,b.id),graph,records);
 const loop=[...left].some(k=>right.has(k)),fraction=p.placementMode==='outlet'?1:p.placementMode==='centre'?0.5:0;
 const prescribed=new Map([[key(root.id,a.id),scale(delta,-fraction)],[key(root.id,b.id),scale(delta,1-fraction)]]);
 let shifts=new Map(),needsFit=loop;
 for(const [side,direction] of [[left,-fraction],[right,1-fraction]]){const move=scale(delta,direction);if(mag(move)<1e-7)continue;for(const k of side){const [rid,nid]=JSON.parse(k),n=graph.resolve(k);if(!n||protectedItem(n)||(rid===root.id&&(p.protectedPorts||[]).includes(nid)))needsFit=true;shifts.set(k,move);}}
 // Protected components and anchored fittings can also require local span relief.
 for(const r of originals){const deps=routeDependencies(r);for(const s of r.segments||[]){if(protectedItem(s)&&(shifts.has(key(r.id,s.from))||shifts.has(key(r.id,s.to))))needsFit=true;}for(const e of r.engineering||[]){if((r.id===root.id&&e.id===old.id)||!protectedItem(e))continue;const ports=Object.values(e.ports||{}),s=r.segments[deps.segments.get(e.anchor?.segmentId)],refs=ports.length?ports:s?[s.from,s.to]:[];if(refs.some(n=>shifts.has(key(r.id,n))))needsFit=true;}}
 for(const c of components||[])if(protectedItem(c)&&fittingRefs(c).some(r=>shifts.has(key(r.routeId,r.nodeId))))needsFit=true;
 if(needsFit){const fit=solveAxisSpanDisplacements({keys:new Set([...left,...right]),graph,records,links,components,rootId:root.id,oldId:old.id,protectedPorts:p.protectedPorts||[],protectedItem,fittingRefs,prescribed});if(fit.warning)return unresolved(fit.warning+'; physical geometry retained');shifts=fit.shifts;}
 const movedRoutes=new Set([...shifts.keys()].map(k=>JSON.parse(k)[0]));
 for(const c of components||[]){const refs=fittingRefs(c),owner=c.attributes?.ROUTE_ID||c.metadata?.source?.routeId;if(refs.some(r=>shifts.has(key(r.routeId,r.nodeId)))&&protectedItem(c))return unresolved('Protected component '+c.id);if(!refs.length&&movedRoutes.has(owner))return unresolved('Unbound component '+c.id+'; explicit port references required');}
 let routes=[];
 for(const r of originals){if(!movedRoutes.has(r.id)){routes.push(r);continue;}const deps=routeDependencies(r),ids=new Set(r.nodes.filter(n=>shifts.has(key(r.id,n.id))).map(n=>n.id)),point=(p,d)=>p&&[p.x,p.y,p.z].every(Number.isFinite)?{...p,...add(p,d)}:p;
  const edits=[];for(const [j,e] of (r.engineering||[]).entries()){if(r===root&&e.id===old.id)continue;const ports=Object.values(e.ports||{}),s=r.segments[deps.segments.get(e.anchor?.segmentId)],refs=ports.length?ports:s?[s.from,s.to]:[];if(!refs.length)return unresolved('Unbound attachment '+e.id);
   const ds=refs.map(n=>shifts.get(key(r.id,n)));if(!ds.some(Boolean))continue;if(protectedItem(e)||!ds.every(x=>x&&mag(sub(x,ds[0]))<1e-7))return unresolved('Protected or incompatible attachment '+e.id);
   const out={...e,lastPoint:point(e.lastPoint,ds[0]),payload:{...e.payload}};for(const k of ['point','origin','ep1','ep2','cp','bp','supportCoord','center'])if(out.payload[k])out.payload[k]=point(out.payload[k],ds[0]);if(Array.isArray(out.payload.points))out.payload.points=out.payload.points.map(x=>point(x,ds[0]));edits.push([j,out]);
  }
  const n=copyRouteNodes(r,ids,p=>point(p,shifts.get(key(r.id,p.id))));routes.push({...n,engineering:replaceFixedRecords(r.engineering||[],edits)});
 }
 const fitted=translateBoundFittings(components,originals,routes);if(fitted.warnings.length)return unresolved(fitted.warnings.join('; '));
 const index=routes.findIndex(r=>r.id===root.id),r=routes[index],aa=routeNode(r,a.id),bb=routeNode(r,b.id),next={...record,payload:{...v,reducerAxis:axis},lastPoint:scale(add(aa,bb),0.5),placement:{mode:p.placementMode,nominalLengthMm:L,installedLengthMm:L},geometryStatus:'SPAN_MATCHED'};delete next.warning;
 const before=effectivePipeSpecification(root,outlet.s),values={size:v.branchSize,schedule:v.smallSchedule??null,odMm:D2,wallThicknessMm:t2};
 routes[index]={...r,engineering:replaceFixedRecords(r.engineering,[[i,next]]),segments:replaceFixedRecords(r.segments,[[d.segments.get(outlet.s.id),writePipeSpecification(outlet.s,values)]])};
 const propagation=propagatePipeSpecification({command:{routeId:root.id,segmentId:outlet.s.id,replaceFrom:before},originals:routes,connections:links});
 if(propagation.warnings.length)return unresolved(propagation.warnings.join('; '));
 const updates=new Map(propagation.routes.map(r=>[r.id,r]));routes=routes.map(r=>updates.get(r.id)||r);
 const finalRoot=routes[index],finalIn=finalRoot.segments[d.segments.get(inlet.s.id)],finalSpec=effectivePipeSpecification(finalRoot,finalIn);if(Math.abs((finalSpec.odMm??-1)-D)>1e-6||Math.abs((finalSpec.wallThicknessMm??-1)-t)>1e-6)return unresolved('Loop pipe specification conflicts with reducer inlet; physical geometry retained');
 return {kind:'network',routes:routes.filter((r,i)=>r!==originals[i]),components:fitted.updated,connections,warnings:[]};
}
