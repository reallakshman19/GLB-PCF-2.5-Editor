import {writeEngineeringPcf,writeEngineeringPcfBytes} from '../pcf/engineering-pcf-writer.js';
import {buildEngineeringExportGraph} from './export-graph.js';
export function serializeEngineeringPcf(snapshot){const result=writeEngineeringPcf(buildEngineeringExportGraph({...snapshot,mirrorEngineeringAttributes:false}));return {...result,filename:'engineering.pcf',mime:'text/plain',warning:'PCF component conversion; '+result.warnings.length+' warnings. Use native project for full editable fidelity.'};}

export function serializeEngineeringPcfFile(snapshot,chunkBlocks){const result=writeEngineeringPcfBytes(buildEngineeringExportGraph({...snapshot,mirrorEngineeringAttributes:false}),chunkBlocks);return {...result,filename:'engineering.pcf',mime:'text/plain',warning:'PCF component conversion; '+result.warnings.length+' warnings. Use native project for full editable fidelity.'};}
