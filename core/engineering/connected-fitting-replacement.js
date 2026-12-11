import {chooseSpanPlacement} from './connected-span-edit.js';
import {createEndpointLinkIndex,endpointLinkClosure} from './endpoint-link-index.js';
import {solveAxisSpanDisplacements} from './reducer-axis-span-fit.js';
import {connectedPortGraph,routeRecords} from './network-record-index.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {replacePipeFitting} from './replace-pipe-fitting.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
import {fittingRefs,translateBoundFittings} from './legacy-fitting-ports.js';
const eps=1e-6,key=(r,n)=>JSON.stringify([r,n]),zero={x:0,y:0,z:0};
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),scale=(a,s)=>({x:a.x*s,y:a.y*s,z:a.z*s}),mag=a=>Math.hypot(a.x,a.y,a.z),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const protectedItem=e=>!!(e?.fixed||e?.locked||e?.payload?.fixed||e?.payload?.locked||/SUPPORT|ANCHOR|NOZZLE|EQUIPMENT/i.test(e?.type||''));
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
export function compatibleFittingPortTopology(old,target){
 if(!old?.ports?.runIn||!old.ports.runOut||old.closure||old.payload?.assemblyId||old.fixed||old.locked||old.payload?.fixed||old.payload?.locked)return false;
 if(old.type==='TEE'||target==='TEE')return old.type==='TEE'&&target==='TEE'&&Boolean(old.ports.branch);
 return ['VALVE','FLANGE'].includes(old.type)&&['VALVE','FLANGE'].includes(target)&&!old.ports.branch;
}
// Reuse the existing exact axis-span constraints for compatible port topology.
export function prepareConnectedFittingReplacement(capture){
 const {command,originals,components=[],connections=[],localConnections}=capture,p=command.payload,records=routeRecords(originals),root=records.get(command.routeId),idx=routeDependencies(root),old=root.engineering[idx.attachments.get(p.id)],links=localConnections??connections;
 const base=replacePipeFitting(root,{...p,placementMode:'keep'}),replacement=base.route.engineering[idx.attachments.get(p.id)],v=replacement.payload;
 const fail=reason=>({kind:'network',routes:[],components:[],connections,warnings:[reason+'; original geometry retained']});
 if(!compatibleFittingPortTopology(old,p.component)||/BLIND/i.test(v.subtype||''))return fail('Unsupported connected fitting placement');
 const a=routeNode(root,old.ports.runIn,idx),b=routeNode(root,old.ports.runOut,idx),target=Number(v.length??v.faceToFaceMm);
 if(!finite(a)||!finite(b)||!(target>eps))return fail('Explicit physical port and fitting length required');
 const span=mag(sub(b,a));if(!(span>eps))return fail('Degenerate fitting run');
 const axis=scale(sub(b,a),1/span),delta=target-span,centre=scale(add(a,b),.5);
 const graph=connectedPortGraph(originals,links,components,{excludeFitting:{routeId:root.id,id:old.id}});
 const ports=[a,b],branch=old.type==='TEE'?routeNode(root,old.ports.branch,idx):null;
 if(old.type==='TEE'&&(!finite(branch)||!(Number(v.branchLength??v.branchCenterToEnd)>eps)))return fail('Explicit tee branch takeout required');
 if(branch)ports.push(branch);
 // Find the complete connected component using explicit fitting/endpoint
 // adjacency and actual pipe incidence, never geometric proximity.
 const keys=new Set(ports.map(n=>key(root.id,n.id))),queue=[...keys];
 for(let i=0;i<queue.length;i++){
  const k=queue[i],[rid,nid]=JSON.parse(k),r=records.get(rid),d=routeDependencies(r);
  const visit=x=>{if(!keys.has(x)){keys.add(x);queue.push(x);}};
  for(const x of graph.adj.get(k)||[])visit(x);
  for(const sid of d.incident.get(nid)||[]){const s=r.segments[d.segments.get(sid)];visit(key(rid,s.from===nid?s.to:s.from));}
 }
 if(queue.some(k=>graph.resolve(k)?.elevationBasis==='UNRESOLVED'))return fail('Connected network datum unresolved');
 // Inspect pipes immediately incident to each port, including explicit
 // coincident cross-route endpoint links, without treating rigid fittings as pipe.
 const compatibilityWarnings=new Set(),endpointLinks=createEndpointLinkIndex(links);
 for(const [i,port] of ports.entries()){
  const portKey=key(root.id,port.id),refs=endpointLinkClosure(endpointLinks,portKey);
  for(const k of refs){const [rid,nid]=JSON.parse(k),r=records.get(rid),d=routeDependencies(r);for(const sid of d.incident.get(nid)||[]){const s=r.segments[d.segments.get(sid)],spec=effectivePipeSpecification(r,s),od=i===2?v.branchOdMm:v.odMm,wall=i===2?v.branchWallThicknessMm:v.wallThicknessMm;if(s.kind&&s.kind!=='PIPE')continue;if(!(od>0&&spec.odMm>0&&wall>0&&spec.wallThicknessMm>0))compatibilityWarnings.add('Unresolved physical OD/wall compatibility at '+rid+'/'+s.id+'; authored dimensions retained');if(od>0&&spec.odMm>0&&Math.abs(od-spec.odMm)>eps||wall>0&&spec.wallThicknessMm>0&&Math.abs(wall-spec.wallThicknessMm)>eps)return fail('Adjacent pipe OD or wall differs from replacement');}}
 }
 const modes=p.placementMode==='auto'?['centre','inlet','outlet']:[p.placementMode],reasons=[],attempts=[];
 for(const mode of modes){
  const fraction=mode==='centre'?.5:mode==='outlet'?1:0,da=scale(axis,-fraction*delta),db=scale(axis,(1-fraction)*delta),prescribed=new Map([[key(root.id,a.id),da],[key(root.id,b.id),db]]);
  if(branch){const radial=sub(branch,centre),r=mag(radial);if(!(r>eps)||Math.abs(dot(radial,axis))>eps)return fail('Tee branch must be perpendicular to run');const next=add(add(centre,scale(add(da,db),.5)),scale(radial,Number(v.branchLength??v.branchCenterToEnd)/r));prescribed.set(key(root.id,branch.id),sub(next,branch));}
  const fit=solveAxisSpanDisplacements({keys,graph,records,links,components,rootId:root.id,oldId:old.id,protectedPorts:p.protectedPorts||[],protectedItem,fittingRefs,prescribed});
  if(fit.warning){reasons.push(mode+': '+fit.warning);continue;}
  const shift=fit.shifts, movedRoutes=new Set([root.id,...[...shift.keys()].map(k=>JSON.parse(k)[0])]);
  let reason=null;
  for(const c of components){const owner=c.attributes?.ROUTE_ID||c.metadata?.source?.routeId;if(!fittingRefs(c).length&&movedRoutes.has(owner)){reason='Unbound component '+c.id;break;}}
  if(reason){reasons.push(mode+': '+reason);continue;}
  const point=(p,d)=>finite(p)?{...p,...add(p,d)}:p;
  const routes=originals.map(r=>{
   if(!movedRoutes.has(r.id))return r;
   const dep=routeDependencies(r),edits=[];
   for(const [j,e] of (r.engineering||[]).entries()){
    if(r.id===root.id&&e.id===old.id)continue;
    const s=r.segments[dep.segments.get(e.anchor?.segmentId)],refs=Object.values(e.ports||{}),ns=refs.length?refs:s?[s.from,s.to]:[];
    const ds=ns.map(n=>shift.get(key(r.id,n))||zero);if(!ds.some(d=>mag(d)>eps))continue;
    if(protectedItem(e)||!ds.every(d=>mag(sub(d,ds[0]))<eps)){reason='Other attachment cannot be moved rigidly: '+e.id;continue;}
    const out={...e,lastPoint:point(e.lastPoint,ds[0]),payload:{...e.payload}};
    for(const k of ['point','origin','ep1','ep2','cp','bp','supportCoord','center'])if(out.payload[k])out.payload[k]=point(out.payload[k],ds[0]);
    if(Array.isArray(out.payload.points))out.payload.points=out.payload.points.map(q=>point(q,ds[0]));
    edits.push([j,out]);
   }
   return {...r,nodes:r.nodes.map(n=>shift.has(key(r.id,n.id))?point(n,shift.get(key(r.id,n.id))):n),engineering:replaceFixedRecords(r.engineering||[],edits)};
  });
  if(reason){reasons.push(mode+': '+reason);continue;}
  const moved=translateBoundFittings(components,originals,routes);if(moved.warnings.length){reasons.push(mode+': '+moved.warnings.join('; '));continue;}
  const i=routes.findIndex(r=>r.id===root.id),fitted=replacePipeFitting(routes[i],{...p,placementMode:'keep'}),j=idx.attachments.get(p.id),record=fitted.route.engineering[j];
  if(fitted.warnings.length||record.geometryStatus!=='SPAN_MATCHED'){reasons.push(mode+': '+fitted.warnings.join('; '));continue;}
  routes[i]={...fitted.route,engineering:replaceFixedRecords(fitted.route.engineering,[[j,{...record,placement:{...record.placement,mode}}]])};
  const result={kind:'network',routes:routes.filter((r,i)=>r!==originals[i]),components:moved.updated,connections,warnings:[...compatibilityWarnings]};
  if(p.placementMode!=='auto')return result;attempts.push({mode,result:{...result,warnings:[]},advisories:result.warnings});
 }
 const chosen=chooseSpanPlacement(attempts,originals);if(chosen){const attempt=attempts.find(a=>a.mode===chosen.mode);return {...chosen.result,warnings:attempt.advisories,placement:{mode:chosen.mode,totalDisplacement:chosen.totalDisplacement,maxDisplacement:chosen.maxDisplacement}};}
 return fail('No feasible connected placement: '+reasons.join(' | '));
}
