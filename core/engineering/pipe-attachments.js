import {inheritElevation,elevationUnresolved} from '../../editor/route-elevation.js';
import {projectPointOnSegment3D} from './segment-spatial-index.js';
import {routeDependencies} from './route-dependencies.js';
import {radialFittingDirection,teeBranchDirection} from './fitting-direction.js';
import {teePlacementWarning,isObliqueBranch} from './tee-placement.js';
import {supportRestraints,editSupportRestraints} from './support-restraints.js';
export {supportRestraints} from './support-restraints.js';
import {physicalGeometryFields} from './physical-dimensions.js';
import {insertCatalogueOutlet,resolveCatalogueOutlet} from './catalogue-branch-outlet.js';
import {createRouteNode,createRouteSegment} from '../../editor/route-contract.js';
import {classifySegmentOrientation} from '../../editor/route-metrics.js';
const EPS=1e-6;
const uid=()=>globalThis.crypto?.randomUUID?.()||'eng-'+Date.now()+'-'+Math.random();
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const add=(a,b,k)=>({x:a.x+b.x*k,y:a.y+b.y*k,z:a.z+b.z*k});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const mag=a=>Math.hypot(a.x,a.y,a.z);
const unit=a=>{const l=mag(a);return l>EPS?{x:a.x/l,y:a.y/l,z:a.z/l}:null;};
const xyz=p=>({x:p.x,y:p.y,z:p.z});
const offsetPoint=(p,record)=>{const d=record.type==='SUPPORT'&&record.anchor?.offsetMm;return d&&[d.x,d.y,d.z].every(Number.isFinite)?add(p,d,1):p;};
export function createAttachmentLookup(route){
  return {nodes:new Map(route.nodes.map(n=>[n.id,n])),segments:new Map(route.segments.map(s=>[s.id,s]))};
}
export function segmentFrame(route,segmentId,lookup){
  const segment=lookup?lookup.segments.get(segmentId):route.segments.find(s=>s.id===segmentId);
  const a=lookup?lookup.nodes.get(segment?.from):route.nodes.find(n=>n.id===segment?.from),b=lookup?lookup.nodes.get(segment?.to):route.nodes.find(n=>n.id===segment?.to);
  const axis=a&&b?unit(sub(b,a)):null;
  return axis?{segment,a,b,axis,length:mag(sub(b,a))}:null;
}
// The selected flat side defines the actual radial center offset. Walk the
// downstream connected subgraph, excluding the selected span, before making
// any mutation. External constraints and cycles retain the fitting unresolved.
function eccentricPlan(route,f,payload,access){
 const dims=physicalGeometryFields({...route.spec,...f.segment.properties,...payload,custom:{...route.spec?.custom,...f.segment.properties?.custom,...payload.custom}}),large=dims.odMm,small=dims.reducerSmallOdMm;
 const direction=radialFittingDirection(f.axis,payload.eccentricDirection??payload.eccentricFacing);
 if(!direction||!(large>small&&small>0&&dims.wallThicknessMm>0&&dims.wallThicknessMm<large/2&&dims.reducerSmallWallThicknessMm>0&&dims.reducerSmallWallThicknessMm<small/2))return {warning:'Eccentric reducer retained unresolved: specify flat side, actual ODs and wall thicknesses'};
 if(!payload.branchSize)return {warning:'Eccentric reducer retained unresolved: specify downstream nominal size'};
 const index=access?.index||routeDependencies(route),get=access?.get||((kind,id)=>route[kind]?.[(kind==='nodes'?index.nodes:kind==='segments'?index.segments:index.attachments).get(id)]);
 const moved=new Set([f.b.id]),queue=[f.b.id];
 function visit(id){if(!moved.has(id)){moved.add(id);queue.push(id);}}
 for(let i=0;i<queue.length;i++){const id=queue[i];
  for(const sid of index.incident.get(id)||[]){if(sid===f.segment.id)continue;const s=get('segments',sid);visit(s.from===id?s.to:s.from);}
  for(const eid of index.byNode.get(id)||[]){const e=get('engineering',eid);for(const n of Object.values(e?.ports||{}))visit(n);}
 }
 if(moved.has(f.a.id)||payload.hasUnboundRouteComponents||queue.some(id=>(payload.protectedPorts||[]).includes(id)))return {warning:'Eccentric reducer retained unresolved: downstream loop or external attachment requires an explicit network relocation'};
 return {moved,offset:add({x:0,y:0,z:0},direction,(large-small)/2),axis:f.axis,dims};
}
function shiftEccentricSuffix(route,plan,hostId,access){
 const index=access?.index||routeDependencies(route),point=p=>p&&[p.x,p.y,p.z].every(Number.isFinite)?{...p,...add(p,plan.offset,1)}:p;
 route.nodes=route.nodes.map(n=>plan.moved.has(n.id)?point(n):n);
 route.engineering=route.engineering.map(e=>{
  const s=route.segments[index.segments.get(e.anchor?.segmentId)],ports=Object.values(e.ports||{});
  if(!(ports.length?ports.every(id=>plan.moved.has(id)):s&&s.id!==hostId&&plan.moved.has(s.from)&&plan.moved.has(s.to)))return e;
  const next={...e,lastPoint:point(e.lastPoint),payload:{...e.payload}};for(const k of ['point','origin','ep1','ep2','cp','bp'])if(next.payload[k])next.payload[k]=point(next.payload[k]);return next;
 });
}
// Propagate the authored outlet size along matching directed pipe records only.
 // An explicit local specification is a boundary, not a value to overwrite.
