import {writeEngineeringPcf} from '../pcf/engineering-pcf-writer.js';
import {buildEngineeringExportGraph} from './export-graph.js';
export function serializeEngineeringPcf(snapshot){const result=writeEngineeringPcf(buildEngineeringExportGraph(snapshot));return {...result,filename:'engineering.pcf',mime:'text/plain',warning:'PCF component conversion; '+result.warnings.length+' warnings. Use native project for full editable fidelity.'};}
