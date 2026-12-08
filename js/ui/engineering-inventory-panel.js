import {SUPPORT_COLUMNS,supportCell} from '../../core/engineering/support-schedule.js';
import {QUANTITY_FIELDS} from '../../core/engineering/engineering-quantities.js';
import {EngineeringInventoryClient} from '../../runtime/engineering/inventory-client.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const columns=[['type','Component'],['size','Size'],['schedule','Schedule'],['pipingClass','Class'],['material','Material'],['insulation','Insulation'],['preset','Subtype / restraint'],['count','Count'],['lengthMm','Pipe length (m)'],['unresolved','Warnings'],['metalVolumeM3','Metal volume (m³)'],['capacityM3','Internal capacity (m³)'],['externalAreaM2','External area (m²)'],['insulationVolumeM3','Insulation volume (m³)'],['dryMassKg','Dry mass (kg)'],['contentsMassKg','Contents mass (kg)'],['insulationMassKg','Insulation mass (kg)'],['operatingMassKg','Operating mass (kg)']];
function display(row,k,csv=false){if(QUANTITY_FIELDS.includes(k)){const n=row.known[k];return csv?(row[k]===null?'':String(row[k])):(n?row[k].toFixed(4)+' ('+n+'/'+row.count+')':'Unknown');}return k==='lengthMm'?(row[k]/1000).toFixed(3):String(row[k]??'');}
export function attachInventoryPanel(button,engine,scheduler,status,settings){
 if(!button)return ()=>{};
 const client=new EngineeringInventoryClient({scheduler,settings});let closed=false,dialog=null,epoch=0;
 const open=async()=>{
  if(dialog?.open)return;
  const id=++epoch,snapshot=engine.getState().model;
  dialog=el('dialog');dialog.style.maxWidth='90vw';dialog.style.maxHeight='85vh';
  const heading=el('h3','Authored piping material and support inventory'),message=el('p','Calculating snapshot in independent worker…'),body=el('div');body.style.overflow='auto';body.style.maxHeight='60vh';
  const close=el('button','Close');close.onclick=()=>dialog?.close();dialog.append(heading,message,body,close);document.body.append(dialog);
  dialog.addEventListener('close',()=>{epoch++;dialog?.remove();dialog=null;},{once:true});dialog.show();
  try{
   const result=await client.report(snapshot);if(closed||id!==epoch)return;
   message.textContent=result.componentCount+' items · '+(result.pipeLengthMm/1000).toFixed(3)+' m pipe · '+result.unresolved+' warnings · '+result.source+(result.warning?' · '+result.warning:'')+(engine.getState().model!==snapshot?' · Snapshot: model has since changed':'');
   body.append(el('p','Quantity values are known-item subtotals, not complete totals unless coverage equals count. Straight pipes, circular elbows and dimensioned reducers use analytic geometry. Dimensioned support plates report the authored plate volume and mass only, not a complete support assembly. Other unsupported fittings require explicit dry mass in kg. Reducer insulation with nonzero thickness is not quantified. Blank density or dimensions remain unknown. Contents and insulation zero must be explicitly supplied.'));
   const table=el('table'),head=el('tr');for(const [,label] of columns)head.append(el('th',label));table.append(head);
   const renderRows=(start=0)=>{const end=Math.min(start+(settings?.get().inventoryReportPageSize??100),result.rows.length);for(let i=start;i<end;i++){const tr=el('tr');for(const [key] of columns)tr.append(el('td',display(result.rows[i],key)));table.append(tr);}return end;};
   body.append(table);
   let next=renderRows();const more=el('button','Show next rows');more.hidden=next>=result.rows.length;more.onclick=()=>{next=renderRows(next);more.hidden=next>=result.rows.length;};body.append(more);
   const supportDetails=el('details'),supportSummary=el('summary',(result.supports||[]).length+' individual supports'),supportTable=el('table'),supportHead=el('tr');
   supportDetails.append(supportSummary,supportTable);for(const [,label] of SUPPORT_COLUMNS)supportHead.append(el('th',label));supportTable.append(supportHead);
   const supports=result.supports||[];let supportOffset=0;const supportMore=el('button','Show next support rows'),pageSize=settings?.get().inventoryReportPageSize??100;
   const appendSupports=()=>{for(const row of supports.slice(supportOffset,supportOffset+pageSize)){const tr=el('tr');for(const [k] of SUPPORT_COLUMNS)tr.append(el('td',String(supportCell(row,k))));supportTable.append(tr);}supportOffset+=pageSize;supportMore.hidden=supportOffset>=supports.length;};supportMore.onclick=appendSupports;appendSupports();supportDetails.append(supportMore);body.append(supportDetails);
   const supportCsv=el('button','Download support schedule CSV');supportCsv.onclick=()=>{const quote=v=>'"'+String(v).replaceAll('"','""')+'"',text=[SUPPORT_COLUMNS.map(([,l])=>quote(l)).join(','),...supports.map(row=>SUPPORT_COLUMNS.map(([k])=>quote(supportCell(row,k))).join(','))].join('\n');const url=URL.createObjectURL(new Blob([text],{type:'text/csv'})),a=el('a');a.href=url;a.download='support-schedule.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};dialog.insertBefore(supportCsv,close);
   const csv=el('button','Download CSV');csv.onclick=()=>{
    const quote=v=>'"'+String(v).replaceAll('"','""')+'"',text=[columns.flatMap(([k,l])=>QUANTITY_FIELDS.includes(k)?[quote(l),quote(l+' known items')]:[quote(l)]).join(','),...result.rows.map(r=>columns.flatMap(([k])=>QUANTITY_FIELDS.includes(k)?[quote(display(r,k,true)),quote(r.known[k])]:[quote(display(r,k,true))]).join(','))].join('\n');
    const url=URL.createObjectURL(new Blob([text],{type:'text/csv'})),a=el('a');a.href=url;a.download='piping-inventory.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   };dialog.insertBefore(csv,close);
  }catch(e){if(!closed&&id===epoch){message.textContent=e.message;status?.(e.message,'active');}}
 };
 button.addEventListener('click',open);
 return ()=>{closed=true;epoch++;button.removeEventListener('click',open);dialog?.remove();client.dispose();};
}
