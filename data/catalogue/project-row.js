// Map only named, source-backed values. Nominal identifiers are not physical OD.
const str=v=>v===undefined||v===null?'':String(v);
const numeric=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
function read(row,key,group='dimensions'){
 const value=row[group]?.[key]??row[key];
 if(value&&typeof value==='object'){
  if(['UNAVAILABLE','PROJECT_DEFAULT','MISSING_DIMENSION'].includes(value.basis))return null;
  if(value.unit&&value.unit!==(group==='weights'?'kg':'mm')&&!['angleDeg','boltCount'].includes(key))return null;
  return numeric(value.value);
 }
 if(['UNAVAILABLE','PROJECT_DEFAULT','MISSING_DIMENSION'].includes(row.valueBasis?.[key]))return null;
 return numeric(value);
}
const first=(row,keys,group)=>keys.map(k=>read(row,k,group)).find(v=>v!==null)??null;
export function createNominalMap(pipeRows){
 const map=new Map(),ambiguous=new Set();
 for(const row of pipeRows){
  const n=str(row.nps),d=str(row.dn);
  if(!n||!d)continue;
  if(map.has(n)&&map.get(n)!==d)ambiguous.add(n);
  map.set(n,d);
 }
 for(const n of ambiguous)map.delete(n);
 return map;
}
export function projectCatalogueRow(row,family,nominals,revision){
 const source=row.provenance??{},sub=str(row.subtype??row.valveType??row.reducerType??row.supportKind??row.oletType);
 let component=family,subtype=sub,angle=null;
 if(family==='FITTING'){
  if(/^ELBOW_(45|90)(?:_(LR|SR))?$/.test(sub)){
   component='ELBOW';const match=sub.match(/^ELBOW_(45|90)(?:_(LR|SR))?$/);angle=Number(match[1]);subtype=match[2]||'LR';
  }else if(['TEE_STRAIGHT','TEE_REDUCING'].includes(sub)){component='TEE';subtype=sub==='TEE_STRAIGHT'?'EQUAL':'REDUCING';}
 }
 const nps=str(row.largeNps??row.nps),[runNps,pairedNps]=nps.split('x');
 const branchNps=str(row.smallNps??row.branchNps??pairedNps??(component==='TEE'&&subtype==='EQUAL'?runNps:''));
 const size=str(row.dn??nominals.get(runNps)),branchSize=str(row.branchDn??nominals.get(branchNps));
 const r={id:row.id,component,subtype,nominalNps:runNps,branchNps,size,branchSize,
  rating:str(row.classRating),schedule:str(row.largeSchedule??row.schedule),smallSchedule:str(row.smallSchedule),
  endType:str(row.endType??row.endConnection),facing:str(row.facing),angle,
  standard:row.standard??source.standard??null,source:row.source??source.source??null,
  datasetVersion:row.datasetVersion??source.datasetVersion??null,revision,
  sourceRow:row.sourceRowNumber??row.sourceRow??source.sourceRowNumber??source.sourceRow??null,
  dataStatus:row.dataStatus??source.dataStatus??null,catalogueFamily:family};
 if(r.endType==='BUTTWELD')r.endType='BW';
 if(!r.endType&&family==='FITTING'&&String(r.source).includes('/Ftbw/'))r.endType='BW';
 if(component==='ELBOW'){const ce=read(row,'centerToEndMm');Object.assign(r,{centerToEnd:ce,length:ce,odMm:read(row,'odMm'),wallThicknessMm:read(row,'wallMm')});}
 if(component==='TEE'){const run=read(row,'centerToEndMm');Object.assign(r,{length:run===null?null:2*run,runCenterToEnd:run,branchCenterToEnd:read(row,'branchCenterToEndMm'),odMm:read(row,'odMm'),branchOdMm:read(row,'branchOdMm')});}
 if(component==='PIPE')Object.assign(r,{odMm:read(row,'odMm'),wallThicknessMm:read(row,'wallMm'),weightKgPerM:read(row,'weightKgPerM','weights')});
 if(component==='REDUCER')Object.assign(r,{length:read(row,'overallLengthMm'),odMm:read(row,'largeEndOdMm'),reducerSmallOdMm:read(row,'smallEndOdMm'),wallThicknessMm:first(row,['largeEndWallMm','largeEndWallThicknessMm','wallMm']),reducerSmallWallThicknessMm:first(row,['smallEndWallMm','smallEndWallThicknessMm'])});
 if(component==='FLANGE')Object.assign(r,{length:subtype==='BLIND'?first(row,['blindThicknessMm','flangeThicknessMm']):read(row,'wnLengthMm'),flangeOdMm:read(row,'flangeOdMm'),flangeThicknessMm:read(row,'flangeThicknessMm'),flangeBoltCircleMm:read(row,'pcdMm'),flangeBoltCount:read(row,'boltCount'),flangeBoreMm:read(row,'boreMm'),flangeBoltHoleMm:read(row,'boltHoleMm')});
 if(component==='VALVE'){
  const face=r.facing==='RF'?['faceToFaceRfMm','faceToFaceMm']:r.facing==='RTJ'?['faceToFaceRtjMm','faceToFaceMm']:r.endType==='BW'?['buttWeldLengthMm','faceToFaceMm']:['faceToFaceMm'];
  r.faceToFaceMm=first(row,face);r.length=r.faceToFaceMm;
  r.valveBoreMm=read(row,'boreMm');
 }
 r.weight=component==='VALVE'?first(row,r.endType==='BW'?['buttWeldKg','weightKg']:['weightKg','rfRtjKg','waferKg'],'weights'):read(row,'weightKg','weights');
 r.fieldSources={};for(const [field,key] of Object.entries({odMm:component==='REDUCER'?'largeEndOdMm':'odMm',wallThicknessMm:'wallMm',reducerSmallOdMm:'smallEndOdMm',reducerSmallWallThicknessMm:'smallEndWallThicknessMm'})){if(r[field]!=null&&read(row,key)===r[field])r.fieldSources[field]={recordId:r.id,revision:r.revision,source:r.source,sourceRow:r.sourceRow,sourceColumn:key,basis:'SOURCE_DIMENSION'};}
 // The raw record remains available for inspection. Unsupported geometry stays unassigned.
 return r;
}
