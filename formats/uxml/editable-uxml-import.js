import {createEmptyRoute,createRouteNode,createRouteSegment} from '../../editor/route-contract.js';
import {classifySegmentOrientation} from '../../editor/route-metrics.js';
import {engineeringPropertiesFromAttributes} from '../../core/engineering/engineering-properties.js';
import {physicalGeometryFields} from '../../core/engineering/physical-dimensions.js';
import {promoteImportedFittings} from './editable-fitting-hydration.js';
import {bindImportedElbowCenters} from './imported-elbow-ownership.js';
import {SUPPORT_HOST_STATUS,inactiveSupportHost} from '../../core/engineering/support-host-state.js';
import {resolveImportedSupportHost} from './support-host-authority.js';
import {hydrateEquipmentRecord,restoreEquipmentShellOwnership,importedPortRole} from './imported-equipment-ownership.js';
import {captureInlineSourceAnchors} from './source-anchor-fidelity.js';
import {ownStagedInlinePorts} from './staged-inline-port-ownership.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const role=r=>({RUN_IN:'EP1',RUN_OUT:'EP2',BP:'BRANCH_OUT'}[r]||r);
const internal=new Set(['SOURCE','ROUTE_ID','SEGMENT_ID','PREV_SEGMENT_ID','NEXT_SEGMENT_ID','ENGINEERING_ATTACHMENT_ID','ENGINEERING-PORTS','ENGINEERING-PORT-REFS','ENGINEERING-ATTACHMENT','ENGINEERING-RESTRAINTS','ENGINEERING-PLACEMENT-STATUS']);
const fittings=new Set(['NOZZLE','ELBOW','BEND','TEE','EQUAL-TEE','REDUCING-TEE','OLET','REDUCER','REDUCER-CONCENTRIC','REDUCER-ECCENTRIC','VALVE','FLANGE','GASKET','COUPLING','UNION','STRAINER','FILTER']);
// Only explicit source port links become constraints. Coincidence is not a link.
export function hydrateEditableUxml({ceg,components},name='UXML',{takeOwnership=false}={}){
 const routes=[],inline=[],connections=[],warnings=[...(ceg.uxmlDocument?.issues||[])],projectionIds=[],managedLinks=[],owners=new Map(),ports=new Map(),occurrences=new Map(),hosts=new Map(),sourcePipes=new Map(),used=new Set(Object.keys(ceg.components||{}));
 for(const c of components){
  const id=String(c.id),record=ceg.components[id],g=c.geometry||{},a=c.attributes||{};
  if(!record)continue;
  const typed=(record.anchorIds||[]).map(key=>({key,anchor:ceg.anchors[key]})).filter(r=>r.anchor);
  for(const {key,anchor} of typed)owners.set(key,{id,role:role(anchor.role),point:anchor.point});
  const ep1=typed.filter(x=>role(x.anchor.role)==='EP1'),ep2=typed.filter(x=>role(x.anchor.role)==='EP2');
  if(['PIPE','LINE'].includes(c.type)&&ep1.length===1&&ep2.length===1&&finite(ep1[0].anchor.point)&&finite(ep2[0].anchor.point)&&distance(ep1[0].anchor.point,ep2[0].anchor.point)>0){
   let rid='uxml:'+encodeURIComponent(id),n=0;while(used.has('route:'+rid+':seg:source'))rid='uxml:'+encodeURIComponent(id)+':'+ ++n;
   const projection='route:'+rid+':seg:source';used.add(projection);
   const {values,custom}=engineeringPropertiesFromAttributes(a),spec={...values,...physicalGeometryFields(g)};delete spec.dryMassKg;
   if(a['PIPELINE-REFERENCE']!==undefined)spec.pipelineRef=a['PIPELINE-REFERENCE'];else if(record.layerId&&record.layerId!=='default')spec.pipelineRef=record.layerId;
   const r=createEmptyRoute(rid,spec),p=ep1[0].anchor.point,q=ep2[0].anchor.point;
   r.nodes=[createRouteNode('in',p.x,p.y,p.z),createRouteNode('out',q.x,q.y,q.z)];
   r.segments=[{...createRouteSegment('source','in','out',c.type,classifySegmentOrientation(p,q)),properties:{...('dryMassKg'in values?{dryMassKg:values.dryMassKg}:{}),custom:Object.fromEntries(Object.entries(custom).filter(([k])=>!internal.has(k))),bore:g.bore??null},uxmlImported:true,uxmlSourceId:id,uxmlSourceSize:spec.size??null,uxmlSourceOdMm:spec.odMm??null}];
   routes.push(r);sourcePipes.set(id,r);projectionIds.push([projection,id]);
   if(typeof a.ROUTE_ID==='string'&&typeof a.SEGMENT_ID==='string'){const key=JSON.stringify([a.ROUTE_ID,a.SEGMENT_ID]);hosts.set(key,hosts.has(key)?null:r);}ports.set(ep1[0].key,{routeId:rid,nodeId:'in'});ports.set(ep2[0].key,{routeId:rid,nodeId:'out'});
  }else{
   const copy=structuredClone(c);copy.geometry=captureInlineSourceAnchors(copy,typed);copy.attributes=Object.fromEntries(Object.entries(a).filter(([k])=>!internal.has(k)));
   copy.metadata={...copy.metadata,uxmlImported:true};for(const k of ['engineeringPortLinks','ports','portRefs','attachment'])delete copy.metadata[k];
   const equipmentWarning=hydrateEquipmentRecord(copy,typed);if(equipmentWarning)warnings.push(id+': '+equipmentWarning);
   if(['PIPE','LINE'].includes(c.type))warnings.push('Unresolved pipe endpoints: '+id+'; occurrence retained.');
   inline.push(copy);occurrences.set(id,copy);projectionIds.push([id,id]);
  }
 }
 // A support becomes a route attachment only with an explicit, unique host
 // and an exact station/position. Never snap a displaced shoe or guess a host.
 const promotedSupports=new Set();
 for(const c of components){
  if(c.type!=='SUPPORT')continue;
  const a=c.attributes||{},native=ceg.components[c.id]?.derived?.uxmlNativeHost,station=c.metadata?.attachment,p=c.geometry?.origin,editorRoute=station?hosts.get(JSON.stringify([a.ROUTE_ID,station.segmentId])):null,nativeRoute=sourcePipes.get(native?.componentId);
  const kind=a['SUPPORT-KIND']??a.SUPPORT_KIND??a.SUBTYPE;
  if(inactiveSupportHost(a[SUPPORT_HOST_STATUS])){
   if(a[SUPPORT_HOST_STATUS]==='UNRESOLVED'){const record=ceg.components[c.id];record.derived={...record.derived,uxmlUnresolvedSupportHost:{...record.derived?.uxmlUnresolvedSupportHost,editor:station??record.derived?.uxmlUnresolvedSupportHost?.editor??null,reason:a['ENGINEERING-WARNING']||record.derived?.uxmlUnresolvedSupportHost?.reason||'Explicit unresolved support host'}};warnings.push(c.id+': unresolved support host retained standalone');}
   continue;
  }
  if(ceg.components[c.id]?.derived?.uxmlUnresolvedSupportHost?.nativeCandidates&&!native){warnings.push(c.id+': ambiguous or invalid native host retained standalone');continue;}
  const {route:r,fraction:f,offsetMm,warning}=resolveImportedSupportHost({station,native,editorRoute,nativeRoute,point:p,kind});
  if(warning){warnings.push(c.id+': '+warning);const record=ceg.components[c.id];record.derived={...record.derived,uxmlUnresolvedSupportHost:{editor:station??null,native:native??null,reason:warning}};}
  if(!r)continue;
  const {values,custom}=engineeringPropertiesFromAttributes(a);
  (r.engineering||=[]).push({id:c.id,type:'SUPPORT',anchor:{segmentId:'source',fraction:f,...(offsetMm?{offsetMm}:{})},lastPoint:{...p},payload:{id:c.id,component:'SUPPORT',supportType:kind,supportName:a['SUPPORT-NAME']??c.id,...values,...physicalGeometryFields(c.geometry),custom:Object.fromEntries(Object.entries(custom).filter(([k])=>!internal.has(k)&&k!==SUPPORT_HOST_STATUS&&k!=='ENGINEERING-WARNING'))},restraints:structuredClone(c.metadata?.restraints||[]),uxmlImported:true,uxmlSourceBore:c.geometry?.bore??null});
  promotedSupports.add(c.id);occurrences.delete(c.id);
 }
 if(promotedSupports.size){let write=0;for(const c of inline)if(!promotedSupports.has(c.id))inline[write++]=c;inline.length=write;}
 promoteImportedFittings({ceg,components,routes,inline,occurrences,ports,owners,used});
 ownStagedInlinePorts({ceg,inline,routes,ports,owners,used,warnings});
 const pairs=new Set();
 for(const [i,l] of (ceg.topologyLinks||[]).entries()){
  const ids=[...new Set(l.anchorIds||[])],ps=ids.filter(k=>ports.has(k));if(ids.length<2||!ps.length)continue;
  const root=ports.get(ps[0]),p=owners.get(ps[0])?.point;
  if(!finite(p)||ids.some(k=>!finite(owners.get(k)?.point)||distance(p,owners.get(k).point)>1e-6)){warnings.push('Unresolved/noncoincident source group '+i+' retained without inferred constraint');continue;}
  const targets=ids.filter(k=>!ports.has(k)).map(k=>{const o=owners.get(k),c=occurrences.get(o?.id);return {c,role:importedPortRole(c,o?.role)};});
  if(targets.some(t=>!t.c||!t.role||!fittings.has(t.c.type)||t.c.metadata.portRefs?.[t.role])){warnings.push('Unsupported source relation '+i+' retained');continue;}
  for(const k of ps.slice(1)){const b=ports.get(k),key=JSON.stringify([JSON.stringify(root),JSON.stringify(b)].sort());if(root.routeId===b.routeId||pairs.has(key))continue;pairs.add(key);connections.push({id:'uxml-link:'+i+':'+connections.length,a:{...root},b:{...b},gapAtLink:0});}
  for(const {c,role:r} of targets)(c.metadata.portRefs||={})[r]={...root};managedLinks.push(i);
 }
 restoreEquipmentShellOwnership(inline,warnings);
 bindImportedElbowCenters({ceg,inline,routes,used,warnings});
 return {project:{format:'engineering-2.5d-project',version:1,name,model:{routes,components:inline,guides:[],connections,uxmlSource:{version:1,graph:takeOwnership?ceg:structuredClone(ceg),projectionIds,managedLinks}},selection:{ids:[]}},warnings};
}