function reducerOutletPlan(route,frame,payload,access){
 const known=v=>Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
 const values={size:payload.branchSize,odMm:known(payload.reducerSmallOdMm),wallThicknessMm:known(payload.reducerSmallWallThicknessMm)};
 const index=access?.index||routeDependencies(route),get=access?.get||((kind,id)=>route[kind]?.[(kind==='nodes'?index.nodes:kind==='segments'?index.segments:index.attachments).get(id)]);
 const pending=[frame.b.id],seen=new Set([frame.b.id]),ids=new Set(),warnings=[];
 for(let i=0;i<pending.length;i++){
  const node=pending[i];
  for(const sid of index.incident.get(node)||[]){
   if(sid===frame.segment.id)continue;
   const s=get('segments',sid);if(!s||s.from!==node||s.kind&&s.kind!=='PIPE')continue;
   const p=s.properties||{},custom=p.custom||{},actual=physicalGeometryFields(p);
   const explicit=Object.hasOwn(p,'size')||['odMm','wallThicknessMm','OD_MM','OUTSIDE-DIAMETER'].some(k=>Object.hasOwn(p,k)||Object.hasOwn(custom,k));
   const matches=(!Object.hasOwn(p,'size')||String(p.size)===String(values.size))&&(!['odMm','OD_MM','OUTSIDE-DIAMETER'].some(k=>Object.hasOwn(p,k)||Object.hasOwn(custom,k))||(actual.odMm??null)===values.odMm)&&(!Object.hasOwn(p,'wallThicknessMm')&&!Object.hasOwn(custom,'wallThicknessMm')||(actual.wallThicknessMm??null)===values.wallThicknessMm);
   if(explicit&&!matches){warnings.push('Explicit downstream pipe specification retained: '+s.id+'; verify reducer outlet transition');continue;}
   if(seen.has(s.to)){warnings.push('Cyclic downstream pipe retained; verify reducer outlet transition');continue;}
   ids.add(s.id);seen.add(s.to);pending.push(s.to);
  }
 }
 return {values,ids,warnings};
}
export function insertPipeAttachment(route,payload,access=null){
  const f=segmentFrame(route,payload.segmentId,access?.frame);
  if(!f)throw Error('Selected pipe segment no longer exists');
  const type=String(payload.component||'').toUpperCase(),id=payload.id||uid();
  if(type==='OLET'&&payload.outlet)return insertCatalogueOutlet(route,f,{...payload,id},access?.index);
  const requestedPoint=payload.point??payload.origin,hasStation=payload.stationMm!==''&&payload.stationMm!=null;
  const projected=!hasStation&&requestedPoint?projectPointOnSegment3D(requestedPoint,f.a,f.b):null;
  if(!hasStation&&requestedPoint&&!projected)throw Error('Pipe attachment point requires finite XYZ');
  const station=hasStation?Number(payload.stationMm):projected?.station??f.length/2;
  if(!Number.isFinite(station)||station<0||station>f.length)throw Error('Station must be within the selected pipe');
  const point=inheritElevation(add(f.a,f.axis,station),f.a,f.b);
  const record={id,type,payload:{...payload,id,routeId:route.id},anchor:{segmentId:f.segment.id,fraction:station/f.length},lastPoint:point};
  route.engineering ||= [];
  if(access?access.get('engineering',id):route.engineering.some(e=>e.id===id))throw Error('Duplicate attached component ID');
  if(type==='SUPPORT'){
    record.restraints=supportRestraints(payload.supportType||payload.subtype);
    route.engineering.push(record);return record;
  }
  if(!['VALVE','FLANGE','TEE','REDUCER'].includes(type))throw Error('Unsupported inline fitting');
  const hostSize=String(f.segment.properties?.size??route.spec?.size??'').trim().toUpperCase();
  const sourceNominal=String(hostSize.startsWith('NPS')?payload.catalogueNominalNps??'':payload.catalogueNominalDn??'').trim().toUpperCase();
  if(payload.catalogueRecordId&&hostSize&&sourceNominal&&hostSize.replace(/^(DN|NPS)\s*/,'')!==sourceNominal){record.warning='Catalogue nominal size differs from host; fitting retained at station, pipe not cut';route.engineering.push(record);return record;}
  const length=Number(payload.length),branchLength=Number(payload.branchLength||payload.branchCenterToEnd),branch=type==='TEE'?teeBranchDirection(f.axis,payload.branchDirection??payload.facing):null;
  // Missing or incompatible catalog geometry is kept as an unresolved
  // engineering object. Never invent a dimension or cut the host pipe.
  if(!(length>EPS)||station-length/2<=EPS||station+length/2>=f.length-EPS||
     (type==='TEE'&&(!(branchLength>EPS)||!branch))||(type==='FLANGE'&&String(payload.subtype).toUpperCase()==='BLIND')){
    record.warning='Unresolved fitting dimensions, branch direction or available pipe length; pipe not cut';
    route.engineering.push(record);return record;
  }
  if(type==='TEE'&&isObliqueBranch(f.axis,branch)){
    const dims=physicalGeometryFields({...route.spec,...f.segment.properties,...payload,custom:{...route.spec?.custom,...f.segment.properties?.custom,...payload.custom}});
    const warning=teePlacementWarning(point,f.axis,branch,length,branchLength,dims);
    if(warning){record.warning=warning+'; pipe not cut';route.engineering.push(record);return record;}
  }
  const outlet=type==='REDUCER'&&payload.branchSize?reducerOutletPlan(route,f,payload,access):null;
  const eccentric=type==='REDUCER'&&String(payload.subtype||'').toUpperCase().includes('ECC'),plan=eccentric?eccentricPlan(route,f,payload,access):null;
  if(plan?.warning){record.warning=plan.warning;route.engineering.push(record);return record;}
  if(plan){Object.assign(record.payload,plan.dims,{reducerAxis:plan.axis});shiftEccentricSuffix(route,plan,f.segment.id,access);}
  const a=add(point,f.axis,-length/2),b0=add(point,f.axis,length/2),b=plan?add(b0,plan.offset,1):b0;
  const n1=inheritElevation(createRouteNode(uid(),a.x,a.y,a.z),f.a,f.b),n2=inheritElevation(createRouteNode(uid(),b.x,b.y,b.z),f.a,f.b);
  const s1={...f.segment,id:uid(),to:n1.id,orientation:classifySegmentOrientation(f.a,n1)};
  const s2={...f.segment,id:uid(),from:n2.id,orientation:classifySegmentOrientation(n2,plan?add(f.b,plan.offset,1):f.b)};
  // Keep the existing route end as the last node for LINE continuation.
  route.nodes.splice(Math.max(0,route.nodes.length-1),0,n1,n2);
  route.segments.splice(access?access.index.segments.get(f.segment.id):route.segments.indexOf(f.segment),1,s1,s2);
  record.anchor=null;record.ports={runIn:n1.id,runOut:n2.id};
  if(type==='TEE'){
    const p=add(point,branch,branchLength),n=inheritElevation(createRouteNode(uid(),p.x,p.y,p.z),f.a,f.b);
    route.nodes.splice(Math.max(0,route.nodes.length-1),0,n);
    record.ports.branch=n.id;record.branchDirection=branch;
  }
  record.sourceSegmentId=f.segment.id;
  // Rehome existing supports on either remaining pipe. Those within the
  // fitting face-to-face span are retained as unresolved, not silently moved.
  for(const e of access?(access.index.bySegment.get(f.segment.id)||[]).map(id=>route.engineering[access.index.attachments.get(id)]):route.engineering){
    if(e.anchor?.segmentId!==f.segment.id)continue;
    const d=e.anchor.fraction*f.length;
    if(d<=station-length/2){e.anchor={...e.anchor,segmentId:s1.id,fraction:d/(station-length/2)};}
    else if(d>=station+length/2){e.anchor={...e.anchor,segmentId:s2.id,fraction:(d-station-length/2)/(f.length-station-length/2)};if(plan){e.lastPoint=offsetPoint(add(add(f.a,f.axis,d),plan.offset,1),e);if(e.payload?.point)e.payload={...e.payload,point:e.lastPoint};}}
    else{e.lastPoint=offsetPoint(add(f.a,f.axis,d),e);e.anchor=null;e.warning='Attachment lies within inserted fitting; reattach to pipe';}
  }
  if(outlet){
    s2.properties={...s2.properties,...outlet.values};
    // Existing downstream overrides unrelated to size/wall remain intact.
    route.segments=route.segments.map(s=>outlet.ids.has(s.id)?{...s,properties:{...s.properties,...outlet.values}}:s);
    if(outlet.warnings.length)record.warning=outlet.warnings.join('; ');
  }
  route.engineering.push(record);return record;
}
export function extendTeeBranch(route,{id,dx,dy,dz,nodeId,segmentId},access=null){
  const record=access?access.get('engineering',id):route.engineering?.find(e=>e.id===id&&e.type==='TEE'),port=record?.type==='TEE'?record.ports?.branch:null;
  const a=access?access.get('nodes',port):route.nodes.find(n=>n.id===port);
  if(!a)throw Error('Tee branch port unresolved');
  if(access?(access.index.incident.get(port)||[]).length:route.segments.some(s=>s.from===port||s.to===port))throw Error('Branch already connected; continue from its pipe end');
  const delta={x:Number(dx),y:Number(dy),z:Number(dz)};
  if(![delta.x,delta.y,delta.z].every(Number.isFinite)||mag(delta)<=EPS)throw Error('Enter a nonzero XYZ branch displacement');
  const p=add(a,delta,1),b=inheritElevation(createRouteNode(nodeId||uid(),p.x,p.y,p.z),a);
  const segment=createRouteSegment(segmentId||uid(),a.id,b.id,'PIPE',classifySegmentOrientation(a,b));
  segment.properties={size:record.payload.branchSize??null,odMm:record.payload.branchOdMm??null,wallThicknessMm:record.payload.branchWallThicknessMm??null};
  route.nodes.push(b);route.segments.push(segment);
  return segment;
}
// Explicit healing only when the adjacent straight pipes are compatible and
// the branch is unused. Otherwise keep an open gap and the original geometry.
export function removePipeAttachment(route,id,{heal=false}={},access=null){
  const record=access?access.get('engineering',id):route.engineering?.find(e=>e.id===id);
  if(!record)return false;
  if(heal&&record.ports){
    const {runIn,runOut,branch}=record.ports;
    const ports=[runIn,runOut,branch].filter(Boolean);
    const touches=access?[...new Set(ports.flatMap(n=>access.index.incident.get(n)||[]))].map(id=>access.get('segments',id)):route.segments.filter(s=>ports.some(n=>s.from===n||s.to===n));
    const left=touches.filter(s=>s.to===runIn),right=touches.filter(s=>s.from===runOut);
    const otherPort=access?ports.some(n=>(access.index.byNode.get(n)||[]).some(other=>other!==id)):route.engineering.some(e=>e!==record&&e.ports&&Object.values(e.ports).some(n=>ports.includes(n)));
    if(left.length!==1||right.length!==1||touches.length!==2||otherPort)return false;
    const l=segmentFrame(route,left[0].id,access?.frame),r=segmentFrame(route,right[0].id,access?.frame);
    if(!l||!r||dot(l.axis,r.axis)<1-1e-8||JSON.stringify(l.segment.properties||{})!==JSON.stringify(r.segment.properties||{}))return false;
    const bridge=sub(r.a,l.b),bridgeAxis=unit(bridge);
    if(!bridgeAxis||dot(bridgeAxis,l.axis)<1-1e-8)return false;
    const merged={...l.segment,id:uid(),to:r.b.id,orientation:classifySegmentOrientation(l.a,r.b)};
    const total=mag(sub(r.b,l.a)),offset=mag(sub(r.a,l.a));
    if(total<=EPS)return false;
    for(const e of access?[...new Set([l.segment.id,r.segment.id].flatMap(s=>access.index.bySegment.get(s)||[]))].map(id=>route.engineering[access.index.attachments.get(id)]):route.engineering){
      if(e.anchor?.segmentId===l.segment.id)e.anchor={...e.anchor,segmentId:merged.id,fraction:e.anchor.fraction*l.length/total};
      else if(e.anchor?.segmentId===r.segment.id)e.anchor={...e.anchor,segmentId:merged.id,fraction:(offset+e.anchor.fraction*r.length)/total};
    }
    const index=route.segments.indexOf(l.segment);
    route.segments=route.segments.filter(s=>s!==l.segment&&s!==r.segment);route.segments.splice(index,0,merged);
    route.nodes=route.nodes.filter(n=>![runIn,runOut,branch].includes(n.id));
  }
  route.engineering=route.engineering.filter(e=>e.id!==id);
  return true;
}
export function setSupportRestraint(route,payload){
 const record=route.engineering?.find(e=>e.id===payload.id&&e.type==='SUPPORT');
 if(!record)throw Error('Support no longer exists');
 record.restraints=editSupportRestraints(record.restraints,payload);
}
export function remapSplitAttachments(route,oldId,first,second,splitFraction){
  if(!(splitFraction>0&&splitFraction<1))return;
  for(const e of route.engineering||[]){
    if(e.anchor?.segmentId!==oldId)continue;
    const t=e.anchor.fraction;
    e.anchor=t<=splitFraction?{...e.anchor,segmentId:first.id,fraction:t/splitFraction}:{...e.anchor,segmentId:second.id,fraction:(t-splitFraction)/(1-splitFraction)};
  }
}
export function resolvePipeAttachment(route,record,lookup=createAttachmentLookup(route)){
  if(record.type==='OLET'&&record.payload?.outletProfile==='AUTHORED_STRAIGHT_BORE')return resolveCatalogueOutlet(route,record);
  const nodes=lookup.nodes;
  if(record.ports){
    const a=nodes.get(record.ports.runIn),b=nodes.get(record.ports.runOut),branch=nodes.get(record.ports.branch);
    if(a&&record.closure?.kind==='ASSEMBLY_BLIND'){
      const prev=(route.engineering||[]).find(e=>e.payload?.assemblyId===record.payload.assemblyId&&e.payload?.assemblyRole==='GASKET'&&e.ports?.runOut===a.id),other=prev&&nodes.get(prev.ports.runIn),axis=other&&unit(sub(a,other)),t=Number(record.closure.thicknessMm);
      if(!axis||!(t>0))return {origin:xyz(a),ep1:xyz(a),warning:'Terminal blind mating gasket or thickness unresolved'};
      return {origin:add(a,axis,t/2),ep1:xyz(a),ep2:add(a,axis,t),axis,warning:record.warning};
    }
    if(a&&record.closure?.kind==='BLIND_INLET'){
      const deps=routeDependencies(route),ids=deps.incident.get(a.id)||[],seg=ids.length===1&&route.segments[deps.segments.get(ids[0])],other=seg&&nodes.get(seg.from===a.id?seg.to:seg.from),axis=other&&unit(sub(a,other)),thickness=Number(record.payload.flangeThicknessMm);
      if(!axis||!(thickness>0))return {origin:xyz(a),ep1:xyz(a),warning:'Blind closure axis or thickness unresolved'};
      const back=add(a,axis,thickness);return {origin:add(a,axis,thickness/2),ep1:xyz(a),ep2:back,axis,warning:record.warning};
    }
    if(a&&b&&record.type==='ELBOW'){
      const cp=nodes.get(record.ports.center);return cp?{origin:xyz(cp),ep1:xyz(a),ep2:xyz(b),cp:xyz(cp),warning:record.warning}:{origin:record.lastPoint,warning:'Elbow tangent center reference missing'};
    }
    if(a&&b){
      const origin=add(a,sub(b,a),0.5),axis=record.payload.reducerAxis?unit(record.payload.reducerAxis):null,actual=axis?dot(sub(b,a),axis):mag(sub(b,a)),nominal=Number(record.payload.length);
      const warning=[record.warning,Math.abs(actual-nominal)>1e-4?'Fitting port separation differs from nominal length':null].filter(Boolean).join('; ')||undefined;
      return {origin,ep1:xyz(a),ep2:xyz(b),cp:record.type==='TEE'?origin:null,bp:branch?xyz(branch):null,warning};
    }
    return {origin:record.lastPoint,warning:'Fitting port reference missing'};
  }
  if(record.anchor){
    const f=segmentFrame(route,record.anchor.segmentId,lookup);
    if(f){const offset=record.type==='SUPPORT'&&record.anchor.offsetMm,invalid=offset&&(![offset.x,offset.y,offset.z].every(Number.isFinite)||Math.abs(dot(offset,f.axis))>EPS);return {origin:offsetPoint(add(f.a,f.axis,record.anchor.fraction*f.length),record),axis:invalid?null:f.axis,warning:[record.warning,invalid?'Support offset is not transverse to current host; edit explicit station/offset or detach':null].filter(Boolean).join('; ')||undefined};}
  }
  return {origin:record.lastPoint,warning:record.warning||'Pipe attachment unresolved'};
}

