import {finitePipeEnvelope} from './finite-pipe-envelope.js';
import {explicitOutsideDiameter} from './physical-dimensions.js';
const axes=['x','y','z'],key=(r,n)=>JSON.stringify([r,n]),finite=p=>p&&axes.every(k=>Number.isFinite(p[k]));
const sub=(a,b)=>axes.map(k=>a[k]-b[k]),dot=(a,b)=>a.reduce((v,n,i)=>v+n*b[i],0);
const clamp=t=>Math.max(0,Math.min(1,t));
export function segmentDistance(a,b,c,d){
 const u=sub(b,a),v=sub(d,c),w=sub(a,c),A=dot(u,u),B=dot(u,v),C=dot(v,v),D=dot(u,w),E=dot(v,w);
 const evalAt=(s,t)=>Math.hypot(...w.map((n,i)=>n+s*u[i]-t*v[i]));
 let best=Math.min(evalAt(0,C?clamp(E/C):0),evalAt(1,C?clamp((E+B)/C):0),evalAt(A?clamp(-D/A):0,0),evalAt(A?clamp((B-D)/A):0,1));
 const det=A*C-B*B;
 if(det>1e-12*A*C){const s=(B*E-C*D)/det,t=(A*E-B*D)/det;if(s>=0&&s<=1&&t>=0&&t<=1)best=Math.min(best,evalAt(s,t));}
 return best;
}
const pair=(a,b)=>a<b?JSON.stringify([a,b]):JSON.stringify([b,a]);
const radiusOf=(route,segment)=>{
 const values={...route.spec,...route.spec?.custom,...segment.properties,...segment.properties?.custom};
 const od=explicitOutsideDiameter(values);
 const insulation=Number(values.insulationThickness??0);
 return Number.isFinite(od)&&od>0&&Number.isFinite(insulation)&&insulation>=0?od/2+insulation:null;
};
export class EngineeringDiagnostics{
 constructor(){this.routes=new Map();this.connections=[];this.inline=[];}
 updateRoute(route){this.routes.set(route.id,route);}
 removeRoute(id){this.routes.delete(id);}
 updateInline(c){this.inline=c;}
 updateConnections(c){this.connections=c;}
 async result({maxComparisons=2000000,maxRows=2000,yieldControl=async()=>{}}={}){
  const nodes=new Map(),degree=new Map(),parent=new Map(),pipes=[],rows=[],counts={},links=new Set();
  let comparisons=0,missingOD=0,partial=false,processed=0;const envelopeCounts={},envelopeRows=[],direct=new Map(),junctions=new Map();let capsuleCandidates=0;
  const note=(code,routeId,entityId,detail)=>{counts[code]=(counts[code]||0)+1;if(rows.length<maxRows)rows.push({code,routeId,entityId,detail});};
  const root=k=>{let p=k;while(parent.get(p)!==p)p=parent.get(p);while(k!==p){const n=parent.get(k);parent.set(k,p);k=n;}return p;};
  const join=(a,b)=>{if(!nodes.has(a)||!nodes.has(b))return false;const x=root(a),y=root(b);if(x!==y)parent.set(x,y);degree.set(a,degree.get(a)+1);degree.set(b,degree.get(b)+1);return true;};
  for(const route of this.routes.values()){
   for(const n of route.nodes||[]){const k=key(route.id,n.id);if(finite(n)){nodes.set(k,n);degree.set(k,0);parent.set(k,k);}else note('INVALID_NODE',route.id,n.id,'Nonfinite coordinate');}
  }
  for(const route of this.routes.values()){
   const ids=new Set((route.segments||[]).map(s=>s.id));
   for(const s of route.segments||[]){
    const ka=key(route.id,s.from),kb=key(route.id,s.to),a=nodes.get(ka),b=nodes.get(kb);
    if(!join(ka,kb)){note('MISSING_ENDPOINT',route.id,s.id,'Pipe endpoint reference missing');continue;}
    if(Math.hypot(...sub(a,b))<1e-7){note('ZERO_LENGTH',route.id,s.id,'Zero length segment');continue;}
    if(s.kind&&s.kind!=='PIPE')continue;
    const radius=radiusOf(route,s);if(radius===null)missingOD++;
    const rad=radius??0,bounds=axes.map(k=>[Math.min(a[k],b[k])-rad,Math.max(a[k],b[k])+rad]);
    pipes.push({routeId:route.id,id:s.id,a,b,ka,kb,radius,bounds});
   }
   for(const e of route.engineering||[]){
    if(e.ports){
     const ports=Object.values(e.ports).map(n=>key(route.id,n));
     for(let i=1;i<ports.length;i++){if(!join(ports[0],ports[i]))note('MISSING_FITTING_PORT',route.id,e.id,'Fitting port reference missing');else links.add(pair(ports[0],ports[i]));}
     for(let i=0;i<ports.length;i++)for(let j=i+1;j<ports.length;j++)links.add(pair(ports[i],ports[j]));
    }else if(!e.anchor||!ids.has(e.anchor.segmentId)||!Number.isFinite(e.anchor.fraction)||e.anchor.fraction<0||e.anchor.fraction>1)note('UNRESOLVED_ATTACHMENT',route.id,e.id,e.warning||'Pipe station unavailable');
    else if(e.warning)note('ATTACHMENT_WARNING',route.id,e.id,e.warning);
   }
   if(++processed%32===0)await yieldControl();
  }
  for(const l of this.connections){
   const a=key(l.a.routeId,l.a.nodeId),b=key(l.b.routeId,l.b.nodeId);
   if(!join(a,b)){note('BROKEN_LINK',l.a.routeId,l.id,'Linked endpoint missing');continue;}
   links.add(pair(a,b));for(const [x,y] of [[a,b],[b,a]]){if(!direct.has(x))direct.set(x,new Set());direct.get(x).add(y);}const gap=Math.hypot(...sub(nodes.get(a),nodes.get(b)));
   if(gap>0.001)note('CONNECTION_GAP',l.a.routeId,l.id,gap.toFixed(3)+' mm existing gap');
  }
  // Inline source fittings own real physical ports, including each gasket
  // face. Count their internal rigid connectivity rather than report each
  // bound terminal as an isolated/open node. CP is a nonphysical datum.
  const nonphysical=new Set();
  for(const c of this.inline||[]){if(!c.metadata?.stagedPortOwnership)continue;const refs=c.metadata.portRefs||{},physical=['ep1','ep2','bp'].map(k=>refs[k]).filter(Boolean).map(r=>key(r.routeId,r.nodeId));
   const distinct=[...new Set(physical)];if(['OLET','TEE','EQUAL-TEE','REDUCING-TEE'].includes(c.type)){const x=refs.ep1&&key(refs.ep1.routeId,refs.ep1.nodeId),y=refs.ep2&&key(refs.ep2.routeId,refs.ep2.nodeId);if(nodes.has(x)&&nodes.has(y)&&Math.hypot(...sub(nodes.get(x),nodes.get(y)))<=1e-6){for(const a of direct.get(x)||[])for(const b of direct.get(y)||[])if(a!==b)junctions.set(pair(a,b),c.id);}}for(let i=1;i<distinct.length;i++){if(!join(distinct[0],distinct[i]))note('MISSING_FITTING_PORT',null,c.id,'Inline source port reference missing');else links.add(pair(distinct[0],distinct[i]));}
   for(const role of ['center','branchCenter']){const ref=refs[role];if(ref&&distinct.length&&nodes.has(distinct[0])){const k=key(ref.routeId,ref.nodeId);if(nodes.has(k)){nonphysical.add(k);const x=root(k),y=root(distinct[0]);if(x!==y)parent.set(x,y);}}}
  }
  const networks=new Set();
  for(const [k,d] of degree){if(nonphysical.has(k))continue;const [rid,nid]=JSON.parse(k);if(d===0)note('ISOLATED_NODE',rid,nid,'No connected segment or fitting');else{networks.add(root(k));if(d===1)note('OPEN_END',rid,nid,'Open end — may be intentional');}}
  // Sweep-and-prune in the widest coordinate axis. Budget counts candidate
  // comparisons, including rejected broadphase candidates. Partial reports
  // are explicitly marked; never infer that untested geometry is clear.
  const ext=axes.map((_,i)=>{let lo=Infinity,hi=-Infinity;for(const p of pipes){lo=Math.min(lo,p.bounds[i][0]);hi=Math.max(hi,p.bounds[i][1]);}return hi-lo;});
  const axis=ext.indexOf(Math.max(...ext));pipes.sort((a,b)=>a.bounds[axis][0]-b.bounds[axis][0]);
  outer:for(let i=0;i<pipes.length;i++){
   const a=pipes[i];
   for(let j=i+1;j<pipes.length;j++){
    const b=pipes[j];if(b.bounds[axis][0]>a.bounds[axis][1]+1e-7)break;
    if(++comparisons>maxComparisons){partial=true;break outer;}
    if(comparisons%4096===0)await yieldControl();
    if(a.bounds.some((r,k)=>r[1]<b.bounds[k][0]-1e-7||b.bounds[k][1]<r[0]-1e-7))continue;
    let linked=false,junctionId=null;for(const k of [a.ka,a.kb])for(const l of [b.ka,b.kb]){if(k===l||links.has(pair(k,l)))linked=true;if(junctions.has(pair(k,l)))junctionId=junctions.get(pair(k,l));}
    const dist=segmentDistance(a.a,a.b,b.a,b.b);
    if(a.radius!==null&&b.radius!==null){
     const clearance=dist-a.radius-b.radius;if(clearance< -1e-6){capsuleCandidates++;const witness=finitePipeEnvelope(a,b),classification=witness.classification,connectionIntent=linked?'DIRECT_LINK':junctionId?'SOURCE_JUNCTION':'NO_EXPLICIT_LINK';envelopeCounts[classification]=(envelopeCounts[classification]||0)+1;if(envelopeRows.length<maxRows)envelopeRows.push({routeId:a.routeId,entityId:a.id,otherRouteId:b.routeId,otherEntityId:b.id,capsuleOverlapMm:-clearance,connectionIntent,junctionId,...witness});if(!['SEPARATED_FLAT_ENVELOPES','FLAT_END_FACE_CONTACT','RADIAL_TANGENCY'].includes(classification))note('PIPE_OVERLAP',a.routeId,a.id,'Against '+b.routeId+'/'+b.id+' · '+classification+' · detailed material contact not established');}
    }else if(!linked&&dist<1e-6)note('CENTERLINE_INTERSECTION',a.routeId,a.id,'Against '+b.routeId+'/'+b.id+' · OD unavailable');
   }
   if(i%512===0)await yieldControl();
  }
  return {rows,counts,pipeEnvelopeAssessment:{capsuleCandidates,counts:envelopeCounts,rows:envelopeRows,omittedRows:capsuleCandidates-envelopeRows.length,partial},networkCount:networks.size,pipeCount:pipes.length,missingOD,comparisons:Math.min(comparisons,maxComparisons),partial,omittedRows:Object.values(counts).reduce((a,b)=>a+b,0)-rows.length,legacyInlineCount:this.inline.length};
 }
}
