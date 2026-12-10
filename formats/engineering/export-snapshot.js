import {serializeEngineeringPcf} from './export-pcf.js';
import {serializeEngineeringDxf} from './export-dxf.js';
import {serializeEngineeringUxml} from './export-uxml.js';
export {buildEngineeringExportGraph} from './export-graph.js';
export function serializeEngineeringExport(kind,snapshot){if(kind==='pcf')return serializeEngineeringPcf(snapshot);if(kind==='dxf')return serializeEngineeringDxf(snapshot);if(kind==='uxml')return serializeEngineeringUxml(snapshot);throw Error('Unsupported engineering export');}
