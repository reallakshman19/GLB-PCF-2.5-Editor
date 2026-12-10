import {writeEngineeringPcf} from '../pcf/engineering-pcf-writer.js';
import {pcfComponentsToCeg} from '../pcf/pcf-to-ceg.js';
import {cegToUxmlXml} from '../uxml/ceg-uxml-bridge.js';
import {cegToDxf} from '../dxf/ceg-to-dxf.js';
import {routeModelToComponents} from '../../editor/route-engine-utils.js';
import {appendAuthoredTopology} from './export-topology.js';

// Preserve original graph envelopes and topology; add authored records without
// mutating the source graph or replacing it with a lossy generic projection.
export function buildEngineeringExportGraph({sourceGraph=null,sourceComponents=[],model={}}={}){
 const authored=routeModelToComponents(model.routes||[],model.components||[],model.guides||[]);
 const extras=sourceComponents.filter(c=>!sourceGraph?.components?.[c.id]);
 const graph=sourceGraph?structuredClone(sourceGraph):null;
 const used=new Set(Object.keys(graph?.components||{}));
 const entries=[...extras,...authored].map(c=>{
  let id=String(c.id),n=0;while(used.has(id))id=String(c.id)+':engineering:'+ ++n;used.add(id);
  const attributes={...c.attributes};
  if(c.metadata?.restraints?.length)attributes['ENGINEERING-RESTRAINTS']=JSON.stringify(c.metadata.restraints);
  if(c.metadata?.ports)attributes['ENGINEERING-PORTS']=JSON.stringify(c.metadata.ports);
  if(c.metadata?.portRefs)attributes['ENGINEERING-PORT-REFS']=JSON.stringify(c.metadata.portRefs);
  if(c.metadata?.attachment)attributes['ENGINEERING-ATTACHMENT']=JSON.stringify(c.metadata.attachment);
  if(c.type==='SUPPORT'&&attributes['SUPPORT-KIND'])attributes.SUPPORT_KIND=attributes['SUPPORT-KIND'];
  return {...c,id,attributes};
 });
 const added=pcfComponentsToCeg(entries,{name:graph?'Authored engineering':'Engineering export',graphOnly:true}).graph;
 // No imported envelope means these anchors and components already belong
 // exclusively to this export. Avoid a duplicate graph and renderer projection.
 if(!graph){for(const c of Object.values(added.components))c.derived={...c.derived,engineeringAttributes:{...c.attributes}};
  appendAuthoredTopology(added,model,entries.slice(extras.length));return added;}
 // Preserve the previous imported-envelope merge and collision behavior.
 // Components have distinct IDs, but imported anchor IDs may use arbitrary
 // names. Remap only colliding authored anchor IDs.
 const anchors=new Map();
 for(const [id,anchor] of Object.entries(added.anchors)){
  let key=id,n=0;while(Object.hasOwn(graph.anchors,key))key=id+':engineering:'+ ++n;
  anchors.set(id,key);graph.anchors[key]={...anchor,id:key};
 }
 for(const [id,comp] of Object.entries(added.components)){
  graph.components[id]={...comp,anchorIds:comp.anchorIds.map(a=>anchors.get(a)),derived:{...comp.derived,engineeringAttributes:{...comp.attributes}}};
 }
 appendAuthoredTopology(graph,model,entries.slice(extras.length));
 return graph;
}
export function serializeEngineeringExport(kind,snapshot){
 const graph=buildEngineeringExportGraph(snapshot);
 if(kind==='pcf'){const result=writeEngineeringPcf(graph);return {...result,filename:'engineering.pcf',mime:'text/plain',warning:'PCF component conversion; '+result.warnings.length+' warnings. Use native project for full editable fidelity.'};}
 if(kind==='uxml')return {text:cegToUxmlXml(graph),filename:'engineering.uxml',mime:'application/xml',warning:'UXML conversion; use Save project for editable route and attachment fidelity'};
 if(kind==='dxf'){const warnings=[],metrics={meshes:0,unresolved:0,omitted:0},text=cegToDxf(graph,{engineering:true,policy:snapshot.policy,warnings,metrics});return {text,filename:'engineering.dxf',mime:'application/dxf',warnings,metrics,warning:'DXF: '+metrics.meshes+' native mesh entities, '+metrics.unresolved+' unresolved physical profiles; '+metrics.omitted+' unsupported components omitted, '+warnings.length+' conversion warnings; available remaining geometry uses centerlines/points. Use Save project for complete editable engineering data.'};}
 throw Error('Unsupported engineering export');
}
