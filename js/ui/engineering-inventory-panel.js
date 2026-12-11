import {MTO_COLUMNS,OCCURRENCE_COLUMNS,inventoryCsv} from '../../formats/engineering/export-mto-csv.js';
import {engineeringTablePages} from './engineering-table-pages.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
import {SUPPORT_COLUMNS,supportCell} from '../../core/engineering/support-schedule.js';
import {QUANTITY_FIELDS} from '../../core/engineering/engineering-quantities.js';
import {EngineeringInventoryClient} from '../../runtime/engineering/inventory-client.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const columns=[['type','Component'],['size','Size'],['schedule','Schedule'],['pipingClass','Class'],['material','Material'],['insulation','Insulation'],['preset','Subtype / restraint'],['count','Count'],['lengthMm','Pipe length (m)'],['unresolved','Warnings'],['metalVolumeM3','Metal volume (m³)'],['capacityM3','Internal capacity (m³)'],['pipingLateralAreaM2','Piping lateral skin (m²)'],['supportTotalBoundaryAreaM2','Support total boundary (m²)'],['supportExteriorAccessibleAreaM2','Support exterior-accessible (m²)'],['supportEnclosedCavityAreaM2','Support enclosed cavity (m²)'],['insulationVolumeM3','Insulation volume (m³)'],['modeledMetalMassKg','Modeled metal mass (kg)'],['dryMassKg','Dry mass (kg)'],['contentsMassKg','Contents mass (kg)'],['insulationMassKg','Insulation mass (kg)'],['operatingMassKg','Operating mass (kg)']];
const physicalColumns=[['rating','Rating'],['facing','Facing'],['endType','End type'],['catalogueRecordId','Catalogue record'],['catalogueRevision','Source revision'],['placementStatus','Placement status'],['actualOdMm','Actual OD (mm)'],['actualWallMm','Actual wall (mm)'],['outletOdMm','Outlet / branch OD (mm)'],['outletWallMm','Outlet / branch wall (mm)'],['materialDensityKgM3','Material density (kg/m³)'],['fluid','Fluid'],['fluidDensityKgM3','Contents density (kg/m³)'],['fillFraction','Authored fill fraction'],['fillBasis','Contents basis'],['insulationThicknessMm','Insulation thickness (mm)'],['insulationDensityKgM3','Insulation density (kg/m³)']];
const detailColumns=MTO_COLUMNS;
function display(row,k,csv=false){if(QUANTITY_FIELDS.includes(k)){const n=row.known[k];return csv?(row[k]===null?'':String(row[k])):(n?row[k].toFixed(4)+' ('+n+'/'+row.count+')':'Unknown');}return k==='lengthMm'?(row[k]/1000).toFixed(3):String(row[k]??'');}
export function attachInventoryPanel(button,engine,scheduler,status,settings){
 if(!button)return ()=>{};
 const client=new EngineeringInventoryClient({scheduler,settings});let closed=false,dialog=null,epoch=0,exportController=null;
 const open=async()=>{
  if(dialog?.open)return;
  const id=++epoch,snapshot=engine.getState().model;
  dialog=el('dialog');dialog.style.maxWidth='90vw';dialog.style.maxHeight='85vh';
  const heading=el('h3','Authored piping material and support inventory'),message=el('p','Calculating snapshot in independent worker…'),body=el('div');body.style.overflow='auto';body.style.maxHeight='60vh';
  const close=el('button','Close');close.onclick=()=>dialog?.close();dialog.append(heading,message,body,close);document.body.append(dialog);
  dialog.addEventListener('close',()=>{epoch++;exportController?.abort();exportController=null;dialog?.remove();dialog=null;},{once:true});dialog.show();
  try{
   const result=await client.report(snapshot);if(closed||id!==epoch)return;
   message.textContent=result.componentCount+' items · '+(result.pipeLengthMm/1000).toFixed(3)+' m pipe · '+result.unresolved+' warnings · '+result.source+(result.warning?' · '+result.warning:'')+(engine.getState().model!==snapshot?' · Snapshot: model has since changed':'');
   body.append(el('p','Uncut stock and catalogue pipe mass are separate from installed metal. No cutting allowance or fitting purchase mass is inferred. Quantity values are known-item subtotals, not complete totals unless coverage equals count. Metal and capacity describe the authored physical profile: pipes, bends, reducers, tees, flanges, valve bodies and support plates, box assemblies and simple polygon prisms. Modeled metal mass uses explicit density; complete valve dry mass requires explicit kg because unspecified trim, bonnet and actuator are not inferred. Support box overlaps count once; conflicting material overlap or missing part density leaves calculated assembly mass unknown. Unsupported geometry remains unknown. Independent derived Boolean solids are excluded from piping inventory to avoid double-counting the retained operands. Insulation quantities are calculated only for supported explicit physical geometry. Blank density or dimensions remain unknown. Contents use full capacity unless an authored fill fraction is present; structural supports have no process capacity. Insulation zero must be explicitly supplied. Detailed rows separate actual dimensions and densities; blank values are not inferred. Piping lateral skin excludes end faces, bores and bolt holes. Support total boundary includes sealed cavity faces; exterior-accessible and enclosed cavity areas are reported separately when established. Through-hole walls are exterior-accessible. Orthogonal box assemblies currently report total boundary only in the separate fields. These area bases do not establish a coating specification. Tolerance-sensitive solid quantities carry support-schedule warnings.'));
   const reportRows=result.physicalRows||result.rows,reportColumns=result.physicalRows?detailColumns:columns;
   const table=el('table'),head=el('tr');for(const [,label] of reportColumns)head.append(el('th',label));table.append(head);
   const pageSize=()=>settings?.get().inventoryReportPageSize??RUNTIME_SETTINGS.inventoryReportPageSize.initial;
   const pages=engineeringTablePages({table,count:()=>reportRows.length,pageSize,label:'Inventory rows',renderRow(i){const tr=el('tr');for(const [key] of reportColumns)tr.append(el('td',display(reportRows[i],key)));return tr;}});body.append(table,pages.nav);
   const supportDetails=el('details'),supportSummary=el('summary',(result.supports||[]).length+' individual supports'),supportTable=el('table'),supportHead=el('tr');
   supportDetails.append(supportSummary,supportTable);for(const [,label] of SUPPORT_COLUMNS)supportHead.append(el('th',label));supportTable.append(supportHead);
   const supports=result.supports||[];const supportPages=engineeringTablePages({table:supportTable,count:()=>supports.length,pageSize,label:'Support rows',renderRow(i){const tr=el('tr');for(const [k] of SUPPORT_COLUMNS)tr.append(el('td',String(supportCell(supports[i],k))));return tr;}});supportDetails.append(supportPages.nav);body.append(supportDetails);
   const supportCsv=el('button','Download support schedule CSV');supportCsv.onclick=()=>{const quote=v=>'"'+String(v).replaceAll('"','""')+'"',text=[SUPPORT_COLUMNS.map(([,l])=>quote(l)).join(','),...supports.map(row=>SUPPORT_COLUMNS.map(([k])=>quote(supportCell(row,k))).join(','))].join('\n');const url=URL.createObjectURL(new Blob([text],{type:'text/csv'})),a=el('a');a.href=url;a.download='support-schedule.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};dialog.insertBefore(supportCsv,close);
   const csv=el('button','Download CSV');csv.onclick=()=>{
    const text=inventoryCsv(result,reportColumns);
    const url=URL.createObjectURL(new Blob([text],{type:'text/csv'})),a=el('a');a.href=url;a.download='piping-inventory.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   };dialog.insertBefore(csv,close);
   const occurrenceCsv=el('button','Download occurrence MTO CSV');occurrenceCsv.onclick=async()=>{try{exportController?.abort();const controller=new AbortController();exportController=controller;const details=await client.report(snapshot,{occurrenceCsv:true,signal:controller.signal});if(closed||id!==epoch||controller.signal.aborted)return;const url=URL.createObjectURL(new Blob(details.csvChunks,{type:'text/csv'})),a=el('a');a.href=url;a.download='engineering-mto-occurrences.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){if(!closed&&id===epoch&&e.name!=='AbortError')status(e.message,'active');}};dialog.insertBefore(occurrenceCsv,close);
  }catch(e){if(!closed&&id===epoch){message.textContent=e.message;status?.(e.message,'active');}}
 };
 button.addEventListener('click',open);
 return ()=>{closed=true;epoch++;exportController?.abort();button.removeEventListener('click',open);dialog?.remove();client.dispose();};
}
