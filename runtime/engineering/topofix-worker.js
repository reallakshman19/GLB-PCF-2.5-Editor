import {inspectTopoFix} from '../../core/engineering/topofix-port-audit.js';
import {EngineeringDiagnostics} from '../../core/engineering/network-diagnostics.js';
import {inspectShortElements} from '../../core/engineering/topofix-short-elements.js';
let model=null,revision=0;
self.onmessage=async({data:m})=>{try{
 if(m.seed){model=m.seed;revision=m.revision;}else if(m.delta){if(!model||m.base!==revision)throw Error('TopoFix worker revision mismatch');const update=(old,delta)=>{const map=new Map(old.map(x=>[x.id,x]));for(const id of delta.removed)map.delete(id);for(const row of delta.changed)map.set(row.id,row);return delta.order.map(id=>map.get(id));};model={...model,routes:update(model.routes,m.delta.routes),components:update(model.components||[],m.delta.components),...m.delta.values};revision=m.revision;}
 if(!model)throw Error('TopoFix worker has no model');
 const start=performance.now(),result=inspectTopoFix(model,m.limit);if(m.shortLimit!==null)result.shortElements=inspectShortElements(model,m.shortLimit);if(m.includeEnvelopes){const d=new EngineeringDiagnostics();for(const r of model.routes)d.updateRoute(r);d.updateConnections(model.connections);d.updateInline(model.components);const summary=await d.result();result.pipeEnvelopeAssessment=summary.pipeEnvelopeAssessment;result.engineeringDiagnostics={counts:summary.counts,networkCount:summary.networkCount,pipeCount:summary.pipeCount};}result.workerStats={analysisMs:performance.now()-start,routeRecords:model.routes.length,componentRecords:model.components.length,changedRoutes:m.delta?.routes.changed.length??model.routes.length,changedComponents:m.delta?.components.changed.length??model.components.length,seeded:!!m.seed};
 self.postMessage({id:m.id,revision,result});
}catch(e){self.postMessage({id:m.id,error:e.message});}};
