// Source graph is provenance only: current live occurrences own geometry.
import {reconcileUnprojectedAnchors} from './source-anchor-fidelity.js';
import {splitSourceAnchorBindings} from './source-split-anchor-identity.js';
import {nativeProcessKeys} from './native-process-publication.js';
const role=(r,type)=>({RUN_IN:'EP1',RUN_OUT:'EP2',BP:'BRANCH_OUT',...(type==='SUPPORT'?{ORIGIN:'SUPPORT_ORIGIN'}:{})}[r]||r);
const keyFor=ids=>JSON.stringify([...new Set(ids)].sort());
function mergeRecord(old,live){
 if(!old)return live;
 const derived={...old.derived};for(const k of ['bore','branchBore','outletBore','engineeringGeometry','engineeringAttributes','engineeringTopologyLinks','sourceAnchorRolesExplicit','sourceAnnotations','uxmlNativeHost','radius','startAngle','endAngle','clockwise','closed','extrusion'])delete derived[k];
 if(JSON.stringify(old.derived?.engineeringGeometry)!==JSON.stringify(live.derived?.engineeringGeometry))delete derived.dimensions;
 Object.assign(derived,live.derived);
 if(live.type==='SUPPORT'&&live.attributes?.['ENGINEERING-SUPPORT-HOST-STATUS']==='HOSTED'&&derived.uxmlUnresolvedSupportHost){derived.uxmlHistoricalSupportHost=derived.uxmlUnresolvedSupportHost;delete derived.uxmlUnresolvedSupportHost;}
 const raw={...old.rawAttributes};for(const k of new Set([...Object.keys(old.attributes||{}),...Object.keys(live.attributes||{}),...nativeProcessKeys]))delete raw[k];
 if(raw.pipeAdapter){const envelope={...raw.pipeAdapter,derived};delete envelope.normalized;raw.pipeAdapter=envelope;}
 return {...old,...live,layerId:live.attributes?.['PIPELINE-REFERENCE']&&live.attributes['PIPELINE-REFERENCE']!=='ROUTE-AUTHORED'?live.layerId:old.layerId,rawAttributes:raw,derived};
}
export function reconcileEditableUxml(live,source,model={}){
 const original=source.graph,projection=new Map(source.projectionIds),sourceIds=new Set(Object.keys(original.components||{})),assigned=new Set(),renames=new Map(),components=[],anchors=[],anchorRename=new Map(),sourceAnchors=new Set(Object.keys(original.anchors||{})),usedAnchors=new Set();
 const split=splitSourceAnchorBindings(model,live,original,projection);
 // A split/cut replaces the original segment ID. Retain original identity
 // on the first surviving descendant on the same source route only.
 // Copies on new routes cannot claim the original source ID.
 for(const r of model.routes||[]){
  const originalId=projection.get('route:'+r.id+':seg:source');if(!originalId)continue;
  const originalProjection='route:'+r.id+':seg:source';
  if(Object.hasOwn(live.components,originalProjection))continue;
  const child=r.segments.find(s=>s.uxmlSourceId===originalId);
  if(child)projection.set('route:'+r.id+':seg:'+child.id,originalId);
 }
 for(const id of Object.keys(live.components||{})){
  let target=projection.get(id)||id,n=0;if(!projection.has(id))while(sourceIds.has(target)||assigned.has(target))target=id+':new:'+ ++n;
  if(assigned.has(target))throw Error('Duplicate editable UXML identity '+target);assigned.add(target);renames.set(id,target);
 }
 for(const [id,c] of Object.entries(live.components||{})){
  const target=renames.get(id),old=projection.has(id)?original.components[target]:null,queues=new Map(),ids=[],matched=[];
  if(old)for(const aid of old.anchorIds||[]){const a=original.anchors[aid];if(!a||split.reserved.has(aid))continue;const r=role(a.role,old.type);if(!queues.has(r))queues.set(r,[]);queues.get(r).push(aid);}
  for(const aid of c.anchorIds||[]){const a=live.anchors[aid];if(!a)continue;const currentRole=role(a.role,c.type),splitId=split.bindings.get(JSON.stringify([id,currentRole])),oldId=splitId||queues.get(currentRole)?.shift();let next=oldId||aid,n=0;if(!oldId)while(sourceAnchors.has(next)||usedAnchors.has(next))next=aid+':new:'+ ++n;
   if(usedAnchors.has(next))throw Error('Duplicate editable UXML anchor '+next);usedAnchors.add(next);anchorRename.set(aid,next);ids.push(next);const prior=oldId?original.anchors[oldId]:null;if(prior)matched.push({before:prior.point,after:a.point});anchors.push([next,{...prior,...a,id:next,role:splitId?a.role:prior?.role||a.role,connectedTo:[]}]);
  }
  const record=mergeRecord(old,c),unresolved=reconcileUnprojectedAnchors({old,live:c,original,matched:split.splitSources.has(target)?[]:matched,used:usedAnchors,keep:a=>{usedAnchors.add(a.id);ids.push(a.id);anchors.push([a.id,a]);}});
  if(unresolved.length){record.derived={...record.derived,uxmlUnresolvedAnchors:[...(record.derived?.uxmlUnresolvedAnchors||[]).filter(a=>!unresolved.some(u=>u.id===a.id)),...unresolved]};record.diagnostics=[...(record.diagnostics||[]),'UXML_SOURCE_ANCHORS_UNRESOLVED'];}
  components.push([target,{...record,id:target,anchorIds:ids}]);
 }
 const result={...original,...live,components:Object.fromEntries(components),anchors:Object.fromEntries(anchors),topologyLinks:[]};
 // Source inventory is historical provenance, never live geometry authority.
 if(original.document?.sourceFormat==='STAGED-SJSON')result.document={...live.document,...original.document};
 const liveKeys=new Set(),sourceByKey=new Map(),managed=new Set(source.managedLinks||[]),ownerByAnchor=new Map();for(const c of Object.values(result.components))for(const id of c.anchorIds)ownerByAnchor.set(id,c);
 for(const [i,l] of (original.topologyLinks||[]).entries()){const ids=[...new Set(l.anchorIds||[])];if(ids.length<2||ids.some(id=>!usedAnchors.has(id)))continue;const k=keyFor(ids);if(!sourceByKey.has(k))sourceByKey.set(k,[]);sourceByKey.get(k).push({i,l});}
 for(const l of live.topologyLinks||[]){const ids=[...new Set((l.anchorIds||[]).map(id=>anchorRename.get(id)).filter(Boolean))];if(ids.length<2)continue;const k=keyFor(ids);if(liveKeys.has(k))continue;liveKeys.add(k);const originals=sourceByKey.get(k);if(originals?.length)for(const {l:old} of originals)result.topologyLinks.push({...old,anchorIds:ids});else result.topologyLinks.push({...l,anchorIds:ids});}
 for(const [k,rows] of sourceByKey)if(!liveKeys.has(k))for(const {i,l} of rows)if(!managed.has(i)){
  const ids=l.anchorIds||[],base=original.anchors[ids[0]]?.point,now=result.anchors[ids[0]]?.point;
  const consistent=base&&now&&ids.every(id=>{const a=original.anchors[id]?.point,b=result.anchors[id]?.point;return a&&b&&Math.hypot((a.x-base.x)-(b.x-now.x),(a.y-base.y)-(b.y-now.y),(a.z-base.z)-(b.z-now.z))<=1e-6;});
  if(consistent)result.topologyLinks.push(structuredClone(l));else{const owner=ownerByAnchor.get(ids[0]);if(owner){owner.derived={...owner.derived,uxmlUnresolvedSourceLinks:[...(owner.derived?.uxmlUnresolvedSourceLinks||[]),structuredClone(l)]};owner.diagnostics=[...(owner.diagnostics||[]),'UXML_SOURCE_LINK_GEOMETRY_CHANGED'];}}
 }
 if(original.lossContract)result.lossContract=Object.fromEntries(Object.entries(original.lossContract).map(([k,v])=>[k,Array.isArray(v)?v.filter(x=>!x?.componentId||assigned.has(x.componentId)):v]));
 return result;
}
