import {buildEngineeringExportGraph} from './export-graph.js';
import {cegToUxmlXml,cegToUxmlBlob} from '../uxml/ceg-uxml-writer.js';
const metadata=snapshot=>({filename:'engineering.uxml',mime:'application/xml',warning:snapshot.model?.uxmlSource?'Edited UXML exported; unsupported source relations may require review':'UXML conversion; use Save project for editable route and attachment fidelity'});
export function serializeEngineeringUxml(snapshot){return {text:cegToUxmlXml(buildEngineeringExportGraph({...snapshot,mirrorEngineeringAttributes:false})),...metadata(snapshot)};}
export function serializeEngineeringUxmlFile(snapshot){return {blob:cegToUxmlBlob(buildEngineeringExportGraph({...snapshot,mirrorEngineeringAttributes:false})),...metadata(snapshot)};}
