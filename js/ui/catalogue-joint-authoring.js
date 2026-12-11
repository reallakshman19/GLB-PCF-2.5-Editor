import {matingCatalogueRows,planCatalogueJoint} from '../../core/engineering/catalogue-assembly-plan.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function appendCatalogueJoint(parent,row,library,selection,onApply,isCurrent){
 if(!onApply||selection?.type!=='PIPE'||!selection.attributes?.SEGMENT_ID||!(row.component==='FLANGE'&&row.subtype==='WN'||row.component==='LINE_BLANK'&&row.subtype==='FIGURE_8_BLANK'))return;
 const kind=row.component==='FLANGE'?'FLANGE_PAIR':'OPEN_LINE_BLANK',details=el('details');details.append(el('summary',kind==='FLANGE_PAIR'?'Insert mated flange pair':'Insert open spectacle blank between mating flanges'));
 const flange=el('select'),gasket=el('select'),status=el('p'),output=el('pre'),inputs={};
 for(const [key,label] of [['installedGasketMm','Installed gasket thickness (mm)'],['stationMm','Centre station on selected pipe (mm)'],...(kind==='OPEN_LINE_BLANK'?[['lineBlankClockDeg','Blank clock from projected model X (Y when parallel), degrees']]:[])]){
  const input=el('input');input.type='number';input.step='any';input.placeholder=label;input.setAttribute('aria-label',label);inputs[key]=input;
 }
 flange.setAttribute('aria-label','Joint flange source');gasket.setAttribute('aria-label','Joint gasket source');const apply=el('button','Insert physical joint');apply.type='button';
 if(kind==='OPEN_LINE_BLANK')details.append(el('p','Choose compatible WN flange'),flange);
 details.append(el('p','Choose compatible gasket'),gasket,...Object.values(inputs),output,status,apply);parent.append(details);
 let fs=[],gs=[],loaded=false;
 const fill=(select,rows)=>{select.replaceChildren();const p=el('option','Choose exact record');p.value='';select.append(p);for(const r of rows){const o=el('option',r.id);o.value=r.id;select.append(o);}};
 const number=k=>inputs[k]?.value.trim()?Number(inputs[k].value):null;
 const chosen=()=>({kind,flange:kind==='FLANGE_PAIR'?row:fs.find(r=>r.id===flange.value),gasket:gs.find(r=>r.id===gasket.value),lineBlank:kind==='OPEN_LINE_BLANK'?row:null,installedGasketMm:number('installedGasketMm'),lineBlankClockDeg:number('lineBlankClockDeg')});
 function show(){const p=planCatalogueJoint(chosen());output.textContent=[...p.parts.map(v=>v.role+' '+v.length+' mm'),p.totalLengthMm==null?'Installed length unresolved':'Installed length '+p.totalLengthMm+' mm',...p.warnings,p.advisory].join('\n');}
 for(const input of Object.values(inputs))input.oninput=show;flange.onchange=gasket.onchange=show;
 details.ontoggle=async()=>{if(!details.open||loaded)return;loaded=true;try{const [f,g]=await Promise.all([library.loadFamily('FLANGE'),library.loadFamily('GASKET')]);if(!isCurrent())return;fs=matingCatalogueRows(row,f,'FLANGE').filter(x=>x.subtype==='WN');gs=matingCatalogueRows(row,g,'GASKET');fill(flange,fs);fill(gasket,gs);show();}catch(e){loaded=false;status.textContent=e.message;}};
 apply.onclick=async()=>{try{const c=chosen(),p=planCatalogueJoint(c),station=number('stationMm');if(!p.compatibleSelection||station===null){status.textContent=[...p.warnings,station===null?'Enter explicit station':''].filter(Boolean).join('; ');return;}const ok=await onApply(c,station,selection);if(isCurrent())status.textContent=ok?'Physical joint inserted':'Host unchanged; review warnings';}catch(e){if(isCurrent())status.textContent=e.message;}};
}
