import {SUPPORT_HOST_STATUS} from './support-host-state.js';
import {segmentFrame} from './pipe-attachments.js';
import {engineeringPropertiesFromAttributes} from './engineering-properties.js';
import {physicalGeometryFields} from './physical-dimensions.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const internal=new Set([SUPPORT_HOST_STATUS,'ENGINEERING-WARNING','SOURCE','ROUTE_ID','SEGMENT_ID','ENGINEERING_ATTACHMENT_ID','ENGINEERING-ATTACHMENT','ENGINEERING-PORTS','ENGINEERING-PORT-REFS','ENGINEERING-RESTRAINTS','ENGINEERING-PLACEMENT-STATUS','SUPPORT-KIND','SUPPORT_KIND','SUPPORT-NAME','TYPE']);
export function explicitSupportStation(frame,point,stationMm,placement,offsetMm){
 if(!frame||!finite(frame.a)||!finite(frame.axis)||!(frame.length>0)||!finite(point)||!Number.isFinite(stationMm)||stationMm<0||stationMm>frame.length)throw Error('Select a valid pipe and explicit station within its length');
 if(!['KEEP_POSITION','MOVE_TO_STATION','KEEP_OFFSET_POSITION','MOVE_WITH_OFFSET'].includes(placement))throw Error('Choose how to place the support');
 const q={x:frame.a.x+frame.axis.x*stationMm,y:frame.a.y+frame.axis.y*stationMm,z:frame.a.z+frame.axis.z*stationMm};
 if(placement==='KEEP_POSITION'&&Math.hypot(q.x-point.x,q.y-point.y,q.z-point.z)>1e-6)throw Error('Support position differs from selected station. Choose explicit relocation or retain standalone.');
 if(placement==='KEEP_OFFSET_POSITION'||placement==='MOVE_WITH_OFFSET'){
  const d=placement==='KEEP_OFFSET_POSITION'?{x:point.x-q.x,y:point.y-q.y,z:point.z-q.z}:offsetMm;
  if(!finite(d))throw Error('Enter all three finite XYZ offset components in mm');
  if(Math.abs(d.x*frame.axis.x+d.y*frame.axis.y+d.z*frame.axis.z)>1e-6)throw Error('Support offset must be transverse to the selected pipe; choose explicit station and offset');
  return {point:{x:q.x+d.x,y:q.y+d.y,z:q.z+d.z},fraction:stationMm/frame.length,offsetMm:{x:d.x,y:d.y,z:d.z}};
 }
 return {point:q,fraction:stationMm/frame.length};
}
// Existing inline occurrence becomes the existing route attachment record.
// Source occurrence ID and restraint rows remain the same; no new support.
export function rehostInlineSupport(model,{id,routeId,segmentId,stationMm,placement,offsetMm}){
 const component=(model.components||[]).find(c=>c.id===id),route=(model.routes||[]).find(r=>r.id===routeId);
 if(component?.type!=='SUPPORT'||component.fixed||component.locked)throw Error('Select an editable standalone support');
 if(Object.keys(component.metadata?.portRefs||{}).length)throw Error('Support has existing explicit port bindings; retain original');
 const f=route&&segmentFrame(route,segmentId);
 if(!f||!['PIPE','LINE'].includes(f.segment.kind||'PIPE'))throw Error('Select an existing pipe span');
 if((route.engineering||[]).some(e=>e.id===id))throw Error('Support identity already exists on target route');
 const a=component.attributes||{},g=component.geometry||{},kind=a['SUPPORT-KIND']??a.SUPPORT_KIND??a.SUBTYPE;
 if(typeof kind!=='string'||!kind.trim())throw Error('Specify the support kind before attachment');
 const result=explicitSupportStation(f,g.origin,stationMm,placement,offsetMm),{values,custom}=engineeringPropertiesFromAttributes(a);
 const record={id,type:'SUPPORT',anchor:{segmentId,fraction:result.fraction,...(result.offsetMm?{offsetMm:result.offsetMm}:{})},lastPoint:result.point,payload:{...values,...physicalGeometryFields(g),id,component:'SUPPORT',supportType:kind,supportName:a['SUPPORT-NAME']??id,routeId,custom:Object.fromEntries(Object.entries(custom).filter(([k])=>!internal.has(k)))},restraints:structuredClone(component.metadata?.restraints||[]),...(component.metadata?.uxmlImported?{uxmlImported:true,uxmlSourceBore:g.bore??null,uxmlSourceOdMm:g.odMm??null}:{})};
 return {routes:model.routes.map(r=>r===route?{...r,engineering:[...(r.engineering||[]),record]}:r),components:model.components.filter(c=>c!==component)};
}

// Reverse of explicit inline rehosting: retain the physical support and its
// own restraint definitions; host incidence is changed only by this command.
export function editHostedSupport(model,edit,projected){
 const {id,routeId,operation,targetRouteId,segmentId,stationMm,placement,offsetMm}=edit;
 const from=(model.routes||[]).find(r=>r.id===routeId),record=from?.engineering?.find(e=>e.id===id);
 if(record?.type!=='SUPPORT'||record.ports||record.payload?.assemblyId||!finite(projected?.geometry?.origin))throw Error('Select an independent hosted support');
 const without=r=>r.engineering.filter(e=>e!==record);
 if(operation==='detachSupport'){
  if((model.components||[]).some(c=>c.id===id))throw Error('Standalone support identity already exists');
  const attrs={...projected.attributes};for(const k of ['ROUTE_ID','ROUTE','SEGMENT_ID','SOURCE','ENGINEERING_ATTACHMENT_ID','ENGINEERING-ATTACHMENT','ENGINEERING-PORTS','ENGINEERING-PORT-REFS','ENGINEERING-PLACEMENT-STATUS','ENGINEERING-RESTRAINTS'])delete attrs[k];
  attrs[SUPPORT_HOST_STATUS]='DETACHED';delete attrs['ENGINEERING-WARNING'];
  const geometry={...projected.geometry};delete geometry.pipeAxis;
  const metadata={...projected.metadata,source:{kind:'explicit-support-detach'},restraints:structuredClone(record.restraints||[]),...(record.uxmlImported?{uxmlImported:true}:{})};for(const k of ['attachment','ports','portRefs','placement'])delete metadata[k];
  const component={...projected,id,geometry,attributes:attrs,metadata};
  return {routes:model.routes.map(r=>r===from?{...r,engineering:without(r)}:r),components:[...(model.components||[]),component]};
 }
 if(operation!=='moveHostedSupport')throw Error('Unknown support host edit');
 const to=model.routes.find(r=>r.id===targetRouteId),f=to&&segmentFrame(to,segmentId);
 if(!f||!['PIPE','LINE'].includes(f.segment.kind||'PIPE'))throw Error('Select an existing pipe span');
 if(to!==from&&(to.engineering||[]).some(e=>e.id===id))throw Error('Support identity already exists on target route');
 const result=explicitSupportStation(f,projected.geometry.origin,stationMm,placement,offsetMm);
 const next={...record,anchor:{segmentId,fraction:result.fraction,...(result.offsetMm?{offsetMm:result.offsetMm}:{})},lastPoint:result.point,payload:{...record.payload,routeId:to.id},restraints:structuredClone(record.restraints||[])};delete next.warning;
 return {routes:model.routes.map(r=>r===from&&r===to?{...r,engineering:r.engineering.map(e=>e===record?next:e)}:r===from?{...r,engineering:without(r)}:r===to?{...r,engineering:[...(r.engineering||[]),next]}:r),components:model.components||[]};
}
