import {authorMissingFlangeDimensions,FLANGE_MISSING_FIELDS} from '../../core/engineering/catalogue-flange-dimensions.js';
import {matingCatalogueRows,planCatalogueJoint} from '../../core/engineering/catalogue-assembly-plan.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const norm=v=>String(v??'').trim().toUpperCase().replace(/^CL\s*/,'').replace(/#$/,'');
export function appendCatalogueJoint(parent,row,library,selection,onApply,isCurrent){
 if(!onApply||selection?.type!=='PIPE'||!selection.attributes?.SEGMENT_ID)return;
 const isFlange=row.component==='FLANGE'&&row.subtype==='WN',isBlank=row.component==='LINE_BLANK'&&row.subtype==='FIGURE_8_BLANK',isWafer=row.component==='VALVE'&&row.endType==='WAFER',isBlind=row.component==='FLANGE'&&row.subtype==='BLIND';
 if(!isFlange&&!isBlank&&!isWafer&&!isBlind)return;
 const details=el('details');details.append(el('summary',isFlange?'Insert mated flange pair':isBlank?'Insert spectacle blank between mating flanges':isBlind?'Terminate selected pipe outlet with blind flange':'Insert wafer valve between mating flanges'));
 const mode=el('select');mode.setAttribute('aria-label','Spectacle blank isolation position');for(const [value,label] of [['','Select open or closed position'],['OPEN_LINE_BLANK','Open — ring on pipe axis'],['CLOSED_LINE_BLANK','Closed — solid disc on pipe axis']]){const o=el('option',label);o.value=value;mode.append(o);}
 const flange=el('select'),gasket=el('select'),status=el('p'),output=el('pre'),inputs={};
 for(const [key,label] of [['installedGasketMm','Installed gasket thickness (mm)'],['boltClockDeg','Explicit flange bolt clock angle (degrees)'],...(!isBlind?[['stationMm','Centre station on selected pipe (mm)']]:[]),...(isBlank?[['lineBlankClockDeg','Blank clock from projected model X (Y when parallel), degrees']]:[])]){
  const input=el('input');input.type='number';input.step='any';input.placeholder=label;input.setAttribute('aria-label',label);inputs[key]=input;
 }
 flange.setAttribute('aria-label','Joint flange source');gasket.setAttribute('aria-label','Joint gasket source');const apply=el('button','Insert physical joint');apply.type='button';
 if(isBlank)details.append(mode);if(isBlind)details.append(el('p','The existing selected pipe outlet is the blind back face datum. Connected or protected endpoints remain unchanged.'));if(!isFlange)details.append(el('p','Choose compatible WN flange'),flange);
 const dimensions=el('details');dimensions.append(el('summary','Supplement missing flange geometry (optional, authored)'));const authored=new Map();
 for(const [prefix,fields] of [['flange',FLANGE_MISSING_FIELDS],...(isBlind?[['blind',['flangeBoltHoleMm']]]:[])])for(const key of fields){const label=prefix+' '+key+' (mm, authored only if source missing)',input=el('input');input.type='number';input.step='any';input.setAttribute('aria-label',label);const wrapper=el('label',label+' ');wrapper.append(input);dimensions.append(wrapper);authored.set(prefix+'/'+key,input);}
 details.append(el('p','Choose compatible gasket'),gasket,...Object.values(inputs),dimensions,output,status,apply);parent.append(details);
 let fs=[],gs=[],loaded=false;
 const fill=(select,rows)=>{select.replaceChildren();const p=el('option','Choose exact record');p.value='';select.append(p);for(const r of rows){const o=el('option',r.id);o.value=r.id;select.append(o);}};
 const number=k=>inputs[k]?.value.trim()?Number(inputs[k].value):null;
 const authoredValues=prefix=>Object.fromEntries([...authored].filter(([k,v])=>k.startsWith(prefix+'/')&&v.value.trim()).map(([k,v])=>[k.split('/')[1],Number(v.value)]));
 const chosen=()=>({flangeDimensions:authoredValues('flange'),blindDimensions:authoredValues('blind'),kind:isFlange?'FLANGE_PAIR':isWafer?'WAFER_VALVE':isBlind?'TERMINAL_BLIND':mode.value,flange:isFlange?row:fs.find(r=>r.id===flange.value),gasket:gs.find(r=>r.id===gasket.value),lineBlank:isBlank?row:null,valve:isWafer?row:null,blind:isBlind?row:null,boltClockDeg:number('boltClockDeg'),installedGasketMm:number('installedGasketMm'),lineBlankClockDeg:number('lineBlankClockDeg')});
 function show(){const c=chosen(),f=c.flange&&authorMissingFlangeDimensions(c.flange,c.flangeDimensions),b=c.blind&&authorMissingFlangeDimensions(c.blind,c.blindDimensions),p=planCatalogueJoint({...c,flange:f?.row,blind:b?.row});output.textContent=[...p.parts.map(v=>v.role+' '+v.length+' mm'),p.totalLengthMm==null?'Installed length unresolved':'Installed length '+p.totalLengthMm+' mm',...p.warnings,...(f?.warnings||[]),...(b?.warnings||[]),p.advisory].join('\n');}
 function updateGaskets(){const r=chosen().flange;fill(gasket,r?matingCatalogueRows(r,gs,'GASKET'):[]);show();}
 for(const input of Object.values(inputs))input.oninput=show;mode.onchange=gasket.onchange=show;flange.onchange=()=>{for(const [k,v] of authored)if(k.startsWith('flange/'))v.value='';updateGaskets();};for(const v of authored.values())v.oninput=show;
 details.ontoggle=async()=>{if(!details.open||loaded)return;loaded=true;try{const [f,g]=await Promise.all([library.loadFamily('FLANGE'),library.loadFamily('GASKET')]);if(!isCurrent())return;fs=(isWafer?f.filter(x=>['size','rating'].every(k=>norm(row[k])&&norm(row[k])===norm(x[k]))):matingCatalogueRows(row,f,'FLANGE')).filter(x=>x.subtype==='WN');gs=g;fill(flange,fs);updateGaskets();}catch(e){loaded=false;status.textContent=e.message;}};
 apply.onclick=async()=>{try{const c=chosen(),p=planCatalogueJoint(c),station=number('stationMm');if(!p.compatibleSelection||!isBlind&&station===null){status.textContent=[...p.warnings,!isBlind&&station===null?'Enter explicit station':''].filter(Boolean).join('; ');return;}const ok=await onApply(c,station,selection);if(isCurrent())status.textContent=ok?'Physical joint inserted':'Host unchanged; review warnings';}catch(e){if(isCurrent())status.textContent=e.message;}};
}
