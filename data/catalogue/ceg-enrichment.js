// Source-aware enrichment for imports; existing geometry/ports stay authoritative.
import {familyForComponent} from './source-pin.js';
import {hasCatalogueDimension} from '../../core/geometry/catalogue-dimensions.js';
const present=v=>v!==null&&v!==undefined&&String(v).trim()!=='';
const str=v=>present(v)?String(v).trim():'';
function explicitNominal(a,prefix=''){
 const n=a[prefix+'NPS'],d=a[prefix+'DN'];
 if(present(n))return 'NPS '+n;
 if(present(d))return 'DN '+d;
 const value=str(a[prefix+'SIZE']);return /^(DN|NPS)\s*/i.test(value)?value:'';
}
export function catalogueQueryForCeg(c){
 const a=c.attributes||{},component=String(c.type||'').toUpperCase(),recordId=a['CATALOGUE-RECORD-ID']||c.derived?.pipeData?.catalogueRecordId;
 if(!familyForComponent(component))return null;
 const size=explicitNominal(a);
 if(!size&&!recordId)return null;
 let subtype=str(a.SUBTYPE).toUpperCase(),angle=str(a.ANGLE);
 if(component==='ELBOW'){const m=subtype.match(/^ELBOW_(45|90)(?:_(LR|SR))?$/);if(m){subtype=m[2]||'LR';angle=m[1];}}
 if(component==='TEE'&&['TEE_STRAIGHT','TEE_REDUCING'].includes(subtype))subtype=subtype==='TEE_STRAIGHT'?'EQUAL':'REDUCING';
 return {component,recordId,size,subtype,schedule:str(a.SCHEDULE??a.SCH),rating:str(a.RATING??a.CLASS).replace(/^CL\s*/i,'').replace(/#/g,''),endType:str(a.ENDTYPE??a.END_TYPE),facing:component==='TEE'?'':str(a.FACING),angle,branchSize:explicitNominal(a,'BRANCH_')};
}
const fieldMap={odMm:'odMm',wallThicknessMm:'wallMm',faceToFaceMm:'faceToFaceMm',flangeOdMm:'flangeOdMm',flangeThicknessMm:'flangeThicknessMm',flangeBoreMm:'flangeBoreMm',flangeBoltCircleMm:'pcdMm',flangeBoltCount:'boltCount',flangeBoltHoleMm:'flangeBoltHoleMm',gasketOdMm:'gasketOdMm',gasketBoreMm:'gasketBoreMm',gasketThicknessMm:'gasketThicknessMm',branchOdMm:'branchOdMm',branchWallThicknessMm:'branchWallThicknessMm',reducerSmallOdMm:'reducerSmallOdMm',reducerSmallWallThicknessMm:'reducerSmallWallThicknessMm',weight:'weightKg',weightKgPerM:'weightKgPerM',centerToEnd:'centerToEndMm',runCenterToEnd:'runCenterToEndMm',branchCenterToEnd:'branchCenterToEndMm'};
// Only callers holding a newly parsed, unpublished graph may transfer it.
export async function enrichCegFromCatalogue(ceg,resolver,{takeOwnership=false}={}){
 const graph=takeOwnership?ceg:structuredClone(ceg),items=Object.values(graph?.components||{}),requests=items.map(c=>[c,catalogueQueryForCeg(c)]);
 const types=[...new Set(requests.map(([,q])=>q?.component).filter(Boolean))];
 await Promise.allSettled(types.map(type=>resolver.prepare(type)));
 const cache=new Map();let enriched=0,missed=0;
 for(const [component,query] of requests){
  if(!query){missed++;continue;}
  const key=JSON.stringify(query);
  if(!cache.has(key))cache.set(key,resolver.resolveComponent(query,{publish:false}));
  const result=cache.get(key);
  if(!result.ok||!result.resolved){missed++;component.diagnostics=[...(component.diagnostics||[]),{severity:'WARNING',code:'CATALOGUE_UNRESOLVED',componentId:component.id,details:result.warnings}];continue;}
  const row=result.resolved,existing=component.derived||{},dims={...existing.dimensions};
  const previous=existing.pipeData;
  if(previous&&((previous.catalogueRecordId&&previous.catalogueRecordId!==row.id)||(previous.revision&&previous.revision!==row.revision)||(previous.datasetVersion&&previous.datasetVersion!==row.datasetVersion))){missed++;component.diagnostics=[...(component.diagnostics||[]),{severity:'WARNING',code:'CATALOGUE_EXISTING_SOURCE_RETAINED',componentId:component.id}];continue;}
  // Never replace imported dimensions (including authored explicit nulls).
  const fieldSources={...(previous?.fieldSources||{})};
  for(const [from,to] of Object.entries(fieldMap))if(!hasCatalogueDimension(dims,existing.engineeringGeometry,from,to)&&typeof row[from]==='number'&&Number.isFinite(row[from])){dims[to]=row[from];fieldSources[to]=row.fieldSources?.[from]??{recordId:row.id,revision:row.revision,source:row.source,sourceRow:row.sourceRow};}
  component.derived={...existing,dimensions:dims,pipeData:{...(existing.pipeData||{}),catalogueRecordId:row.id,matchKey:result.matchKey,source:row.source,datasetVersion:row.datasetVersion,revision:row.revision,dataStatus:row.dataStatus,fieldSources}};
  if(result.warnings.length)component.diagnostics=[...(component.diagnostics||[]),{severity:'WARNING',code:'CATALOGUE_SOURCE_ADVISORY',componentId:component.id,details:result.warnings}];
  enriched++;
 }
 return {ceg:graph,enriched,missed};
}
