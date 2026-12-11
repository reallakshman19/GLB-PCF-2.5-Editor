import {classAssemblyMatches} from '../../core/engineering/class-assembly-resolution.js';
import {resolveClassCataloguePlan} from '../../core/engineering/catalogue-class-application.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function appendClassCataloguePreview(parent,{engine,routeId,registry,selected,name,retain,readValues,isCurrent,onChange,resolver}){
 const section=el('details');section.append(el('summary','Class-wide source replacement preview'));
 const mode=el('select'),save=el('option','Save class and update assigned lines'),assign=el('option','Assign selected class to this line');save.value='saveSpecification';assign.value='assignSpecification';mode.append(save,assign);
 const preview=el('button','Preview actual source replacements'),apply=el('button','Apply previewed class changes'),output=el('pre');
 preview.type=apply.type='button';section.append(mode,preview,apply,output);parent.append(section);let draft=null,generation=0;
 function invalidate(){draft=null;generation++;output.textContent='Preview current class values and model before applying replacements.';}
 mode.onchange=invalidate;parent.addEventListener('input',e=>{if(!section.contains(e.target))invalidate();});
 preview.onclick=async()=>{const ticket=++generation;draft=null;try{
  const model=engine.getState().model,type=mode.value,specId=type==='saveSpecification'?name.value.trim():selected.value,template=registry.find(r=>r.id===specId);
  if(!specId||type==='assignSpecification'&&!template)throw Error('Select or name a project piping class');
  const values=type==='saveSpecification'?readValues():template.values;
  const routes=engine.getRoutes().filter(r=>type==='saveSpecification'?r.specTemplateId===specId:r.id===routeId);
  const plan=await resolveClassCataloguePlan(routes,values,resolver,{retain:retain.checked});
  if(ticket!==generation||!isCurrent()||engine.getState().model!==model)return;
  const command={type,specId,routeId,values,retain:retain.checked,catalogueEdits:plan.edits,catalogueWarnings:plan.warnings},prepared=await engine.previewNetwork(command);
  if(ticket!==generation||!isCurrent()||engine.getState().model!==model)return;
  const changed=plan.edits.filter(e=>{const r=prepared.routes.find(x=>x.id===e.routeId);return e.assembly?Boolean(r&&classAssemblyMatches(r,e)):e.component==='PIPE'?r?.segments.find(s=>s.id===e.id)?.properties?.custom?.['CATALOGUE-RECORD-ID']===e.row.id:r?.engineering?.find(s=>s.id===e.id)?.payload?.catalogueRecordId===e.row.id;});
  draft={command,model};output.textContent=[routes.length+' assigned routes; '+changed.length+' exact proposed occurrence definitions',...changed.map(e=>e.routeId+'/'+e.id+' → '+(e.assembly?Object.values(e.assembly).filter(v=>v?.id).map(v=>v.id).join(' + '):e.row.id)),...(prepared.warnings||[]),'Changed takeouts use the existing connected fit; infeasible placements retain original occurrences with warnings.'].join('\n');
 }catch(e){if(ticket===generation)output.textContent=e.message;}};
 apply.onclick=async()=>{try{if(!draft||engine.getState().model!==draft.model)throw Error('Preview the current model first');const current=draft,done=await engine.executeNetwork(current.command,{isCurrent:()=>isCurrent()&&engine.getState().model===current.model});if(done){draft=null;output.textContent=['Class changes applied',...(done.warnings||[])].join('\n');onChange?.();}}catch(e){output.textContent=e.message;}};
}