// Trimming a pipe to a fitting face is not a general stretch operation.
// Existing support stations stay at their original XYZ position, or become
// unresolved if the new span no longer includes that point.
export function trimSegmentEndpoint(route,index,node,role){
 const segment=route.segments[index],old=segmentFrame(route,segment.id);
 if(!old)throw Error('Missing pipe span during fitting trim');
 node=inheritElevation(node,old.a,old.b);
 const next={...segment,[role]:node.id},from=role==='from'?node:old.a,to=role==='to'?node:old.b,d=sub(to,from),length=mag(d),axis=unit(d);
 next.orientation=classifySegmentOrientation(from,to);
 route.nodes.push(node);route.segments[index]=next;
 for(const [i,e] of (route.engineering||[]).entries()){
  if(e.anchor?.segmentId!==segment.id)continue;
  const stationPoint=inheritElevation(add(old.a,old.axis,e.anchor.fraction*old.length),old.a,old.b),point=offsetPoint(stationPoint,e),delta=sub(stationPoint,from),station=axis?dot(delta,axis):NaN,off=axis?mag(add(delta,axis,-station)):Infinity;
  const valid=length>EPS&&station>=-EPS&&station<=length+EPS&&off<=EPS;
  route.engineering[i]={...e,lastPoint:point,anchor:valid?{...e.anchor,segmentId:segment.id,fraction:Math.max(0,Math.min(1,station/length))}:null,...(!valid?{warning:'Attachment lies outside trimmed pipe; reattach to pipe'}:{})};
 }
}
