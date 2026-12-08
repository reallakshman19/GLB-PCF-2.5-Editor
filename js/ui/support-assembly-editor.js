import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {supportAssemblyProfile} from '../../geometry/support-assembly-kernel.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const names=['Center length','Center width','Center normal','Length','Width','Thickness'];
export function appendSupportAssemblyEditor(container,component,engine,{onChange=()=>{},isCurrent=()=>true}={}){
 const routeId=component.attributes?.ROUTE_ID,id=component.attributes?.ENGINEERING_ATTACHMENT_ID;
 if(component.type!=='SUPPORT'||!routeId||!id)return;
 const root=el('details');root.append(el('summary','Physical support assembly parts'));
 const table=el('table'),head=el('tr'),body=el('tbody'),rows=[],status=el('p','');status.setAttribute('aria-live','polite');
 for(const n of [...names,''])head.append(el('th',n+(n?' (mm)':'')));const thead=el('thead');thead.append(head);table.append(thead,body);
 const wrapper=el('div');wrapper.style.overflowX='auto';wrapper.append(table);
 const add=el('button','Add assembly part'),apply=el('button','Apply support assembly');add.type=apply.type='button';
 function addRow(values=[]){
  const tr=el('tr'),fields=names.map((n,i)=>{const td=el('td'),input=el('input');input.type='number';input.step='any';input.style.width='6em';input.setAttribute('aria-label',n+' (mm)');input.value=values[i]??'';td.append(input);tr.append(td);return input;});
  const entry={tr,fields},remove=el('button','Remove');remove.type='button';remove.onclick=()=>{rows.splice(rows.indexOf(entry),1);tr.remove();};const td=el('td');td.append(remove);tr.append(td);rows.push(entry);body.append(tr);
 }
 const raw=component.geometry?.supportAssemblySections||'';
 for(const line of raw.split(/[;\n]+/).filter(v=>v.trim())){
  const values=line.includes(',')?line.trim().split(',').map(v=>v.trim()):line.trim().split(/\s+/);
  if(values.length===6)addRow(values);else status.textContent='Some existing rows have invalid columns. Raw authored text remains in Engineering properties; applying these rows explicitly replaces it.';
 }
 add.onclick=()=>addRow();
 apply.onclick=async()=>{
  const text=rows.map(r=>r.fields.map(input=>input.value).join(',')).join(';');
  const commands=[['supportProfile','BOX_ASSEMBLY'],['supportAssemblySections',text]].map(([key,value])=>createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId,id,key,value},{source:'support-assembly-editor'}));
  try{const result=await engine.executePrepared(commands,{isCurrent});if(result&&isCurrent()){
   const valid=supportAssemblyProfile({...component,geometry:{...component.geometry,supportProfile:'BOX_ASSEMBLY',supportAssemblySections:text}});
   status.textContent=valid?'Assembly saved; '+rows.length+' authored parts':'Assembly saved with unresolved dimensions or frame; support symbol retained';onChange();
  }}catch(e){status.textContent=e.message;}
 };
 root.append(el('p','All dimensions are authored in the support local length, width and normal frame. Set plate azimuth in Engineering properties if no authored frame exists. Overlaps count once; no restraint capacity is inferred.'),wrapper,add,apply,status);
 container.append(root);
}
