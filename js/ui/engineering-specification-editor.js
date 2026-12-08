import {specificationValues} from '../../core/engineering/specification-registry.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function appendSpecificationEditor(container,engine,routeId,{onChange,isCurrent}){
 const route=engine.getRoutes().find(r=>r.id===routeId);if(!route)return;
 const registry=engine.getState().model.specifications||[],root=el('details');root.append(el('summary','Project piping specifications'));
 const selected=el('select'),blank=el('option','New specification');blank.value='';selected.append(blank);
 for(const item of registry){const o=el('option',item.id+' · r'+item.revision);o.value=item.id;selected.append(o);}
 selected.value=route.specTemplateId||'';
 const name=el('input');name.placeholder='Specification name';
 const fields=[['size','Size'],['schedule','Schedule'],['odMm','Actual OD (mm)'],['wallThicknessMm','Actual wall (mm)'],['pipingClass','Piping class'],['rating','Rating'],['material','Material'],['insulation','Insulation'],['insulationThickness','Insulation thickness (mm)'],['materialDensityKgM3','Material density (kg/m³)'],['fluid','Contents / fluid identity'],['fluidDensityKgM3','Contents density (kg/m³)'],['fluidFillFraction','Contents fill fraction (0–1)'],['insulationDensityKgM3','Insulation density (kg/m³)']];
 const controls=new Map();
 const status=el('p');status.setAttribute('aria-live','polite');
 const retain=el('input');retain.type='checkbox';retain.checked=true;const label=el('label','Keep existing route overrides ');label.append(retain);
 function fill(){
  const t=registry.find(x=>x.id===selected.value),values=t?.values||route.spec||{};
  name.value=t?.id||'';for(const [k,c] of controls)c.value=String(values[k]??'');
 }
 root.append(selected,name);
 for(const [k,title] of fields){const l=el('label',title+' '),c=el('input');c.style.width='100%';if(['insulationThickness','odMm','wallThicknessMm','fluidFillFraction'].includes(k)||k.endsWith('KgM3')){c.type='number';c.step='any';}l.append(c);root.append(l);controls.set(k,c);}
 selected.onchange=fill;fill();
 const button=(title,fn)=>{const b=el('button',title);b.type='button';b.onclick=fn;return b;};
 async function run(command){try{const result=await engine.executeNetwork(command,{isCurrent});if(result&&isCurrent()){status.textContent='Applied';onChange?.();}}catch(e){status.textContent=e.message;}}
 root.append(button('Save specification defaults',()=>{
  const values=specificationValues(registry.find(x=>x.id===name.value.trim())?.values||route.spec);
  for(const [k,c] of controls){if(c.value.trim())values[k]=c.type==='number'?Number(c.value):c.value.trim();else delete values[k];}
  run({type:'saveSpecification',specId:name.value.trim(),values});
 }),label,button('Assign selected specification',()=>run({type:'assignSpecification',routeId,specId:selected.value,retain:retain.checked})),
 button('Detach — keep effective values',()=>run({type:'detachSpecification',routeId,specId:route.specTemplateId||'detached'})),status);
 container.append(root);
}
