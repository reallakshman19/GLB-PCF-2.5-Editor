import {matingCatalogueRows,planCatalogueJoint} from '../../core/engineering/catalogue-assembly-plan.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function appendCatalogueJoint(parent,row,library,selection,onApply,isCurrent){
 if(!onApply||selection?.type!=='PIPE'||!selection.attributes?.SEGMENT_ID||!(row.component==='FLANGE'&&row.subtype==='WN'))return;
 const kind='FLANGE_PAIR',details=el('details');details.append(el('summary','Insert mated flange pair'));
 const gasket=el('select'),status=el('p'),output=el('pre'),inputs={};
 for(const [key,label] of [['installedGasketMm','Installed gasket thickness (mm)'],['stationMm','Centre station on selected pipe (mm)']]){const input=el('input');input.type='number';input.step='any';input.placeholder=label;input.setAttribute('aria-label',label);inputs[key]=input;}
 gasket.setAttribute('aria-label','Joint gasket source');const apply=el('button','Insert physical joint');apply.type='button';details.append(el('p','Choose compatible gasket'),gasket,...Object.values(inputs),output,status,apply);parent.append(details);
 let gs=[],loaded=false;
 const number=k=>inputs[k]?.value.trim()?Number(inputs[k].value):null;
 const chosen=()=>({kind,flange:row,gasket:gs.find(r=>r.id===gasket.value),installedGasketMm:number('installedGasketMm')});
 function show(){const p=planCatalogueJoint(chosen());output.textContent=[...p.parts.map(v=>v.role+' '+v.length+' mm'),p.totalLengthMm==null?'Installed length unresolved':'Installed length '+p.totalLengthMm+' mm',...p.warnings,p.advisory].join('\n');}
 for(const input of Object.values(inputs))input.oninput=show;gasket.onchange=show;
 details.ontoggle=async()=>{if(!details.open||loaded)return;loaded=true;try{const g=await library.loadFamily('GASKET');if(!isCurrent())return;gs=matingCatalogueRows(row,g,'GASKET');gasket.replaceChildren();const p=el('option','Choose exact record');p.value='';gasket.append(p);for(const r of gs){const o=el('option',r.id);o.value=r.id;gasket.append(o);}show();}catch(e){loaded=false;status.textContent=e.message;}};
 apply.onclick=async()=>{try{const c=chosen(),p=planCatalogueJoint(c),station=number('stationMm');if(!p.compatibleSelection||station===null){status.textContent=[...p.warnings,station===null?'Enter explicit station':''].filter(Boolean).join('; ');return;}const ok=await onApply(c,station,selection);if(isCurrent())status.textContent=ok?'Physical joint inserted':'Host unchanged; review warnings';}catch(e){if(isCurrent())status.textContent=e.message;}};
}
