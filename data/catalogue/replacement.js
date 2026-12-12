import {physicalGeometryFields} from '../../core/engineering/physical-dimensions.js';
import {contextCompatibility} from './discovery.js';
const types=new Set(['VALVE','FLANGE','TEE','REDUCER']);
export function catalogueReplacement(row,target){
 if(!types.has(row?.component)||!types.has(target?.type)||!target.attributes?.ENGINEERING_ATTACHMENT_ID)return null;
 const compatibility=contextCompatibility(row,target.attributes);
 const fields={...physicalGeometryFields(row),subtype:row.subtype,size:row.size,rating:row.rating,schedule:row.schedule,smallSchedule:row.smallSchedule,catalogueFieldSources:row.fieldSources,catalogueOverrides:row.catalogueOverrides,materialGrade:row.fieldSources?.materialGrade?row.materialGrade:undefined,endType:row.endType,facing:row.facing,branchSize:row.branchSize,angle:row.angle,length:row.length,branchLength:row.branchCenterToEnd,weight:row.weight,standard:row.standard,datasetVersion:row.datasetVersion,revision:row.revision,catalogueRecordId:row.id,catalogueSource:row.source,catalogueNominalNps:row.nominalNps,catalogueNominalDn:row.size,provenance:'pipe-component-data'};
 // Source values are nominal. The existing physical ports remain authoritative.
 for(const key of Object.keys(fields))if(fields[key]==null||fields[key]==='')delete fields[key];
 return {payload:{routeId:target.attributes.ROUTE_ID,id:target.attributes.ENGINEERING_ATTACHMENT_ID,component:row.component,fields,retainDimensions:false},compatibility};
}
