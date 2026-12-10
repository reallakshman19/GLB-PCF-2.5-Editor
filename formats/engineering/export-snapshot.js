import {serializeEngineeringPcf} from './export-pcf.js';
import {buildEngineeringExportGraph} from './export-graph.js';
import {cegToUxmlXml} from '../uxml/ceg-uxml-bridge.js';
import {cegToDxf} from '../dxf/ceg-to-dxf.js';
export {buildEngineeringExportGraph};
export function serializeEngineeringExport(kind,snapshot){
 if(kind==='pcf')return serializeEngineeringPcf(snapshot);
 const graph=buildEngineeringExportGraph(snapshot);
 if(kind==='uxml')return {text:cegToUxmlXml(graph),filename:'engineering.uxml',mime:'application/xml',warning:'UXML conversion; use Save project for editable route and attachment fidelity'};
 if(kind==='dxf'){const warnings=[],metrics={meshes:0,unresolved:0,omitted:0},text=cegToDxf(graph,{engineering:true,policy:snapshot.policy,warnings,metrics});return {text,filename:'engineering.dxf',mime:'application/dxf',warnings,metrics,warning:'DXF: '+metrics.meshes+' native mesh entities, '+metrics.unresolved+' unresolved physical profiles; '+metrics.omitted+' unsupported components omitted, '+warnings.length+' conversion warnings; available remaining geometry uses centerlines/points. Use Save project for complete editable engineering data.'};}
 throw Error('Unsupported engineering export');
}
