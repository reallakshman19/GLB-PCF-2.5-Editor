import {prepareTopoFix} from './topofix-repair.js';
import {preparePipeScopeDeletion} from './delete-pipe-scope.js';
import {classPortCompatibility} from './connected-class-catalogue.js';
import {prepareCoupledClassFittings} from './coupled-class-fitting.js';
import {isPinnedCatalogueRow} from './catalogue-authoring.js';
import {prepareConnectedSpanEdit} from './connected-span-edit.js';
import {nozzleBindingWarning} from './authored-nozzle.js';
import {prepareTerminalConnection,prepareTerminalTrim} from './terminal-route-transaction.js';
import {prepareConnectedFittingReplacement} from './connected-fitting-replacement.js';
import {prepareReducerReplacement} from './reducer-replacement-network.js';
import {prepareMaterialTransaction} from './material-registry.js';
import {normalizePropertySchema} from './property-schema.js';
import {prepareRouteSplit} from './split-route-records.js';
import {prepareRouteJoin} from './join-route-records.js';
import {copyConnectedNetwork} from './copy-connected-network.js';
import {normalizeProjectDefaults} from './project-defaults.js';
import {routeRecords,connectionRecords,componentRecords,specificationRoutes} from './network-record-index.js';
import {recordPositions,recordsByIds,replaceRecordsById} from '../../editor/fixed-collection-change.js';
import {routeNode} from './route-dependencies.js';
import {fittingRefs,translateBoundFittings} from './legacy-fitting-ports.js';
import {rotateConnectedNodes} from './connected-rotation.js';
import {rotateNetwork} from './network-rigid-transform.js';
import {prepareSpecificationTransaction,setRouteSpecificationProperty} from './specification-registry.js';
import {applyCataloguePipeRow} from './catalogue-authoring.js';
import {propagateConnectedNodes} from './connected-node-edit.js';
import {translateBranch} from './branch-translation.js';
import {propagatePipeSpecification} from './connected-pipe-specification.js';
import {prepareRouteCommand} from '../../editor/scoped-route-command.js';
import {setEngineeringProperty,pressureBasisFor} from './engineering-properties.js';
const uid=()=>globalThis.crypto?.randomUUID?.()||'connection-'+Date.now()+'-'+Math.random();
const empty=[];
const componentRowsCount=model=>(model.components||empty).length;
const pointDistance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const refKey=r=>JSON.stringify([r.routeId,r.nodeId]);
const routeOf=(routes,id)=>routes.find(r=>r.id===id);
function nodeOf(routes,ref){const r=routeRecords(routes).get(ref.routeId);return r&&routeNode(r,ref.nodeId);}
export function networkRouteIds(links,root){
 const adjacency=new Map();
 for(const link of links){
  const a=link.a?.routeId,b=link.b?.routeId;if(!a||!b)continue;
  if(!adjacency.has(a))adjacency.set(a,new Set());if(!adjacency.has(b))adjacency.set(b,new Set());
  adjacency.get(a).add(b);adjacency.get(b).add(a);
 }
 const seen=new Set([root]),queue=[root];
 for(let i=0;i<queue.length;i++)for(const id of adjacency.get(queue[i])||[])if(!seen.has(id)){seen.add(id);queue.push(id);}
 return seen;
}
function indexedNetworkRouteIds(connections,components,root){
 const links=connectionRecords(connections),bound=componentRecords(components).bound,seen=new Set([root]),queue=[root];
 function visit(id){if(!seen.has(id)){seen.add(id);queue.push(id);}}
 for(let i=0;i<queue.length;i++){const id=queue[i];for(const l of links.get(id)||empty)visit(l.a.routeId===id?l.b.routeId:l.a.routeId);for(const c of bound.get(id)||empty)for(const r of fittingRefs(c))visit(r.routeId);}
 return seen;
}
export function inspectConnections(routes,connections=[]){
 const byRoute=new Map(routes.map(r=>[r.id,new Map(r.nodes.map(n=>[n.id,n]))]));
 return connections.map(link=>{
  const a=byRoute.get(link.a.routeId)?.get(link.a.nodeId),b=byRoute.get(link.b.routeId)?.get(link.b.nodeId);
  return {...link,gap:a&&b?pointDistance(a,b):null,unresolved:!a||!b};
 });
}
export function captureNetworkTransaction(state,command){
 const {model}=state,connections=model.connections||empty,root=command.routeId,specifications=model.specifications||empty;
 let ids;
 if(['topoFixClose','topoFixDrop','topoFixDuplicate'].includes(command.type))ids=new Set(model.routes.map(r=>r.id));
 else if(command.type==='saveSpecification')ids=new Set((specificationRoutes(model.routes).get(command.specId)||empty).map(r=>r.id));
 else if(['assignSpecification','detachSpecification','applyMaterial','splitRoute','trimPipeEnd','applyCataloguePipe','deletePipeScope'].includes(command.type))ids=new Set([root]);
 else if(command.type==='routeToPort'&&command.nozzleId){ids=new Set([command.a?.routeId]);}
 else if(['link','joinRoutes','routeToPort'].includes(command.type)){
  if(command.a?.routeId===command.b?.routeId)throw Error('Choose endpoints on different routes');
  ids=new Set([command.a?.routeId,command.b?.routeId]);
 }else if(command.type==='nodeEdit'){
  const roots=new Set([root,...(command.commands||[]).map(c=>c.payload?.routeId||root)]);ids=new Set();
  for(const id of roots){if(!routeRecords(model.routes).has(id))throw Error('Selected route no longer exists: '+id);for(const rid of indexedNetworkRouteIds(connections,model.components,id))ids.add(rid);}
 }else if(command.type==='fitSpan'||command.type==='replaceReducer'||command.type==='replaceConnectedFitting'||command.type==='replaceCoupledCatalogue'||command.type==='propagatePipeSpec'||command.type==='moveBranch'||command.type==='translate'||command.type==='rotateNetwork'||command.type==='rotateNodes'||command.type==='bulkProperty'||command.type==='copyNetwork')ids=indexedNetworkRouteIds(connections,model.components,root);
 else if(command.type==='unlink'||command.type==='setProjectDefaults'||command.type==='setPropertySchema'||command.type==='setMaterialRegistry')ids=new Set();
 else throw Error('Unknown network operation');
 const classFit=['saveSpecification','assignSpecification'].includes(command.type)&&Array.isArray(command.catalogueEdits)&&command.catalogueEdits.length>0;
 const assignedRouteIds=classFit?[...ids]:null;
 if(classFit)for(const root of assignedRouteIds)for(const rid of indexedNetworkRouteIds(connections,model.components,root))ids.add(rid);
 const originals=recordsByIds(model.routes,ids);
 if(!originals.some(r=>r.id===root)&&['fitSpan','replaceReducer','replaceConnectedFitting','replaceCoupledCatalogue','propagatePipeSpec','moveBranch','translate','rotateNetwork','rotateNodes','bulkProperty','nodeEdit','copyNetwork'].includes(command.type))throw Error('Selected route no longer exists');
 let components=['topoFixClose','topoFixDrop','topoFixDuplicate'].includes(command.type)?(model.components||[]):componentRecords(model.components).scoped.collect(ids);
 if(command.type==='routeToPort'&&command.nozzleId){const nozzle=(model.components||[]).find(c=>c.id===command.nozzleId);if(!nozzle)throw Error('Nozzle no longer exists');if(!components.includes(nozzle))components=[...components,nozzle];}
 const localConnections=classFit||['fitSpan','replaceReducer','replaceConnectedFitting','replaceCoupledCatalogue','nodeEdit','rotateNodes','moveBranch','propagatePipeSpec'].includes(command.type)?connectionRecords(connections).collect(ids):undefined;
 return {kind:'network',command:structuredClone(command),connections,localConnections,originals,components,...(['topoFixClose','topoFixDrop','topoFixDuplicate','deletePipeScope'].includes(command.type)?{uxmlSource:model.uxmlSource}:{}),...(classFit?{assignedRouteIds}:{}),specifications,projectDefaults:model.projectDefaults,propertySchema:model.propertySchema,materials:model.materials||empty};
}
const shifted=(p,d)=>p&&[p.x,p.y,p.z].every(Number.isFinite)?{...p,x:p.x+d.x,y:p.y+d.y,z:p.z+d.z}:p;
function moveLegacyComponent(c,d){
 const next=structuredClone(c),g=next.geometry||{};
 for(const k of ['origin','ep1','ep2','cp','bp','supportCoord','center'])if(g[k])g[k]=shifted(g[k],d);
 if(Array.isArray(g.points))g.points=g.points.map(p=>shifted(p,d));
 if(Array.isArray(g.uxmlExtraAnchors))g.uxmlExtraAnchors=g.uxmlExtraAnchors.map(a=>({...a,point:shifted(a.point,d)}));
 const source=next.metadata?.source;
 if(source&&typeof source==='object')for(const k of ['point','origin','ep1','ep2','cp','bp'])if(source[k])source[k]=shifted(source[k],d);
 for(const k of ['squarePos','circleCoord'])if(next.metadata?.[k])next.metadata[k]=shifted(next.metadata[k],d);
 return next;
}
export function prepareNetworkTransaction(capture){
 const result=prepareNetworkOperation(capture);
 if(capture.command.type==='deletePipeScope')return result; // physical coordinates retained
 // A bound, fixed nozzle is not moved by a piping-network edit. Compare its
 // authored face and outward axis to the proposed physical pipe, not a label.
 if(result.routes?.length||result.components?.length){
  const before=routeRecords(capture.originals),changed=new Map(result.routes.map(r=>[r.id,r]));
  for(const c of capture.components||[]){if(c.type!=='NOZZLE'||c.metadata?.nozzleDefinition!=='face-axis-v1'||!c.metadata?.portRefs?.EP2)continue;
   const ref=c.metadata.portRefs.EP2,r=changed.get(ref.routeId)||before.get(ref.routeId);if(!r)continue;
   const moved=result.components?.find(x=>x.id===c.id),warning=nozzleBindingWarning(c,r);
   if(warning||moved&&JSON.stringify(moved.geometry)!==JSON.stringify(c.geometry))return {kind:'network',routes:[],components:[],connections:capture.connections,warnings:[warning||'Fixed nozzle geometry retained: '+c.id]};
  }
 }
 return result;
}
function prepareNetworkOperation(capture){
 const {command,connections,originals,components}=capture;
 if(['topoFixClose','topoFixDrop','topoFixDuplicate'].includes(command.type))return prepareTopoFix(capture);
 if(command.type==='deletePipeScope')return preparePipeScopeDeletion(capture);
 if(['saveSpecification','assignSpecification','detachSpecification'].includes(command.type))return prepareSpecificationTransaction(capture);
 if(command.type==='applyCataloguePipe'){const route=originals.find(r=>r.id===command.routeId);if(!route)throw Error('Selected route no longer exists');const next=applyCataloguePipeRow(route,command.segmentId,command.row);return {kind:'network',routes:[next.route],components:[],connections,warnings:next.warnings};}
 if(['setMaterialRegistry','applyMaterial'].includes(command.type))return prepareMaterialTransaction(capture);
 if(command.type==='setPropertySchema')return {kind:'network',routes:[],components:[],connections,warnings:[],propertySchema:normalizePropertySchema(command.rows)};
 if(command.type==='setProjectDefaults')return {kind:'network',routes:[],components:[],connections,warnings:[],projectDefaults:normalizeProjectDefaults(command.values)};
 if(command.type==='routeToPort')return prepareTerminalConnection(capture);
 if(command.type==='trimPipeEnd')return prepareTerminalTrim(capture);
 if(command.type==='joinRoutes')return prepareRouteJoin(capture);
 if(command.type==='splitRoute')return prepareRouteSplit(capture);
 if(command.type==='link'){
  const a=nodeOf(originals,command.a),b=nodeOf(originals,command.b);
  if(!a||!b)throw Error('Selected endpoint no longer exists');
  const gap=pointDistance(a,b),limit=Number(command.toleranceMm??0.001);
  if(!Number.isFinite(limit)||limit<0||limit>25)throw Error('Connection tolerance must be 0–25 mm');
  // The explicit connection is retained even outside the requested tolerance.
  // It does not weld or relocate either physical endpoint.
  const keys=[refKey(command.a),refKey(command.b)];
  if(connections.some(l=>[refKey(l.a),refKey(l.b)].every(k=>keys.includes(k))))throw Error('Endpoints are already linked');
  return {kind:'network',routes:[],components:[],connections:[...connections,{id:command.id||uid(),a:command.a,b:command.b,gapAtLink:gap}],warnings:gap>limit?['Linked endpoints exceed requested tolerance by '+(gap-limit).toFixed(3)+' mm; existing '+gap.toFixed(3)+' mm gap retained']:gap>0.001?['Linked endpoints have an existing '+gap.toFixed(3)+' mm gap; geometry retained']:[]};
 }
 if(command.type==='unlink'){
  return {kind:'network',routes:[],components:[],connections:connections.filter(l=>l.id!==command.id),warnings:[]};
 }
 if(command.type==='fitSpan')return {...prepareConnectedSpanEdit(capture),connections};
 if(command.type==='replaceReducer')return {...prepareReducerReplacement(capture),connections};
 if(command.type==='replaceConnectedFitting')return {...prepareConnectedFittingReplacement(capture),connections};
 if(command.type==='replaceCoupledCatalogue'){
  const edits=command.edits||[],fail=reason=>({kind:'network',routes:[],components:[],connections,warnings:[reason+'; original geometry retained']});
  if(!edits.length||edits.some(e=>!originals.some(r=>r.id===e.routeId)||!e.assembly&&!isPinnedCatalogueRow(e.row,e.component)))return fail('Select exact source targets within the connected network');
  const warnings=[];for(const edit of edits.filter(e=>!e.assembly)){const route=originals.find(r=>r.id===edit.routeId),entity=route?.engineering.find(e=>e.id===edit.id);if(!entity)return fail('Fitting occurrence no longer exists');const check=classPortCompatibility(originals,capture.localConnections??connections,route,entity,edit.row);if(!check.compatible)return fail(check.warnings.join('; '));warnings.push(...check.warnings);}
  const fit=prepareCoupledClassFittings(capture,edits);if(!fit.ok)return fail(fit.reason);return {kind:'network',routes:fit.routes,components:fit.components,connections,warnings:['Assembly replaced atomically; coupled network relief applied',...(fit.advisories||[]),...warnings]};
 }
 if(command.type==='copyNetwork')return copyConnectedNetwork(capture);
 if(command.type==='propagatePipeSpec')return {...propagatePipeSpecification({...capture,connections:capture.localConnections??connections}),connections};
 if(command.type==='moveBranch')return {...translateBranch({...capture,connections:capture.localConnections??connections}),connections};
 if(command.type==='rotateNetwork')return rotateNetwork(capture);
 if(command.type==='rotateNodes')return {...rotateConnectedNodes({...capture,connections:capture.localConnections??connections}),connections};
 if(command.type==='nodeEdit'){
  const groups=new Map(),changes=new Map();
  for(const c of command.commands||[]){const id=c.payload.routeId||command.routeId;if(!groups.has(id))groups.set(id,[]);groups.get(id).push({...c,payload:{...c.payload,routeId:id}});}
  if(!groups.size)throw Error('No endpoint edits requested');
  for(const [id,commands] of groups){const original=routeOf(originals,id);if(!original)throw Error('Selected route no longer exists: '+id);
   const prepared=prepareRouteCommand({id,original,commands});changes.set(id,prepared.route);}
  const edited=originals.map(r=>changes.get(r.id)||r);
  const result=propagateConnectedNodes(originals,edited,capture.localConnections??connections,components),fittings=translateBoundFittings(components,originals,result.routes);
  return {kind:'network',routes:result.routes.filter((r,i)=>r!==originals[i]),components:fittings.updated,connections,warnings:[...result.warnings,...fittings.warnings]};
 }
 if(command.type==='bulkProperty'){
  const routes=originals.map(r=>{
   const next=structuredClone(r);next.spec||={};
   setRouteSpecificationProperty(next,command.key,command.value);
   if(command.overwriteLocal===true){
    for(const entity of [...next.segments,...(next.engineering||[])]){
     if(entity.properties)setEngineeringProperty(entity.properties,command.key,null);
     if(entity.payload){for(const k of [command.key,pressureBasisFor(command.key)].filter(Boolean)){delete entity.payload[k];if(entity.payload.custom)delete entity.payload.custom[k];}}
    }
   }
   return next;
  });
  return {kind:'network',routes,components:[],connections,warnings:[]};
 }
 const d={x:Number(command.dx),y:Number(command.dy),z:Number(command.dz)};
 if(![d.x,d.y,d.z].every(Number.isFinite)||Math.hypot(d.x,d.y,d.z)===0)throw Error('Enter a nonzero XYZ translation');
 const routes=originals.map(r=>{
  const next=structuredClone(r);
  next.nodes=next.nodes.map(p=>shifted(p,d));
  for(const e of next.engineering||[]){e.lastPoint=shifted(e.lastPoint,d);if(e.payload){for(const k of ['point','origin','ep1','ep2','cp','bp','supportCoord','center'])if(e.payload[k])e.payload[k]=shifted(e.payload[k],d);if(Array.isArray(e.payload.points))e.payload.points=e.payload.points.map(p=>shifted(p,d));}}
  return next;
 });
 return {kind:'network',routes,components:components.map(c=>moveLegacyComponent(c,d)),connections,warnings:[]};
}
export function mergeNetworkTransaction(state,capture,result){
 const model=state.model;
 if(['setMaterialRegistry','applyMaterial'].includes(capture.command.type)&&(model.materials||empty)!==capture.materials)throw Error('Material registry changed; reopen editor');
 if(capture.command.type==='setPropertySchema'&&model.propertySchema!==capture.propertySchema)throw Error('Property definitions changed; reopen editor');
 if(capture.command.type==='setProjectDefaults'&&model.projectDefaults!==capture.projectDefaults)throw Error('Project defaults changed; reopen settings');
 if(['topoFixClose','topoFixDrop','topoFixDuplicate'].includes(capture.command.type)&&(model.routes.length!==capture.originals.length||componentRowsCount(model)!==capture.components.length||model.uxmlSource!==capture.uxmlSource))throw Error('TopoFix source revision changed; repeat operation');
 if((model.connections||empty)!==capture.connections)throw Error('Connection graph changed; repeat operation');
 const routes=routeRecords(model.routes);
 for(const original of capture.originals)if(routes.get(original.id)!==original)throw Error('Connected route changed; repeat operation');
 const componentRows=model.components||empty,positions=recordPositions(componentRows);
 for(const original of capture.components)if(componentRows[positions.get(original.id)]!==original)throw Error('Connected component changed; repeat operation');
 // Detect inline components inserted while a network transform was preparing.
 if(capture.assignedRouteIds||['fitSpan','replaceReducer','replaceConnectedFitting','replaceCoupledCatalogue','moveBranch','translate','rotateNetwork','rotateNodes','copyNetwork','joinRoutes','splitRoute','nodeEdit','routeToPort','trimPipeEnd','deletePipeScope'].includes(capture.command.type)){
  const ids=new Set(capture.originals.map(r=>r.id));
  const scoped=componentRecords(componentRows).scoped.collect(ids),expected=capture.components.filter(c=>c.id!==capture.command.nozzleId||scoped.some(x=>x.id===c.id));
  if(scoped.length!==expected.length)throw Error('Connected component list changed; repeat operation');
 }
 if(result.specifications){
  if((model.specifications||empty)!==capture.specifications)throw Error('Specification registry changed; repeat operation');
  if(capture.command.type==='saveSpecification'&&(specificationRoutes(model.routes).get(capture.command.specId)||empty).length!==(capture.assignedRouteIds?.length??capture.originals.length))throw Error('Specification assignments changed; repeat operation');
 }
 if(capture.command.type==='deletePipeScope'){
  if(model.uxmlSource!==capture.uxmlSource)throw Error('Source provenance changed; repeat deletion');
  const removed=new Set(result.removedRouteIds||[]),changed=new Map(result.routes.map(r=>[r.id,r])),rows=removed.size?model.routes.filter(r=>!removed.has(r.id)):model.routes;
  return {model:{...model,routes:changed.size?replaceRecordsById(rows,result.routes):rows,components:result.components.length?replaceRecordsById(componentRows,result.components):componentRows,connections:result.connections,...(result.uxmlSource?{uxmlSource:result.uxmlSource}:{})},selection:{...state.selection,ids:[],activeRouteId:null},diagnostics:{...state.diagnostics,networkWarnings:result.warnings}};
 }
 if(capture.command.type==='copyNetwork'){
  if(result.routes.some(r=>routes.has(r.id))||result.components.some(c=>positions.has(c.id)))throw Error('Copied entity identity collision');
  return {model:{...model,routes:[...model.routes,...result.routes],components:[...(model.components||[]),...result.components],connections:result.connections},selection:{...state.selection,activeRouteId:result.activeRouteId,ids:[result.activeRouteId]},diagnostics:{...state.diagnostics,networkWarnings:result.warnings}};
 }
 if(capture.command.type==='splitRoute'){
  if(!result.routes.length)return {diagnostics:{...state.diagnostics,networkWarnings:result.warnings}};
  const [old,next]=result.routes;if(routes.has(next.id))throw Error('Split route identity collision');
  const changed=new Map(result.components.map(c=>[c.id,c]));
  return {model:{...model,routes:[...model.routes.map(r=>r.id===old.id?old:r),next],components:changed.size?(model.components||[]).map(c=>changed.get(c.id)||c):model.components,connections:result.connections},selection:{...state.selection,activeRouteId:next.id,ids:[next.id]},diagnostics:{...state.diagnostics,networkWarnings:result.warnings}};
 }
 if(capture.command.type==='joinRoutes'){
  const changed=new Map(result.components.map(c=>[c.id,c])),removed=new Set(result.removedRouteIds||[]),replacements=new Map(result.routes.map(r=>[r.id,r]));
  return {model:{...model,routes:removed.size?model.routes.filter(r=>!removed.has(r.id)).map(r=>replacements.get(r.id)||r):model.routes,components:changed.size?(model.components||[]).map(c=>changed.get(c.id)||c):model.components,connections:result.connections},selection:{...state.selection,activeRouteId:result.activeRouteId,ids:[result.activeRouteId]},diagnostics:{...state.diagnostics,networkWarnings:result.warnings}};
 }
 if(['topoFixDrop','topoFixDuplicate'].includes(capture.command.type)&&result.removedRouteIds?.length){if(model.uxmlSource!==capture.uxmlSource)throw Error('Source provenance changed; repeat selection');const removed=new Set(result.removedRouteIds),deleted=new Set(result.removedComponentIds),changed=new Map(result.routes.map(r=>[r.id,r])),components=new Map(result.components.map(c=>[c.id,c]));return {model:{...model,routes:model.routes.filter(r=>!removed.has(r.id)).map(r=>changed.get(r.id)||r),components:componentRows.filter(c=>!deleted.has(c.id)).map(c=>components.get(c.id)||c),connections:result.connections,uxmlSource:result.uxmlSource},selection:{...state.selection,ids:[],activeRouteId:null},diagnostics:{...state.diagnostics,networkWarnings:result.warnings}};}
 const changedConnections=['link','unlink','routeToPort','topoFixClose'].includes(capture.command.type)&&result.connections.length!==capture.connections.length;
 if(['routeToPort','trimPipeEnd','fitSpan','topoFixClose','topoFixDrop','topoFixDuplicate'].includes(capture.command.type)&&!result.routes.length&&!result.components.length&&!changedConnections)return {diagnostics:{...state.diagnostics,networkWarnings:result.warnings}};
 return {model:{...model,routes:result.routes.length?replaceRecordsById(model.routes,result.routes):model.routes,
  components:result.components.length?replaceRecordsById(componentRows,result.components):model.components,...(changedConnections?{connections:result.connections}:{}),...(result.specifications?{specifications:result.specifications}:{}),...(result.projectDefaults?{projectDefaults:result.projectDefaults}:{}),...(result.propertySchema?{propertySchema:result.propertySchema}:{}),...(result.materials?{materials:result.materials}:{})},
  diagnostics:{...state.diagnostics,networkWarnings:result.warnings}};
}


// Pure preparation of these operations never mutates the connection list.
// Keep its original identity in the committing client, not in the message.
const unchangedConnectionOps=new Set(['fitSpan','replaceReducer','replaceConnectedFitting','replaceCoupledCatalogue','nodeEdit','rotateNodes','moveBranch','propagatePipeSpec','translate','rotateNetwork','bulkProperty','saveSpecification','assignSpecification','detachSpecification','applyMaterial','setProjectDefaults','setPropertySchema','setMaterialRegistry','applyCataloguePipe']);
export function networkPreparationInput(capture){
 if(capture.kind!=='network'||!unchangedConnectionOps.has(capture.command.type))return capture;
 const {localConnections,...rest}=capture;
 return {...rest,connections:localConnections??[]};
}
export function restoreNetworkPreparationResult(capture,result){
 return capture.kind==='network'&&unchangedConnectionOps.has(capture.command.type)&&result?.kind==='network'?{...result,connections:capture.connections}:result;
}
