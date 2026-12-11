// Local scope follows explicit fixed nozzle port references, never proximity.
import {nozzleBindingWarning} from '../../core/engineering/authored-nozzle.js';
import {effectivePipeSpecification} from '../../core/engineering/connected-pipe-specification.js';
import {nativePipeOccurrenceId} from '../uxml/source-occurrence-id.js';
import {routeDependencies,routeNode} from '../../core/engineering/route-dependencies.js';
export function lafeaLocalPipe(model,nozzle){
 const ref=nozzle.metadata?.portRefs?.EP2;if(!ref)return {warning:null};
 const route=(model.routes||[]).find(r=>r.id===ref.routeId),warning=nozzleBindingWarning(nozzle,route);
 if(warning)return {warning};
 const index=routeDependencies(route),seg=route.segments[index.segments.get(index.incident.get(ref.nodeId)[0])],a=routeNode(route,seg.from,index),b=routeNode(route,seg.to,index),spec=effectivePipeSpecification(route,seg);
 if(!a||!b||[a,b].some(p=>p.elevationBasis==='UNRESOLVED')||!(spec.odMm>0&&spec.wallThicknessMm>0&&2*spec.wallThicknessMm<spec.odMm))return {warning:nozzle.id+': adjacent pipe physical dimensions unresolved'};
 const values={...route.spec,...seg.properties,custom:{...route.spec?.custom,...seg.properties?.custom}},custom=values.custom;
 return {pipe:{id:nativePipeOccurrenceId(model,route,seg),type:'PIPE',geometry:{ep1:a,ep2:b,odMm:spec.odMm,wallThicknessMm:spec.wallThicknessMm},attributes:{'MATERIAL-GRADE':values.materialGrade??values.material??null},metadata:{source:{kind:'authored-pipe',routeId:route.id,segmentId:seg.id,catalogueRecordId:custom['CATALOGUE-RECORD-ID']??null,catalogueRevision:custom['CATALOGUE-REVISION']??null},nozzleId:nozzle.id}}};
}
