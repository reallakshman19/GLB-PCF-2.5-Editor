import {matingCatalogueRows,planFlangedValveAssembly} from '../../core/engineering/catalogue-assembly-plan.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function appendFlangedAssemblyPlanner(parent,valve,library,isCurrent,{onApply,selection}={}){
 if(valve.component!=='VALVE'||!valve.facing||!valve.rating||!valve.size)return;
 const replacing=!!selection?.attributes?.['ASSEMBLY-ID'];if(replacing&&selection.attributes['ASSEMBLY-KIND']==='TERMINAL_BLIND')return;
 const root=el('details');root.append(el('summary','Plan butt-weld pipe / flanged valve assembly'));
 const status=el('p','Open to load exact mating selections'),flange=el('select'),gasket=el('select'),thickness=el('input'),result=el('pre'),station=el('input'),apply=el('button',replacing?'Replace entire flanged assembly':'Insert connected assembly');
 station.type='number';station.step='any';station.setAttribute('aria-label','Assembly centre station from pipe inlet mm');station.placeholder='Station from pipe inlet (mm)';apply.type='button';
 flange.setAttribute('aria-label','Mating flange catalogue record');gasket.setAttribute('aria-label','Mating gasket catalogue record');
 thickness.type='number';thickness.step='any';thickness.min='0';thickness.setAttribute('aria-label','Installed gasket thickness mm');thickness.placeholder='Explicit installed thickness (mm)';
 const networkRelief=el('input');networkRelief.type='checkbox';networkRelief.setAttribute('aria-label','Allow connected network relief');if(replacing){const label=el('label','Allow connected network relief (linked faces may move with their piping) ');label.append(networkRelief);root.append(label);}
 root.append(status,el('p','Mating weld-neck flange'),flange,el('p','Mating gasket'),gasket,el('p','Installed thickness per gasket'),thickness,result);if(onApply&&replacing)root.append(el('p','Replace complete selected assembly at its existing centre'),apply);else if(onApply&&selection?.type==='PIPE'&&selection.attributes?.SEGMENT_ID)root.append(el('p','Centre station on selected pipe'),station,apply);else root.append(el('p','Select an authored pipe span before opening the catalogue to insert this assembly.'));parent.append(root);
 let flanges=[],gaskets=[],loaded=false;
 const addOptions=(select,rows)=>{select.replaceChildren();const blank=el('option','Choose exact source record');blank.value='';select.append(blank);for(const r of rows){const o=el('option',[r.subtype,r.id,r.dataStatus].filter(Boolean).join(' · '));o.value=r.id;select.append(o);}};
 function chosen(){return {networkRelief:replacing&&networkRelief.checked,valve,flange:flanges.find(r=>r.id===flange.value),gasket:gaskets.find(r=>r.id===gasket.value),installedGasketMm:thickness.value.trim()?Number(thickness.value):null};}
 function update(){
  const c=chosen(),p=planFlangedValveAssembly(c.valve,c.flange,c.gasket,c.installedGasketMm);
  result.textContent=[...p.parts.map(v=>v.role+': '+v.lengthMm+' mm — '+v.recordId),p.totalLengthMm===null?'Assembly length unresolved':'Proposed installed axial length: '+p.totalLengthMm+' mm',p.proposedBoltPositions===null?'Bolting positions unresolved':'Mating flange bolt positions: '+p.proposedBoltPositions+' (provisional, valve pattern not established)',...p.warnings,p.advisory,'Physical insertion uses the selected host; missing geometry is advisory and ordinary insertion remains available.'].join('\n');
 }
 flange.onchange=gasket.onchange=thickness.oninput=update;
 apply.onclick=async()=>{try{if(!replacing&&!station.value.trim())throw Error('Enter centre station in mm');const c=chosen(),p=planFlangedValveAssembly(c.valve,c.flange,c.gasket,c.installedGasketMm);if(!p.compatibleSelection){status.textContent=p.warnings.join('; ');return;}status.textContent='Inserting through engineering transaction…';const applied=await onApply?.(c,Number(station.value),selection);if(isCurrent())status.textContent=applied?'Assembly inserted':'Host unchanged; review engineering warnings';}catch(e){if(isCurrent())status.textContent=e.message;}};
 root.ontoggle=async()=>{if(!root.open||loaded)return;loaded=true;status.textContent='Loading source families…';try{
  const [fs,gs]=await Promise.all([library.loadFamily('FLANGE'),library.loadFamily('GASKET')]);if(!isCurrent())return;
  flanges=matingCatalogueRows(valve,fs,'FLANGE').filter(r=>r.subtype==='WN');gaskets=matingCatalogueRows(valve,gs,'GASKET');addOptions(flange,flanges);addOptions(gasket,gaskets);status.textContent=flanges.length+' exact flange choices; '+gaskets.length+' exact gasket choices. Unknown dimensions are not inferred.';update();
 }catch(e){loaded=false;if(isCurrent())status.textContent=e.message;}};
}
