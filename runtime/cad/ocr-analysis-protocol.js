import {collectNativeInboundHandles,hasNativeInboundReference} from '../../formats/dxf/model/native-reference-index.js';
import {externalEndpointAnchors} from '../../core/geometry/ocr-reconstruct/document-topology-context.js';
import {preserveNativeSource} from '../../core/geometry/ocr-reconstruct/native-source-policy.js';
import {analyzeOcrConversion,autoSuggestOcrOptions} from '../../core/geometry/ocr-reconstruct/index.js';

// Only the authoritative geometry fields needed by reconstruction cross
// the worker boundary. DXF raw tags, render primitives and history stay local.
const point=p=>p?{x:p.x,y:p.y,z:p.z}:p;
export function captureOcrRecords(entities,document=entities){
 const inbound=collectNativeInboundHandles(document);
 const context=Array.isArray(document)?document:document.entities;
 const eligible=entities.filter(e=>!e.state?.deleted&&!preserveNativeSource(e)&&!hasNativeInboundReference(e,inbound)&&!document.getLayer?.(e.layerId)?.locked&&!document.getLayer?.(e.layerId)?.frozen);
 const anchored=externalEndpointAnchors(eligible,context);
 return entities.filter(e=>!e.state?.deleted&&(e.type==='LINE'||e.type==='POINT')).map(e=>({
  id:e.id,type:e.type,layerId:e.layerId,space:e.space,layoutId:e.layoutId,ownerHandle:e.ownerHandle,
  style:e.style?structuredClone(e.style):undefined,
  ocrPreserveSource:preserveNativeSource(e)||!!document.getLayer?.(e.layerId)?.locked||!!document.getLayer?.(e.layerId)?.frozen,
  ocrReferencedSource:hasNativeInboundReference(e,inbound),
  ocrContextAnchors:anchored.get(e.id),ocrNativeVersion:document.source?.acadVersion,
  geometry:e.type==='LINE'?{start:point(e.geometry?.start),end:point(e.geometry?.end)}:{point:point(e.geometry?.point)}
 }));
}
const automaticKeys=['endpointGapTol','overlapDedupTol','collinearOffsetTol','circleFitTol','ellipseFitTol','arcFitTol','polygonFitTol'];
export function runOcrRequest({records,options,auto=false,overrides={}}){
 const effective={...options};
 if(auto){
  const suggested=autoSuggestOcrOptions(records);
  for(const k of automaticKeys)effective[k]=suggested[k];
 }
 Object.assign(effective,overrides);
 return {options:effective,plan:analyzeOcrConversion(records,effective)};
}
export function ocrContext(session,scope){
 const doc=session.document;
 return {doc,revision:doc?.revision,layerState:JSON.stringify((doc?.getAllLayers?.()||[]).map(l=>[l.name,l.locked,l.frozen,l.off])),scope,selection:scope==='selection'?JSON.stringify([...(session.selectionManager?.getIds?.()||[])].sort()):null};
}
export function sameOcrContext(a,b){
 return !!a&&!!b&&a.doc===b.doc&&a.revision===b.revision&&a.layerState===b.layerState&&a.scope===b.scope&&a.selection===b.selection;
}
