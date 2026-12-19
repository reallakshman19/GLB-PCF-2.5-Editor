import {QUANTITY_FIELDS} from '../../core/engineering/engineering-quantities.js';
export const MTO_COLUMNS=[['type','Component'],['size','Size'],['schedule','Schedule'],['pipingClass','Class'],['material','Material'],['materialSpecification','Material specification'],['materialSpecificationEdition','Material edition'],['materialCondition','Material condition'],['materialAuthority','Material authority'],['materialSource','Material source'],['materialLocator','Material locator'],['materialGrade','Material grade'],['materialProductForm','Material product form'],['insulation','Insulation'],['preset','Subtype / restraint'],['rating','Rating'],['facing','Facing'],['endType','End type'],['catalogueRecordId','Catalogue record'],['catalogueRevision','Source revision'],['placementStatus','Placement status'],['actualOdMm','Actual OD (mm)'],['actualWallMm','Actual wall (mm)'],['outletOdMm','Outlet OD (mm)'],['outletWallMm','Outlet wall (mm)'],['materialDensityKgM3','Material density (kg/m³)'],['fluid','Fluid'],['fluidDensityKgM3','Contents density (kg/m³)'],['fillFraction','Authored fill fraction'],['fillBasis','Contents basis'],['insulationThicknessMm','Insulation thickness (mm)'],['insulationDensityKgM3','Insulation density (kg/m³)'],['count','Count'],['lengthMm','Pipe length (m)'],['unresolved','Warnings'],['stockMetalVolumeM3','Uncut cylindrical stock metal (m³)'],['catalogueProcurementMassKg','Catalogue pipe stock mass (kg)'],['metalVolumeM3','Installed metal volume (m³)'],['capacityM3','Internal capacity (m³)'],['externalAreaM2','External area (m²)'],['pipingLateralAreaM2','Piping lateral skin (m²)'],['supportExposedAreaM2','Support exposed area (m²)'],['supportTotalBoundaryAreaM2','Support total boundary (m²)'],['supportExteriorAccessibleAreaM2','Support exterior accessible (m²)'],['supportEnclosedCavityAreaM2','Support enclosed cavity (m²)'],['insulationVolumeM3','Insulation volume (m³)'],['modeledMetalMassKg','Modeled metal mass (kg)'],['dryMassKg','Dry mass (kg)'],['contentsMassKg','Contents mass (kg)'],['insulationMassKg','Insulation mass (kg)'],['operatingMassKg','Operating mass (kg)'],['supportHardwareStatus','Support hardware status'],['hostPipeOdMm','Host pipe OD (mm)'],['hostPipeWallMm','Host pipe wall (mm)']];
const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
export const OCCURRENCE_COLUMNS=[['owner','Owner'],['occurrenceId','Occurrence ID'],['routeId','Route ID'],['segmentId','Segment ID'],['attachmentId','Attachment ID'],['pipeline','Pipeline'],['assemblyId','Assembly ID'],['assemblyRole','Assembly role'],['catalogueSource','Catalogue source'],['catalogueFieldSources','Catalogue field trace'],['catalogueOverrides','Catalogue overrides'],['originalCatalogueId','Original catalogue ID'],['quantityStatus','Quantity status'],['warningText','Warning detail'],...MTO_COLUMNS];
export function* inventoryCsvLines(rows,columns=MTO_COLUMNS,{includeHeader=true}={}){
 const fields=columns.map(([k,l])=>({k,l,quantity:QUANTITY_FIELDS.includes(k)}));
 if(includeHeader)yield fields.flatMap(({l,quantity})=>quantity?[quote(l),quote(l+' known items')]:[quote(l)]).join(',')+'\n';
 for(const r of rows)yield fields.flatMap(({k,quantity})=>quantity?[quote(r[k]),quote(r.known[k]??0)]:[quote(k==='lengthMm'?r[k]/1000:r[k])]).join(',')+'\n';
}
export function inventoryCsv(result,columns=MTO_COLUMNS){
 const rows=columns===OCCURRENCE_COLUMNS?result.occurrenceRows||[]:result.physicalRows||result.rows||[];
 return [...inventoryCsvLines(rows,columns)].join('');
}
// Transfer encoded buffers instead of a duplicate occurrence model.
export async function encodeOccurrenceCsv(rows,{chunkRows,yieldControl=()=>Promise.resolve(),signal,includeHeader=true}={}){
 if(!Number.isSafeInteger(chunkRows)||chunkRows<1)throw Error('Valid CSV chunk row setting required');
 const encoder=new TextEncoder(),chunks=[];let block=[],rowCount=0,bytes=0;
 const flush=()=>{if(!block.length)return;const b=encoder.encode(block.join(''));chunks.push(b.buffer);bytes+=b.byteLength;block=[];};
 for(const line of inventoryCsvLines(rows,OCCURRENCE_COLUMNS,{includeHeader})){
  if(signal?.aborted)throw new DOMException('Inventory export cancelled','AbortError');
  block.push(line);rowCount++;if(block.length>=chunkRows){flush();await yieldControl();}
 }
 if(signal?.aborted)throw new DOMException('Inventory export cancelled','AbortError');
 flush();return {csvChunks:chunks,csvBytes:bytes,occurrenceCount:rowCount-Number(includeHeader)};
}
