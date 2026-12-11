import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {routeDependencies,routeNode,routeSegment} from './route-dependencies.js';
import {preserveStation} from './attachment-station-remap.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
const EPS=1e-6;
const sub=(a,b)=>[a.x-b.x,a.y-b.y,a.z-b.z],dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),length=v=>Math.hypot(...v);
const point=(a,v,k)=>({...a,x:a.x+v[0]*k,y:a.y+v[1]*k,z:a.z+v[2]*k});
const xyz=p=>({x:p.x,y:p.y,z:p.z});
// Local fit only: leave original geometry editable if a network relocation is needed.
export function planReplacementFit(route,old,payload,{placementMode,protectedPorts=[],hasUnboundRouteComponents=false}={}){
 const reject=reason=>({ok:false,reason,nodes:route.nodes,engineering:route.engineering});
 if(placementMode==='auto'){
  const attempts=['centre','inlet','outlet'].map(mode=>({mode,result:planReplacementFit(route,old,payload,{placementMode:mode,protectedPorts,hasUnboundRouteComponents})}));
  // Prefer feasible placement retaining all stations; use centre first only on a tie.
  const viable=attempts.filter(a=>a.result.ok).sort((a,b)=>(a.result.warnings?.length||0)-(b.result.warnings?.length||0));
  if(viable.length)return {...viable[0].result,selectedMode:viable[0].mode};
  return reject('No feasible local placement: '+attempts.map(a=>a.mode+': '+a.result.reason).join('; '));
 }
 if(!['inlet','centre','outlet'].includes(placementMode))return reject('Existing ports retained by placement choice');
 const index=routeDependencies(route),ports=old.ports||{},a=routeNode(route,ports.runIn,index),b=routeNode(route,ports.runOut,index);
 const target=Number(payload.length??payload.faceToFaceMm),span=a&&b?length(sub(b,a)):0;
 if(!(Number.isFinite(target)&&target>EPS&&span>EPS))return reject('Finite run ports and nominal length required for local fit');
 const type=String(payload.component||old.type),subtype=String(payload.subtype||'').toUpperCase();
 if(type==='FLANGE'&&subtype==='BLIND'||old.type==='FLANGE'&&String(old.payload?.subtype||'').toUpperCase()==='BLIND')return reject('Blind flange closure needs explicit endpoint topology');
 if(type==='REDUCER'||old.type==='REDUCER')return reject('Reducer outlet specification and offset require dedicated network fitting');
 if(!['VALVE','FLANGE','TEE'].includes(type)||!['VALVE','FLANGE','TEE'].includes(old.type))return reject('Component needs a dedicated placement operation');
 if(old.payload?.size&&payload.size&&String(old.payload.size)!==String(payload.size))return reject('Nominal size differs from existing fitting');
 const axis=sub(b,a).map(v=>v/span),delta=target-span;
 if(hasUnboundRouteComponents)return reject('Route has unbound external components');
 const shifts=placementMode==='inlet'?[0,delta]:placementMode==='outlet'?[-delta,0]:[-delta/2,delta/2];
 let branchEdit=null;
 if(type==='TEE'||old.type==='TEE'){
  const branch=routeNode(route,ports.branch,index),branchLength=Number(payload.branchLength??payload.branchCenterToEnd),centre=point(a,axis,span/2);
  if(type!=='TEE'||old.type!=='TEE'||!branch||!(branchLength>EPS))return reject('Connected tee branch requires explicit branch placement');
  if(old.payload?.branchSize&&payload.branchSize&&String(old.payload.branchSize)!==String(payload.branchSize))return reject('Tee branch specification differs');
  const radial=sub(branch,centre),radialLength=length(radial);if(radialLength<=EPS||Math.abs(dot(radial,axis))>EPS)return reject('Existing tee branch is not perpendicular to run');
  const direction=radial.map(x=>x/radialLength),newCentre=point(centre,axis,(shifts[0]+shifts[1])/2),targetBranch={...branch,...xyz(point(newCentre,direction,branchLength))};
  for(const sid of index.incident.get(branch.id)||[]){const s=routeSegment(route,sid,index);if(!s)continue;const spec=effectivePipeSpecification(route,s);if(payload.branchOdMm>0&&spec.odMm>0&&Math.abs(payload.branchOdMm-spec.odMm)>EPS)return reject('Tee branch outside diameter differs from adjacent pipe');}
  if(length(sub(targetBranch,branch))>EPS){
   if(branch.fixed||branch.locked||protectedPorts.includes(branch.id)||(index.byNode.get(branch.id)||[]).some(id=>id!==old.id))return reject('Tee branch port is fixed or linked');
   const incident=index.incident.get(branch.id)||[];if(incident.length>1)return reject('Tee branch needs a single straight adjacent span');
   if(incident.length){const seg=routeSegment(route,incident[0],index),other=seg&&routeNode(route,seg.from===branch.id?seg.to:seg.from,index);if(!seg||!other||seg.fixed||seg.locked||seg.kind&&seg.kind!=='PIPE')return reject('Tee branch adjacent pipe is not movable');
    const v=sub(other,targetBranch),along=dot(v,direction);if(along<=EPS||length(v.map((x,i)=>x-along*direction[i]))>EPS)return reject('Tee branch adjustment would rotate or collapse its straight pipe');
    const spec=effectivePipeSpecification(route,seg);if(payload.branchOdMm>0&&spec.odMm>0&&Math.abs(payload.branchOdMm-spec.odMm)>EPS)return reject('Tee branch outside diameter differs from adjacent pipe');
    const start=routeNode(route,seg.from,index),end=routeNode(route,seg.to,index);branchEdit={branch,targetBranch,affected:{seg,start,end,nextStart:seg.from===branch.id?targetBranch:start,nextEnd:seg.to===branch.id?targetBranch:end}};
   }else branchEdit={branch,targetBranch};
  }
 }
 const changes=[],affected=[];
 if(branchEdit){changes.push([index.nodes.get(branchEdit.branch.id),branchEdit.targetBranch]);if(branchEdit.affected)affected.push(branchEdit.affected);}
 for(const [i,p] of [a,b].entries()){
  for(const sid of index.incident.get(p.id)||[]){const s=routeSegment(route,sid,index);if(!s)continue;const spec=effectivePipeSpecification(route,s);if(payload.odMm>0&&spec.odMm>0&&Math.abs(payload.odMm-spec.odMm)>EPS)return reject('Replacement OD differs from adjacent pipe');}
  if(Math.abs(shifts[i])<=EPS)continue;
  if(p.fixed||p.locked||protectedPorts.includes(p.id)||(index.byNode.get(p.id)||[]).some(id=>id!==old.id))return reject('Run port is linked or shared with another component');
  const incident=index.incident.get(p.id)||[];
  if(incident.length!==1)return reject('Run port needs exactly one adjacent straight pipe');
  const seg=routeSegment(route,incident[0],index);
  if(!seg||seg.kind&&seg.kind!=='PIPE')return reject('Adjacent span is not a pipe');
  if(seg.fixed||seg.locked)return reject('Adjacent pipe is fixed or locked');
  const spec=effectivePipeSpecification(route,seg);if(payload.odMm>0&&spec.odMm>0&&Math.abs(payload.odMm-spec.odMm)>EPS)return reject('Replacement OD differs from adjacent pipe');
  const other=routeNode(route,seg.from===p.id?seg.to:seg.from,index);
  if(!other)return reject('Adjacent pipe endpoint missing');
  const v=sub(other,p),sign=i===0?-1:1,along=dot(v,axis),off=length(v.map((x,k)=>x-along*axis[k]));
  if(off>EPS||sign*along<=EPS)return reject('Adjacent span is not collinear on the expected side');
  const moved=point(p,axis,shifts[i]);
  if(sign*dot(sub(other,moved),axis)<=EPS)return reject('Insufficient straight pipe length for replacement');
  changes.push([index.nodes.get(p.id),moved]);
  const start=routeNode(route,seg.from,index),end=routeNode(route,seg.to,index);
  affected.push({seg,start,end,nextStart:seg.from===p.id?moved:start,nextEnd:seg.to===p.id?moved:end});
 }
 const nodes=replaceFixedRecords(route.nodes,changes),edits=[],warnings=[];
 for(const {seg,start,end,nextStart,nextEnd} of affected)for(const id of index.bySegment.get(seg.id)||[]){
  if(id===old.id)continue;
  const j=index.attachments.get(id),e=route.engineering[j],t=e.anchor?.fraction;
  if(!Number.isFinite(t))return reject('Attached component station is unresolved');
  const at=xyz(point(start,sub(end,start),t)),next=preserveStation(e,at,[nextStart,nextEnd],[seg],'Attachment lies outside resized pipe; retained at original station');
  if(!next.anchor)warnings.push(e.id+': '+next.warning);
  edits.push([j,next]);
 }
 return {ok:true,nodes,engineering:replaceFixedRecords(route.engineering,edits),warnings,selectedMode:placementMode};
}
