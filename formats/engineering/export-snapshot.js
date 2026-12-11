import {EngineeringInventory} from '../../core/engineering/inventory.js';
import {inventoryCsv,MTO_COLUMNS,OCCURRENCE_COLUMNS} from './export-mto-csv.js';
import {serializeEngineeringPcf} from './export-pcf.js';
import {serializeEngineeringDxf} from './export-dxf.js';
import {serializeEngineeringUxml} from './export-uxml.js';
export {buildEngineeringExportGraph} from './export-graph.js';
export function serializeEngineeringExport(kind,snapshot){if(kind==='mto'||kind==='mto-occurrences'){const inventory=new EngineeringInventory();for(const route of snapshot.model?.routes||[])inventory.updateRoute(route);inventory.updateInline(snapshot.model?.components||[]);const detail=kind==='mto-occurrences',result=inventory.result({includeOccurrences:detail});return {text:inventoryCsv(result,detail?OCCURRENCE_COLUMNS:MTO_COLUMNS),filename:detail?'engineering-mto-occurrences.csv':'engineering-mto.csv',mime:'text/csv',warnings:[],warning:'Authored engineering MTO; known-item subtotals and source trace, not purchase allowance.'};}if(kind==='pcf')return serializeEngineeringPcf(snapshot);if(kind==='dxf')return serializeEngineeringDxf(snapshot);if(kind==='uxml')return serializeEngineeringUxml(snapshot);throw Error('Unsupported engineering export');}
