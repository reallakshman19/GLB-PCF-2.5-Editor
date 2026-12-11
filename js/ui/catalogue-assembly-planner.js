import {matingCatalogueRows,planFlangedValveAssembly} from '../../core/engineering/catalogue-assembly-plan.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function appendFlangedAssemblyPlanner(parent,valve,library,isCurrent){
 if(valve.component!=='VALVE'||!valve.facing||!valve.rating||!valve.size)return;
 const root=el('details');root.append(el('summary','Plan butt-weld pipe / flanged valve assembly'));
 const status=el('p','Open to load exact mating selections'),flange=el('select'),gasket=el('select'),thickness=el('input'),result=el('pre');
 flange.setAttribute('aria-label','Mating flange catalogue record');gasket.setAttribute('aria-label','Mating gasket catalogue record');
 thickness.type='number';thickness.step='any';thickness.min='0';thickness.setAttribute('aria-label','Installed gasket thickness mm');thickness.placeholder='Explicit installed thickness (mm)';
 root.append(status,el('p','Mating weld-neck flange'),flange,el('p','Mating gasket'),gasket,el('p','Installed thickness per gasket'),thickness,result);parent.append(root);
 let flanges=[],gaskets=[],loaded=false;
 const addOptions=(select,rows)=>{select.replaceChildren();const blank=el('option','Choose exact source record');blank.value='';select.append(blank);for(const r of rows){const o=el('option',[r.subtype,r.id,r.dataStatus].filter(Boolean).join(' · '));o.value=r.id;select.append(o);}};
 function update(){
  const f=flanges.find(r=>r.id===flange.value),g=gaskets.find(r=>r.id===gasket.value),mm=thickness.value.trim()?Number(thickness.value):null,p=planFlangedValveAssembly(valve,f,g,mm);
  result.textContent=[...p.parts.map(v=>v.role+': '+v.lengthMm+' mm — '+v.recordId),p.totalLengthMm===null?'Assembly length unresolved':'Proposed installed axial length: '+p.totalLengthMm+' mm',p.proposedBoltPositions===null?'Bolting positions unresolved':'Mating flange bolt positions: '+p.proposedBoltPositions+' (provisional, valve pattern not established)',...p.warnings,p.advisory,'Planning preview only; ordinary insertion remains available.'].join('\n');
 }
 flange.onchange=gasket.onchange=thickness.oninput=update;
 root.ontoggle=async()=>{if(!root.open||loaded)return;loaded=true;status.textContent='Loading source families…';try{
  const [fs,gs]=await Promise.all([library.loadFamily('FLANGE'),library.loadFamily('GASKET')]);if(!isCurrent())return;
  flanges=matingCatalogueRows(valve,fs,'FLANGE').filter(r=>r.subtype==='WN');gaskets=matingCatalogueRows(valve,gs,'GASKET');addOptions(flange,flanges);addOptions(gasket,gaskets);status.textContent=flanges.length+' exact flange choices; '+gaskets.length+' exact gasket choices. Unknown dimensions are not inferred.';update();
 }catch(e){loaded=false;if(isCurrent())status.textContent=e.message;}};
}
