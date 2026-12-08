import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {supportAssembly,supportAssemblyProfile} from '../../geometry/support-assembly-kernel.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const names=['Center length','Center width','Center normal','Length','Width','Thickness','Material','Density (kg/m³)'];
export function appendSupportAssemblyEditor(container,component,engine,{onChange=()=>{},isCurrent=()=>true}={}){
 const routeId=component.attributes?.ROUTE_ID,id=component.attributes?.ENGINEERING_ATTACHMENT_ID;
 if(component.type!=='SUPPORT'||!routeId||!id)return;
 const root=el('details');root.append(el('summary','Physical support assembly parts'));
 const table=el('table'),head=el('tr'),body=el('tbody'),rows=[],status=el('p','');status.setAttribute('aria-live','polite');
 for(const n of [...names,'Part override',''])head.append(el('th',n+(names.slice(0,6).includes(n)?' (mm)':'')));const thead=el('thead');thead.append(head);table.append(thead,body);
 const wrapper=el('div');wrapper.style.overflowX='auto';wrapper.append(table);
 const add=el('button','Add assembly part'),apply=el('button','Apply support assembly');add.type=apply.type='button';
 function addRow(values=[]){
  const tr=el('tr'),fields=names.map((n,i)=>{const td=el('td'),input=el('input');input.type=i===6?'text':'number';input.step='any';input.style.width='6em';input.setAttribute('aria-label',n+(i<6?' (mm)':''));input.value=values[i]??'';td.append(input);tr.append(td);return input;});
  const explicit=el('input');explicit.type='checkbox';explicit.checked=values.length===8;explicit.setAttribute('aria-label','Use part material and density');
  for(const input of fields.slice(6))input.addEventListener('input',()=>{explicit.checked=true;});
  const overrideCell=el('td');overrideCell.append(explicit);tr.append(overrideCell);
  const entry={tr,fields,explicit},remove=el('button','Remove');remove.type='button';remove.onclick=()=>{rows.splice(rows.indexOf(entry),1);tr.remove();};const td=el('td');td.append(remove);tr.append(td);rows.push(entry);body.append(tr);
 }
 const raw=component.geometry?.supportAssemblySections||'';
 for(const line of raw.split(/[;\n]+/).filter(v=>v.trim())){
  const values=line.includes(',')?line.trim().split(',').map(v=>v.trim()):line.trim().split(/\s+/);
  if([6,8].includes(values.length))addRow(values);else status.textContent='Some existing rows have invalid columns. Raw authored text remains in Engineering properties; applying these rows explicitly replaces it.';
 }
 add.onclick=()=>addRow();
 apply.onclick=async()=>{
  const text=rows.map(r=>{const v=r.fields.map(input=>input.value);return (r.explicit.checked?v:v.slice(0,6)).join(',');}).join(';');
  const commands=[['supportProfile','BOX_ASSEMBLY'],['supportAssemblySections',text]].map(([key,value])=>createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId,id,key,value},{source:'support-assembly-editor'}));
  try{const result=await engine.executePrepared(commands,{isCurrent});if(result&&isCurrent()){
   const valid=supportAssemblyProfile({...component,geometry:{...component.geometry,supportProfile:'BOX_ASSEMBLY',supportAssemblySections:text}});
   const material=supportAssembly({...component,geometry:{...component.geometry,supportProfile:'BOX_ASSEMBLY',supportAssemblySections:text}});
   status.textContent=valid?'Assembly saved; '+rows.length+' authored parts'+(material?.materialWarnings.length?' · '+material.materialWarnings.join('; '):''):'Assembly saved with unresolved dimensions or frame; support symbol retained';onChange();
  }}catch(e){status.textContent=e.message;}
 };
 root.append(el('p','All dimensions are authored in the support local length, width and normal frame. Set plate azimuth in Engineering properties if no authored frame exists. Overlaps count once. Enter material and density for heterogeneous parts; part override uses the entered material and density (blank density is unknown); unchecked rows use authored component properties. Conflicting overlap mass stays unknown; no restraint capacity is inferred.'),wrapper,add,apply,status);
 container.append(root);
}
