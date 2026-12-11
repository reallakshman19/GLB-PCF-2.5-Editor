import {catalogueRouteClassWarnings} from './catalogue-route-plan.js';
import {bindAuthoredNozzle,nozzleBindingWarning} from './authored-nozzle.js';
import {planTerminalRoute,terminalFrame} from './terminal-route-plan.js';
import {prepareRouteCommand} from '../../editor/scoped-route-command.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {uid} from '../../editor/route-engine-utils.js';
import {routeDependencies} from './route-dependencies.js';
import {copyRouteNodes} from '../../editor/route-copy-on-write.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
import {preserveStation} from './attachment-station-remap.js';
import {fittingRefs} from './legacy-fitting-ports.js';
const modelOf=c=>({routes:c.originals,connections:c.connections,components:c.components});
const result=(c,routes=[],warnings=[],connections=c.connections)=>({kind:'network',routes,components:[],connections,warnings});
export function prepareTerminalConnection(capture){
 const c=capture.command,model=modelOf(capture);
 let plan;try{plan=planTerminalRoute(model,c);}catch(error){return result(capture,[],[error.message]);}
 const {start,end,steps}=plan,route=start.route,warnings=[...plan.warnings];
 let nodeId=start.p.id;
 const commands=[];
 // Reuse the source catalogue result and physical route append engine. Every
 // physical corner must resolve before any new route or connection is published.
 for(const step of steps){
  const nextId=uid('node'),payload={routeId:route.id,fromNodeId:nodeId,nodeId:nextId,to:step.point,properties:start.segment.properties};
  if(step.bendAngle){
   const bend=c.bends?.[String(step.bendAngle)],source=bend?.source;
   if(!bend?.catalogue||bend.angle!==step.bendAngle||!source?.id||!source.source||!(source.centerToEnd>0)||!(bend.radiusMm>0)||!Number.isFinite(source.odMm)||Math.abs(source.odMm-start.spec.odMm)>1e-6||Math.abs(source.centerToEnd-bend.radiusMm*Math.tan(step.bendAngle*Math.PI/360))>1e-6)
    return result(capture,[],['Exact physical catalogue elbow missing for '+step.bendAngle+'°; no automatic connection made. Ordinary drafting remains available.']);
   if(source.wallThicknessMm>0&&start.spec.wallThicknessMm>0&&Math.abs(source.wallThicknessMm-start.spec.wallThicknessMm)>1e-6)return result(capture,[],['Catalogue elbow wall differs from source pipe; select matching physical fitting']);
   if(route.specTemplateId)warnings.push(...catalogueRouteClassWarnings(source,{id:route.specTemplateId,values:route.specBase??route.spec},step.bendAngle));
   payload.bend=bend;
  }
  commands.push(createCommand(CommandTypes.ROUTE_SEGMENT_ADD,payload,{source:'terminal-routing'}));nodeId=nextId;
 }
 // Unbound external geometry cannot be automatically trimmed at the source.
 if(steps[0]?.bendAngle&&capture.components.some(x=>(x.attributes?.ROUTE_ID===route.id||x.metadata?.source?.routeId===route.id)&&!fittingRefs(x).length))
  return result(capture,[],['Inlet has unbound external geometry; enter a positive inlet lead or use manual drafting']);
 let prepared;
 try{prepared=commands.length?prepareRouteCommand({id:route.id,original:route,commands}):{route,warnings:[]};}
 catch(error){return result(capture,[],[error.message]);}
 const added=(prepared.route.engineering||[]).slice((route.engineering||[]).length);
 if(added.some(x=>x.warning||!x.ports)||added.length!==steps.filter(s=>s.bendAngle).length)
  return result(capture,[],[...new Set([...added.map(x=>x.warning).filter(Boolean),...(prepared.warnings||[]),'Physical elbow takeout is unresolved; no automatic connection made'])]);
 const endpoint=prepared.route.nodes.find(n=>n.id===nodeId);
 if(!endpoint||Math.hypot(endpoint.x-end.p.x,endpoint.y-end.p.y,endpoint.z-end.p.z)>1e-6)
  return result(capture,[],['Prepared route did not reach the selected terminal']);
 if(end.component){
  const bound=bindAuthoredNozzle(end.component,{routeId:route.id,nodeId}),warning=nozzleBindingWarning(bound,prepared.route);
  if(warning)return result(capture,[],[warning]);
  return {...result(capture,prepared.route===route?[]:[prepared.route],warnings),components:[bound]};
 }
 const link={id:c.connectionId||uid('connection'),a:{routeId:route.id,nodeId},b:{...c.b},gapAtLink:Math.hypot(endpoint.x-end.p.x,endpoint.y-end.p.y,endpoint.z-end.p.z)};
 if(capture.connections.some(l=>l.id===link.id))throw Error('Connection identity collision');
 return result(capture,prepared.route===route?[]:[prepared.route],warnings,[...capture.connections,link]);
}
// Axial cut/extend holds the other endpoint and actual attachment stations.
// It is intentionally not a generic stretch of a linked/fitting-bound port.
export function prepareTerminalTrim(capture){
 const c=capture.command,model=modelOf(capture);let frame;
 try{frame=terminalFrame(model,{routeId:c.routeId,nodeId:c.nodeId},{allowProvisional:true});}catch(error){return result(capture,[],[error.message]);}
 const {route,segment,p,other,axis}=frame,requested=String(c.lengthMm??'').trim()===''?NaN:Number(c.lengthMm);
 if(segment.id!==c.segmentId||p.fixed||p.locked||segment.fixed||segment.locked||!Number.isFinite(requested)||requested<=1e-6)
  return result(capture,[],['Choose an unrestrained terminal and a positive physical pipe length']);
 if(capture.components.some(x=>(x.attributes?.ROUTE_ID===route.id||x.metadata?.source?.routeId===route.id)&&!fittingRefs(x).length))
  return result(capture,[],['Unbound external component retained; use explicit connected editing']);
 const next=copyRouteNodes(route,[p.id],n=>({...n,x:other.x+axis.x*requested,y:other.y+axis.y*requested,z:other.z+axis.z*requested,...([p,other].some(v=>v.elevationBasis==='UNRESOLVED')?{elevationBasis:'UNRESOLVED'}:{})}));
 const deps=routeDependencies(route),edits=[],warnings=[],before=segment.from===p.id?[p,other]:[other,p],moved=next.nodes[deps.nodes.get(p.id)],after=segment.from===p.id?[moved,other]:[other,moved];
 for(const id of deps.bySegment.get(segment.id)||[]){
  const i=deps.attachments.get(id),e=route.engineering[i],f=e.anchor?.fraction;
  if(!Number.isFinite(f))return result(capture,[],['Existing attachment station is unresolved; use manual geometry editing']);
  const point=Object.fromEntries(['x','y','z'].map(k=>[k,before[0][k]+(before[1][k]-before[0][k])*f]));
  if(before.some(n=>n.elevationBasis==='UNRESOLVED'))point.elevationBasis='UNRESOLVED';
  const updated=preserveStation(e,point,after,[segment],'Attachment outside resized pipe; original station retained as unresolved');
  if(!updated.anchor)warnings.push(id+': '+updated.warning);
  edits.push([i,updated]);
 }
 return result(capture,[edits.length?{...next,engineering:replaceFixedRecords(route.engineering,edits)}:next],warnings);
}
