import {transformLegacyFitting,fittingRefs} from './legacy-fitting-ports.js';
const randomId=prefix=>prefix+'-'+(globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random());
const pointKeys=['origin','point','ep1','ep2','cp','bp','supportCoord','center'];
export function copyConnectedNetwork(capture){
 const {command,originals,components,connections}=capture;let sequence=0;const uid=command.copyId?prefix=>prefix+'-'+command.copyId+'-'+(++sequence):randomId;const d={x:Number(command.dx),y:Number(command.dy),z:Number(command.dz)};
 if(![d.x,d.y,d.z].every(Number.isFinite)||Math.hypot(d.x,d.y,d.z)===0)throw Error('Enter nonzero XYZ displacement for the copied network');
 const point=p=>p&&[p.x,p.y,p.z].every(Number.isFinite)?{...p,x:p.x+d.x,y:p.y+d.y,z:p.z+d.z}:p;
 const maps=new Map(originals.map(r=>[r.id,{id:uid('route'),nodes:new Map(),segments:new Map(),attachments:new Map()}]));
 const key=(map,id,prefix)=>{if(id==null)return id;if(!map.has(id))map.set(id,uid(prefix));return map.get(id);};
 const node=(m,id)=>key(m.nodes,id,'node'),segment=(m,id)=>key(m.segments,id,'segment');
 const ref=r=>{const m=maps.get(r?.routeId);return m?{...r,routeId:m.id,nodeId:node(m,r.nodeId)}:null;};
 const warnings=[],assemblyIds=new Map();
 function remapPayload(p,m,id){
  if(!p||typeof p!=='object')return;
  if(Object.hasOwn(p,'id'))p.id=id;
  if(p.assemblyId)p.assemblyId=key(assemblyIds,p.assemblyId,'assembly');
  if(Object.hasOwn(p,'routeId'))p.routeId=m.id;
  if(Object.hasOwn(p,'branchRouteId')&&p.branchRouteId)p.branchRouteId=maps.get(p.branchRouteId)?.id||'';
  if(Object.hasOwn(p,'nodeId'))p.nodeId=node(m,p.nodeId);
  if(Object.hasOwn(p,'segmentId'))p.segmentId=segment(m,p.segmentId);
  for(const k of pointKeys)if(p[k])p[k]=point(p[k]);
 }
 const routes=originals.map(original=>{
  const m=maps.get(original.id),r=structuredClone(original);r.id=m.id;
  if(r.spec?.routeId===original.id)r.spec.routeId=m.id;
  r.nodes=r.nodes.map(n=>({...point(n),id:node(m,n.id)}));
  r.segments=r.segments.map(s=>({...s,id:segment(m,s.id),from:node(m,s.from),to:node(m,s.to)}));
  for(const k of ['convertedBendNodes','convertedTeeNodes'])if(Array.isArray(r[k]))r[k]=r[k].map(n=>node(m,n));
  for(const e of r.engineering||[]){
   const oldId=e.id;e.id=key(m.attachments,oldId,'attachment');e.lastPoint=point(e.lastPoint);
   if(e.anchor)e.anchor={...e.anchor,segmentId:segment(m,e.anchor.segmentId)};
   if(e.ports)e.ports=Object.fromEntries(Object.entries(e.ports).map(([role,n])=>[role,node(m,n)]));
   if(e.sourceSegmentId)e.sourceSegmentId=segment(m,e.sourceSegmentId);
   remapPayload(e.payload,m,e.id);
  }
  return r;
 });
 const copiedComponents=components.map(c=>{
  const routeId=c.attributes?.ROUTE_ID||c.metadata?.source?.routeId||fittingRefs(c)[0]?.routeId,m=maps.get(routeId),out=transformLegacyFitting(c,point);
  const auto=/^route:.*:auto-(bend|tee):([^:]+)$/.exec(c.id);
  out.id=auto&&m?'route:'+m.id+':auto-'+auto[1]+':'+node(m,auto[2]):uid('component');
  out.label=String(out.label||out.type).replace(c.id,out.id);
  if(m&&out.attributes){out.attributes.ROUTE_ID=m.id;if(out.attributes.BRANCH_ROUTE_ID)out.attributes.BRANCH_ROUTE_ID=maps.get(out.attributes.BRANCH_ROUTE_ID)?.id||'';}
  if(out.metadata?.source&&typeof out.metadata.source==='object'&&m){
   // Geometry was shifted by transformLegacyFitting; remap identities only.
   const source=out.metadata.source;source.id=out.id;source.routeId=m.id;
   if(source.branchRouteId)source.branchRouteId=maps.get(source.branchRouteId)?.id||'';
   if(source.nodeId)source.nodeId=node(m,source.nodeId);
   if(source.segmentId)source.segmentId=segment(m,source.segmentId);
  }
  if(out.metadata?.portRefs){
   const refs={};for(const [role,r] of Object.entries(out.metadata.portRefs)){const mapped=ref(r);if(mapped)refs[role]=mapped;else warnings.push('Unresolved external fitting port not linked to original: '+c.id+' '+role);}
   out.metadata.portRefs=refs;
  }
  return out;
 });
 const addedLinks=[];
 for(const l of connections){if(!maps.has(l.a?.routeId)&&!maps.has(l.b?.routeId))continue;const a=ref(l.a),b=ref(l.b);if(!a||!b){warnings.push('Unresolved external connection not copied: '+l.id);continue;}addedLinks.push({...structuredClone(l),id:uid('connection'),a,b});}
 return {kind:'network',routes,components:copiedComponents,connections:[...connections,...addedLinks],warnings,activeRouteId:maps.get(command.routeId)?.id};
}
