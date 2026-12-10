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
 if(Math.abs(delta)<=EPS)return {ok:true,nodes:route.nodes,engineering:route.engineering};
 if(hasUnboundRouteComponents)return reject('Route has unbound external components');
 const shifts=placementMode==='inlet'?[0,delta]:placementMode==='outlet'?[-delta,0]:[-delta/2,delta/2];
 if(type==='TEE'||old.type==='TEE'){
  const branch=routeNode(route,ports.branch,index),branchLength=Number(payload.branchLength??payload.branchCenterToEnd),centre=point(a,axis,span/2);
  if(type!=='TEE'||old.type!=='TEE'||placementMode!=='centre'||!branch||!(branchLength>EPS)||Math.abs(length(sub(branch,centre))-branchLength)>EPS)return reject('Connected tee branch requires explicit branch placement');
  if(old.payload?.branchSize&&payload.branchSize&&String(old.payload.branchSize)!==String(payload.branchSize))return reject('Tee branch specification differs');
 }
 const changes=[],affected=[];
 for(const [i,p] of [a,b].entries()){
  if(Math.abs(shifts[i])<=EPS)continue;
  if(p.fixed||p.locked||protectedPorts.includes(p.id)||(index.byNode.get(p.id)||[]).some(id=>id!==old.id))return reject('Run port is linked or shared with another component');
  const incident=index.incident.get(p.id)||[];
  if(incident.length!==1)return reject('Run port needs exactly one adjacent straight pipe');
  const seg=routeSegment(route,incident[0],index);
  if(!seg||seg.kind&&seg.kind!=='PIPE')return reject('Adjacent span is not a pipe');
  if(seg.fixed||seg.locked)return reject('Adjacent pipe is fixed or locked');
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
 return {ok:true,nodes,engineering:replaceFixedRecords(route.engineering,edits),warnings};
}
