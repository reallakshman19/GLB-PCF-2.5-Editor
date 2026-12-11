import {specificationValues} from '../../core/engineering/specification-registry.js';
import {appendClassCataloguePreview} from './class-catalogue-preview.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function appendSpecificationEditor(container,engine,routeId,{onChange,isCurrent,catalogueResolver}){
 const route=engine.getRoutes().find(r=>r.id===routeId);if(!route)return;
 const registry=engine.getState().model.specifications||[],root=el('details');root.append(el('summary','Project piping specifications'));
 const selected=el('select'),blank=el('option','New specification');blank.value='';selected.append(blank);
 for(const item of registry){const o=el('option',item.id+' · r'+item.revision);o.value=item.id;selected.append(o);}
 selected.value=route.specTemplateId||'';
 const name=el('input');name.placeholder='Specification name';
 const fields=[['size','Size'],['schedule','Schedule'],['odMm','Actual OD (mm)'],['wallThicknessMm','Actual wall (mm)'],['pipingClass','Piping class'],['rating','Rating'],['material','Material'],['insulation','Insulation'],['insulationThickness','Insulation thickness (mm)'],['materialDensityKgM3','Material density (kg/m³)'],['fluid','Contents / fluid identity'],['fluidDensityKgM3','Contents density (kg/m³)'],['fluidFillFraction','Contents fill fraction (0–1)'],['insulationDensityKgM3','Insulation density (kg/m³)']];
 const controls=new Map();
 const status=el('p');status.setAttribute('aria-live','polite');
 const rules=el('textarea');rules.rows=6;rules.style.width='100%';rules.setAttribute('aria-label','Exact catalogue class rules JSON');rules.placeholder='[{"component":"ELBOW","size":"DN 100","angle":90,"fields":{"subtype":"LR","schedule":"40","endType":"BW"}}]';
 const exchange=el('textarea');exchange.rows=4;exchange.style.width='100%';exchange.setAttribute('aria-label','Piping class import or export JSON');
 const retain=el('input');retain.type='checkbox';retain.checked=true;const label=el('label','Keep existing route overrides ');label.append(retain);
 function fill(){
  const t=registry.find(x=>x.id===selected.value),values=t?.values||route.spec||{};
  name.value=t?.id||'';for(const [k,c] of controls)c.value=String(values[k]??'');rules.value=JSON.stringify(values.catalogueRules||[],null,2);
 }
 root.append(selected,name);
 for(const [k,title] of fields){const l=el('label',title+' '),c=el('input');c.style.width='100%';if(['insulationThickness','odMm','wallThicknessMm','fluidFillFraction'].includes(k)||k.endsWith('KgM3')){c.type='number';c.step='any';}l.append(c);root.append(l);controls.set(k,c);}
 selected.onchange=fill;fill();
 const button=(title,fn)=>{const b=el('button',title);b.type='button';b.onclick=fn;return b;};
 async function run(command){try{const result=await engine.executeNetwork(command,{isCurrent});if(result&&isCurrent()){status.textContent='Applied';onChange?.();}}catch(e){status.textContent=e.message;}}
 const readValues=()=>{
  const values=specificationValues(registry.find(x=>x.id===name.value.trim())?.values||route.spec);
  for(const [k,c] of controls){if(c.value.trim())values[k]=c.type==='number'?Number(c.value):c.value.trim();else delete values[k];}
  values.catalogueRules=JSON.parse(rules.value.trim()||'[]');return specificationValues(values);
 };
 const ruleLabel=el('label','Size-specific catalogue rules (exact DN/NPS, optional branch and angle) ');ruleLabel.append(rules);
 const exchangeLabel=el('label','Class JSON — copy to export, paste to import ');exchangeLabel.append(exchange);
 root.append(ruleLabel,exchangeLabel,button('Export class JSON',()=>{try{exchange.value=JSON.stringify({id:name.value.trim(),values:readValues()},null,2);status.textContent='Class JSON ready to copy';}catch(e){status.textContent=e.message;}}),button('Import class JSON',()=>{try{const source=JSON.parse(exchange.value),values=specificationValues(source.values);if(!String(source.id||'').trim())throw Error('Class name required');name.value=source.id;for(const [k,c] of controls)c.value=String(values[k]??'');rules.value=JSON.stringify(values.catalogueRules||[],null,2);status.textContent='Imported draft; save to apply';}catch(e){status.textContent=e.message;}}),button('Save specification defaults',()=>{
  try{run({type:'saveSpecification',specId:name.value.trim(),values:readValues()});}catch(e){status.textContent=e.message;}
 }),label,button('Assign selected specification',()=>run({type:'assignSpecification',routeId,specId:selected.value,retain:retain.checked})),
 button('Detach — keep effective values',()=>run({type:'detachSpecification',routeId,specId:route.specTemplateId||'detached'})),status);
 if(catalogueResolver)appendClassCataloguePreview(root,{engine,routeId,registry,selected,name,retain,readValues,isCurrent,onChange,resolver:catalogueResolver});
 container.append(root);
}
