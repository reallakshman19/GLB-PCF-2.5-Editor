import {buildEngineeringExportGraph} from './export-graph.js';
import {cegToUxmlXml} from '../uxml/ceg-uxml-writer.js';
export function serializeEngineeringUxml(snapshot){const graph=buildEngineeringExportGraph(snapshot);return {text:cegToUxmlXml(graph),filename:'engineering.uxml',mime:'application/xml',warning:'UXML conversion; use Save project for editable route and attachment fidelity'};}
