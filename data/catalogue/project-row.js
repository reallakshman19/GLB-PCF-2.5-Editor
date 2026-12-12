// Map only named, source-backed values. Nominal identifiers are not physical OD.
const str=v=>v===undefined||v===null?'':String(v);
const numeric=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
function read(row,key,group='dimensions'){
 const value=row[group]?.[key]??row[key];
 if(value&&typeof value==='object'){
  if(['UNAVAILABLE','PROJECT_DEFAULT','MISSING_DIMENSION'].includes(value.basis))return null;
  if(value.unit&&value.unit!==(key==='weightKgPerM'?'kg/m':group==='weights'?'kg':'mm')&&!['angleDeg','boltCount'].includes(key))return null;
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
 const rawGrade=row.materialGrade??row.grade,grade=typeof rawGrade==='string'?rawGrade.trim():rawGrade&&typeof rawGrade.value==='string'&&!['UNAVAILABLE','PROJECT_DEFAULT','MISSING_DIMENSION'].includes(rawGrade.basis)?rawGrade.value.trim():'';
 if(grade&&r.source&&!['UNAVAILABLE','PROJECT_DEFAULT','MISSING_DIMENSION'].includes(row.valueBasis?.materialGrade))r.materialGrade=grade.toUpperCase();
 if(r.endType==='BUTTWELD')r.endType='BW';
 if(!r.endType&&family==='FITTING'&&String(r.source).includes('/Ftbw/'))r.endType='BW';
 if(component==='ELBOW'){const ce=read(row,'centerToEndMm');Object.assign(r,{centerToEnd:ce,length:ce,odMm:read(row,'odMm'),wallThicknessMm:read(row,'wallMm')});}
 if(component==='TEE'){const run=read(row,'centerToEndMm');Object.assign(r,{length:run===null?null:2*run,runCenterToEnd:run,branchCenterToEnd:read(row,'branchCenterToEndMm'),odMm:read(row,'odMm'),branchOdMm:read(row,'branchOdMm')});}
 if(family==='FITTING'&&sub==='CAP')Object.assign(r,{length:read(row,'overCapMm'),odMm:read(row,'odMm'),wallThicknessMm:read(row,'wallMm')});
 if(component==='PIPE')Object.assign(r,{odMm:read(row,'odMm'),wallThicknessMm:read(row,'wallMm'),weightKgPerM:read(row,'weightKgPerM','weights')});
 if(component==='REDUCER')Object.assign(r,{length:read(row,'overallLengthMm'),odMm:read(row,'largeEndOdMm'),reducerSmallOdMm:read(row,'smallEndOdMm'),wallThicknessMm:first(row,['largeEndWallMm','largeEndWallThicknessMm','wallMm']),reducerSmallWallThicknessMm:first(row,['smallEndWallMm','smallEndWallThicknessMm'])});
 if(component==='FLANGE')Object.assign(r,{length:subtype==='BLIND'?first(row,['blindThicknessMm','flangeThicknessMm']):read(row,'wnLengthMm'),flangeOdMm:read(row,'flangeOdMm'),flangeThicknessMm:read(row,'flangeThicknessMm'),flangeBoltCircleMm:read(row,'pcdMm'),flangeBoltCount:read(row,'boltCount'),flangeBoreMm:read(row,'boreMm'),flangeBoltHoleMm:read(row,'boltHoleMm')});
 if(component==='LINE_BLANK')Object.assign(r,{length:read(row,'thicknessMm'),lineBlankOdMm:read(row,'outerDiaMm'),lineBlankBoreMm:read(row,'innerDiaMm'),lineBlankThicknessMm:read(row,'thicknessMm'),lineBlankCentreMm:read(row,'centerToCenterMm'),lineBlankWebWidthMm:read(row,'webWidthMm'),lineBlankWebThicknessMm:read(row,'webThicknessMm')});
 if(component==='OLET')Object.assign(r,{oletHeightMm:read(row,'heightAMm'),oletOdMm:read(row,'odMm'),oletHoleMm:read(row,'holeMm'),oletBoreMm:read(row,'innerBoreMm'),oletSocketDepthMm:read(row,'socketDepthMm'),oletSocketBoreMm:read(row,'socketBoreMm'),oletScheduleOrRating:str(row.scheduleOrRating)});
 if(component==='GASKET')Object.assign(r,{gasketOdMm:read(row,'outerDiaMm'),gasketBoreMm:read(row,'innerDiaMm'),gasketThicknessMm:read(row,'thicknessMm')});
 if(component==='VALVE'){
  const face=r.endType==='BW'?['buttWeldLengthMm','faceToFaceMm']:r.facing==='RF'?['faceToFaceRfMm','faceToFaceMm']:r.facing==='RTJ'?['faceToFaceRtjMm','faceToFaceMm']:['faceToFaceMm'];
  r.faceToFaceMm=first(row,face);r.length=r.faceToFaceMm;
  r.valveBoreMm=first(row,['boreMm','innerDiaMm']);
  if(r.endType==='WAFER')Object.assign(r,{waferOuterDiaMm:read(row,'outerDiaMm'),waferMinFlangeBoreMm:read(row,'matingFlangeBoreMm'),waferBoltCount:read(row,'boltCount'),waferBoltLengthMm:read(row,'boltLengthMm'),waferBoltDiaMm:read(row,'boltDiaMm')});
 }
 r.weight=component==='VALVE'?first(row,r.endType==='BW'?['buttWeldKg','weightKg']:['weightKg','rfRtjKg','waferKg'],'weights'):read(row,'weightKg','weights');
 // Record the actual source field selected, not a guessed column or grade.
 const fields={odMm:['odMm'],wallThicknessMm:['wallMm'],weightKgPerM:['weightKgPerM'],centerToEnd:['centerToEndMm'],runCenterToEnd:['centerToEndMm'],branchCenterToEnd:['branchCenterToEndMm'],branchOdMm:['branchOdMm'],flangeOdMm:['flangeOdMm'],flangeThicknessMm:['flangeThicknessMm'],flangeBoltCircleMm:['pcdMm'],flangeBoltCount:['boltCount'],flangeBoreMm:['boreMm'],flangeBoltHoleMm:['boltHoleMm'],valveBoreMm:['boreMm'],gasketOdMm:['outerDiaMm'],gasketBoreMm:['innerDiaMm'],gasketThicknessMm:['thicknessMm'],weight:component==='VALVE'?(r.endType==='BW'?['buttWeldKg','weightKg']:['weightKg','rfRtjKg','waferKg']):['weightKg']};
 if(component==='VALVE'&&r.endType==='WAFER')Object.assign(fields,{valveBoreMm:['boreMm','innerDiaMm'],waferOuterDiaMm:['outerDiaMm'],waferMinFlangeBoreMm:['matingFlangeBoreMm'],waferBoltCount:['boltCount'],waferBoltLengthMm:['boltLengthMm'],waferBoltDiaMm:['boltDiaMm']});
 if(component==='LINE_BLANK')Object.assign(fields,{length:['thicknessMm'],lineBlankOdMm:['outerDiaMm'],lineBlankBoreMm:['innerDiaMm'],lineBlankThicknessMm:['thicknessMm'],lineBlankCentreMm:['centerToCenterMm'],lineBlankWebWidthMm:['webWidthMm'],lineBlankWebThicknessMm:['webThicknessMm']});
 if(component==='OLET')Object.assign(fields,{oletHeightMm:['heightAMm'],oletOdMm:['odMm'],oletHoleMm:['holeMm'],oletBoreMm:['innerBoreMm'],oletSocketDepthMm:['socketDepthMm'],oletSocketBoreMm:['socketBoreMm']});
 if(component==='REDUCER')Object.assign(fields,{odMm:['largeEndOdMm'],wallThicknessMm:['largeEndWallMm','largeEndWallThicknessMm','wallMm'],reducerSmallOdMm:['smallEndOdMm'],reducerSmallWallThicknessMm:['smallEndWallMm','smallEndWallThicknessMm'],length:['overallLengthMm']});
 if(family==='FITTING'&&sub==='CAP')fields.length=['overCapMm'];
 if(component==='ELBOW'||component==='TEE')fields.length=['centerToEndMm'];
 if(component==='FLANGE')fields.length=subtype==='BLIND'?['blindThicknessMm','flangeThicknessMm']:['wnLengthMm'];
 if(component==='VALVE')fields.length=fields.faceToFaceMm=r.endType==='BW'?['buttWeldLengthMm','faceToFaceMm']:r.facing==='RF'?['faceToFaceRfMm','faceToFaceMm']:r.facing==='RTJ'?['faceToFaceRtjMm','faceToFaceMm']:['faceToFaceMm'];
 // Recover explicitly named physical values only. No nominal-size or bore multiplier.
 const physicalSourceFields={
  FLANGE:{flangeHubBaseOdMm:['flangeHubBaseOdMm','hubBaseOdMm'],flangeHubEndOdMm:['flangeHubEndOdMm','hubEndOdMm'],flangeHubLengthMm:['flangeHubLengthMm','hubLengthMm'],flangeBoltHoleMm:['flangeBoltHoleMm','boltHoleMm'],flangeBoreMm:['flangeBoreMm','boreMm']},
  TEE:{wallThicknessMm:['runWallMm','wallMm'],branchWallThicknessMm:['branchWallMm','branchWallThicknessMm']},
  VALVE:{valveBoreMm:['valveBoreMm','boreMm','innerDiaMm'],valveBodyOdMm:['valveBodyOdMm','bodyOdMm'],valveEndOdMm:['valveEndOdMm','endOdMm'],valveBodyLengthMm:['valveBodyLengthMm','bodyLengthMm'],valveEndLengthMm:['valveEndLengthMm','endLengthMm'],valveOverallHeightMm:['overallHeightMm','heightMm'],valveHandwheelDiaMm:['handwheelDiaMm'],valveBodyWidthMm:['bodyWidthMm']},
  SUPPORT:{supportPlateLengthMm:['supportPlateLengthMm','plateLengthMm'],supportPlateWidthMm:['supportPlateWidthMm','plateWidthMm'],supportPlateThicknessMm:['supportPlateThicknessMm','plateThicknessMm']}
 };
 for(const [field,keys] of Object.entries(physicalSourceFields[component]||{})){
  const candidates=[...new Set([...(fields[field]||[]),...keys])],value=first(row,candidates);
  if(r[field]==null&&value!==null)r[field]=value;
  fields[field]=candidates;
 }
 r.fieldSources={};
 if(r.materialGrade)r.fieldSources.materialGrade={recordId:r.id,revision:r.revision,source:r.source,sourceRow:r.sourceRow,sourceColumn:rawGrade?.sourceColumn??(row.materialGrade!=null?'materialGrade':'grade'),sourceValue:r.materialGrade,basis:'SOURCE_MATERIAL_GRADE'};
 for(const [field,keys] of Object.entries(fields)){
  if(r[field]==null)continue;
  const group=['weight','weightKgPerM'].includes(field)?'weights':'dimensions',factor=component==='TEE'&&field==='length'?2:1,key=keys.find(k=>{const v=read(row,k,group);return v!==null&&factor*v===r[field];});
  if(!key)continue;
  const raw=row[group]?.[key]??row[key];
  r.fieldSources[field]={recordId:r.id,revision:r.revision,source:r.source,sourceRow:r.sourceRow,sourceColumn:raw?.sourceColumn??key,sourceField:key,sourceGroup:group,sourceValue:read(row,key,group),factor,unit:raw?.unit??(field==='weightKgPerM'?'kg/m':field==='weight'?'kg':field==='flangeBoltCount'?'count':'mm'),basis:raw?.basis==='DERIVED_SOURCE_AXIAL_SPAN'?'DERIVED_SOURCE_AXIAL_SPAN':factor===2?'DERIVED_TWO_CENTER_TO_END':'SOURCE_DIMENSION',...(raw?.derivation?{derivation:raw.derivation,sourceInputs:raw.sourceInputs}: {})};
 }
 // The raw record remains available for inspection. Unsupported geometry stays unassigned.
 return r;
}
