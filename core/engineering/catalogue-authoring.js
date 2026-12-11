import {PCD_REVISION} from '../../data/catalogue/source-pin.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
export function isPinnedCatalogueRow(row,component){
 return !!(row&&row.component===component&&row.id&&row.source&&row.revision===PCD_REVISION);
}
// The selected source is an occurrence definition, not its occurrence ID.
export function catalogueOccurrencePayload(row){
 if(!isPinnedCatalogueRow(row,row?.component))throw Error('Select an actual pinned catalogue record');
 const {id,source,fieldSources,...values}=row;
 return {...values,catalogueRecordId:id,catalogueSource:source,catalogueFieldSources:{...fieldSources},
  catalogueNominalNps:row.nominalNps,catalogueNominalDn:row.size,provenance:'pipe-component-data',
  ...(positive(row.weight)&&fieldSources?.weight?{dryMassKg:row.weight}:{})};
}
export function pipeCatalogueProperties(prior,row,{classManaged=false}={}){
 if(!isPinnedCatalogueRow(row,'PIPE')||!row.size||!row.schedule)throw Error('Choose an identified source pipe and schedule');
 const next={...prior,custom:{...prior?.custom}};
 for(const key of ['odMm','OD_MM','OUTSIDE-DIAMETER','wallThicknessMm','size','schedule','materialGrade','catalogueWeightKgPerM','catalogueNominalNps','CATALOGUE-RECORD-ID','CATALOGUE-SOURCE','CATALOGUE-VERSION','CATALOGUE-REVISION','CATALOGUE-FIELD-SOURCES','CATALOGUE-OVERRIDES','CATALOGUE-IDENTITY','ENGINEERING-ORIGINAL-CATALOGUE-ID']){
  delete next[key];delete next.custom[key];
 }
 // Explicit missing dimensions suppress inherited physical authority.
 Object.assign(next,{size:row.size,schedule:row.schedule,odMm:positive(row.odMm)?row.odMm:null,
  wallThicknessMm:positive(row.wallThicknessMm)&&positive(row.odMm)&&row.wallThicknessMm<row.odMm/2?row.wallThicknessMm:null,
  catalogueClassManaged:classManaged,...(row.nominalNps?{catalogueNominalNps:row.nominalNps}:{})});
 if(row.materialGrade&&row.fieldSources?.materialGrade)next.materialGrade=row.materialGrade;
 Object.assign(next.custom,{'CATALOGUE-RECORD-ID':row.id,'CATALOGUE-SOURCE':row.source,'CATALOGUE-VERSION':row.datasetVersion||'',
  'CATALOGUE-REVISION':row.revision,'CATALOGUE-FIELD-SOURCES':JSON.stringify(row.fieldSources||{})});
 next.custom['CATALOGUE-IDENTITY']=JSON.stringify({size:next.size,schedule:next.schedule,odMm:next.odMm,wallThicknessMm:next.wallThicknessMm});
 if(positive(row.weightKgPerM)&&row.fieldSources?.weightKgPerM)next.custom.catalogueWeightKgPerM=row.weightKgPerM;
 return next;
}
export function applyCataloguePipeRow(route,segmentId,row,options={}){
 const i=route.segments.findIndex(s=>s.id===segmentId&&(!s.kind||s.kind==='PIPE'));
 if(i<0)throw Error('Selected pipe span no longer exists');
 const original=route.segments[i],properties=pipeCatalogueProperties(original.properties,row,options),warnings=[];
 if(properties.odMm===null||properties.wallThicknessMm===null)warnings.push('Source pipe has unresolved physical dimensions; previous wall/OD not reused');
 const priorSize=original.properties?.size??route.spec?.size;
 if(priorSize&&String(priorSize).replace(/^DN\s*/i,'')!==String(row.size))warnings.push('Pipe nominal size changed; review adjacent fittings and transitions');
 return {route:{...route,segments:replaceFixedRecords(route.segments,[[i,{...original,properties}]])},warnings};
}

// Explicit model-space endpoints, no implicit coordinates or geometry.
export function cataloguePipeRoutePayload(row,a,b){
 if(![a,b].every(p=>p&&[p.x,p.y,p.z].every(Number.isFinite))||Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)<=1e-6)throw Error('Enter two distinct finite XYZ endpoints in mm');
 return {points:[{x:a.x,y:a.y,z:a.z},{x:b.x,y:b.y,z:b.z}],spec:pipeCatalogueProperties({},row)};
}
