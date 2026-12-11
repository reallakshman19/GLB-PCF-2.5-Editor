const num=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
export function nominalInventoryGroup(c){
 const a=c.attributes||{},g=c.geometry||{};
 return {type:String(c.type||'UNKNOWN'),size:a.SIZE??a.BORE??g.bore??'',schedule:a.SCHEDULE??'',pipingClass:a['PIPING-CLASS']??'',material:a['MATERIAL-GRADE']??a.MATERIAL??'',insulation:a['INSULATION-SPEC']??'',preset:a['SUPPORT-KIND']??a.SUBTYPE??''};
}
export const PHYSICAL_GROUP_FIELDS=['materialSpecification','materialSpecificationEdition','materialGrade','materialProductForm','materialCondition','materialAuthority','materialSource','materialLocator','rating','facing','endType','catalogueRecordId','catalogueRevision','placementStatus','actualOdMm','actualWallMm','outletOdMm','outletWallMm','materialDensityKgM3','fluid','fluidDensityKgM3','fillFraction','fillBasis','insulationThicknessMm','insulationDensityKgM3'];
export function physicalInventoryGroup(c){
 const a=c.attributes||{},g=c.geometry||{};
 return {...nominalInventoryGroup(c),materialSpecification:a['MATERIAL-SPECIFICATION']??'',materialSpecificationEdition:a['MATERIAL-SPECIFICATION-EDITION']??'',materialCondition:a['MATERIAL-CONDITION']??'',materialAuthority:a['MATERIAL-AUTHORITY']??'',materialSource:a['MATERIAL-SOURCE']??'',materialLocator:a['MATERIAL-LOCATOR']??'',materialGrade:a['MATERIAL-GRADE']??'',materialProductForm:a['MATERIAL-PRODUCT-FORM']??'',rating:a.RATING??'',facing:a.FACING??'',endType:a.ENDTYPE??'',catalogueRecordId:a['CATALOGUE-RECORD-ID']??'',catalogueRevision:a['CATALOGUE-REVISION']??'',placementStatus:a['ENGINEERING-PLACEMENT-STATUS']??'',actualOdMm:num(g.odMm),actualWallMm:num(g.wallThicknessMm),outletOdMm:num(g.reducerSmallOdMm??g.branchOdMm),outletWallMm:num(g.reducerSmallWallThicknessMm??g.branchWallThicknessMm),materialDensityKgM3:num(a['MATERIAL-DENSITY-KG-M3']),fluid:a.FLUID??'',fluidDensityKgM3:num(a['FLUID-DENSITY-KG-M3']),fillFraction:Object.hasOwn(a,'FLUID-FILL-FRACTION')?num(a['FLUID-FILL-FRACTION']):null,fillBasis:Object.hasOwn(a,'FLUID-FILL-FRACTION')?'Authored fraction':'Full-capacity basis',insulationThicknessMm:num(a['INSULATION-THICKNESS']),insulationDensityKgM3:num(a['INSULATION-DENSITY-KG-M3'])};
}
export function nominalFromPhysical(row){
 const {type,size,schedule,pipingClass,material,insulation,preset}=row;
 return {type,size,schedule,pipingClass,material,insulation,preset};
}
