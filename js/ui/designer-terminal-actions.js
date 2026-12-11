import {createLatestPreviewQueue} from './latest-preview-queue.js';
import {appendNozzleAuthoring,appendEquipmentShellAuthoring} from './designer-nozzle-authoring.js';
import {physicalTerminalPreview,renderTerminalPreview} from './designer-terminal-preview.js';
import {authoredNozzleFrame} from '../../core/engineering/authored-nozzle.js';
import {planTerminalRoute,terminalFrame,describeTerminalPlan} from '../../core/engineering/terminal-route-plan.js';
import {resolveTerminalCatalogueBends} from '../../core/engineering/terminal-catalogue-resolution.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const option=(value,label)=>{const n=el('option',label);n.value=value;return n;};
const button=(label,action)=>{const b=el('button',label);b.type='button';b.onclick=action;return b;};
function field(root,label,control){const w=el('label',label+' ');control.setAttribute('aria-label',label);w.append(control);root.append(w);return control;}
const pt=p=>[p.x,p.y,p.z].map(v=>v.toFixed(3)).join(', ');
export function appendDesignerTerminalActions(root,t,engine,{isCurrent,onChange,prepareCatalogue,resolveComponent,onStatus,onViewPreset}){
 const detail=el('details');detail.append(el('summary','Connect / trim pipe terminal'));
 const from=field(detail,'Source terminal',el('select'));from.append(option(t.record.from,'Start'),option(t.record.to,'End'));
 const status=el('p');status.setAttribute('aria-live','polite');
 const currentModel=()=>engine.getState().model,ref=()=>({routeId:t.routeId,nodeId:from.value});
 const search=field(detail,'Target route ID or line number',el('input')),dest=field(detail,'Target terminal',el('select'));dest.append(option('','Choose target'));
 const previewBox=el('div');previewBox.setAttribute('aria-live','polite');
 let candidates=[],prepared=null,generation=0;const previews=createLatestPreviewQueue();
 function invalidate(){generation++;previews.clear();prepared=null;previewBox.replaceChildren();}
 function find(){invalidate();candidates=[];dest.replaceChildren(option('','Choose target'));
  const q=search.value.trim().toLowerCase();if(!q){status.textContent='Enter an existing route ID or line number';return;}
  const model=currentModel();
  for(const r of model.routes){if(r.id===t.routeId||![r.id,r.spec?.pipelineRef,r.spec?.pipeline].some(v=>String(v||'').toLowerCase()===q))continue;
   // Enumerate only one-incidence terminals on explicitly requested routes.
   const counts=new Map();for(const s of r.segments||[])for(const n of [s.from,s.to])counts.set(n,(counts.get(n)||0)+1);
   for(const n of r.nodes||[]){if(counts.get(n.id)!==1)continue;try{terminalFrame(model,{routeId:r.id,nodeId:n.id});const i=candidates.length;candidates.push({routeId:r.id,nodeId:n.id});dest.append(option(String(i),(r.spec?.pipelineRef||r.id)+' · '+n.id+' · '+pt(n)));}catch{}}
  }
  for(const c of model.components||[]){if(c.type!=='NOZZLE'||![c.id,c.label,c.attributes?.['EQUIPMENT-ID'],c.attributes?.['NOZZLE-TAG']].some(v=>String(v||'').toLowerCase()===q))continue;try{const frame=authoredNozzleFrame(c);const i=candidates.length;candidates.push({nozzleId:c.id});dest.append(option(String(i),(c.label||c.id)+' · Fixed nozzle · '+pt(frame.p)));}catch{}}
  status.textContent=candidates.length?candidates.length+' explicit free terminals; select one':'No eligible authored terminal found. Manual drafting remains available.';
 }
 detail.append(button('Find target terminals',find));
 appendNozzleAuthoring(detail,engine,{isCurrent,onCreated:c=>{search.value=c.id;find();dest.value=String(candidates.findIndex(x=>x.nozzleId===c.id));status.textContent='Fixed nozzle authored; preview its connection';},onError:message=>{status.textContent=message;}});
 appendEquipmentShellAuthoring(detail,engine,{isCurrent,onCreated:c=>{status.textContent='Open shell '+c.label+' authored; nozzle location remains explicit';onChange();},onError:message=>{status.textContent=message;}});
 const angle=field(detail,'Parallel offset angle',el('select'));angle.append(option('','Choose angle'),option('45','45°'),option('90','90°'));
 const lead=field(detail,'Inlet lead (mm; blank = no lead)',el('input'));lead.type='number';lead.min='0';lead.step='any';
 const defaults=engine.getProjectDefaults?.()||{},subtype=field(detail,'Elbow subtype',el('input')),endType=field(detail,'Elbow end type',el('input'));const classRules=t.route.specBase?.catalogueRules??t.route.spec?.catalogueRules??[];subtype.value=classRules.some(r=>r.component==='ELBOW')?'':defaults.elbowSubtype??'';endType.value=classRules.some(r=>r.component==='ELBOW')?'':defaults.elbowEndType??'';
 for(const c of [from,search,dest,angle,lead,subtype,endType])c.addEventListener('input',invalidate);
 const describe=()=>{const b=dest.value===''?null:candidates[Number(dest.value)];if(!b)throw Error('Select an explicit destination terminal');return {type:'routeToPort',routeId:t.routeId,a:ref(),...(b.nozzleId?{nozzleId:b.nozzleId}:{b}),offsetAngle:angle.value,leadMm:lead.value};};
 async function preview(){
  const ticket=++generation,model=currentModel();prepared=null;previewBox.replaceChildren();
  try{const command=describe(),plan=planTerminalRoute(model,command),classPlan=await resolveTerminalCatalogueBends(plan,{subtype:subtype.value,endType:endType.value},{prepare:c=>prepareCatalogue?.(c),resolveComponent:q=>resolveComponent?.(q)}),{queries,bends}=classPlan;
   if(ticket!==generation||!isCurrent()||currentModel()!==model)return;
   const missing=queries.filter(q=>!bends[q.angle]?.source),takeouts=queries.map(q=>bends[q.angle]?.source?.centerToEnd).filter(Number.isFinite);
   status.textContent=describeTerminalPlan(plan)+(takeouts.length?' · source takeout(s) '+takeouts.join(', ')+' mm':'')+(missing.length?' · Exact elbow unresolved; revise catalogue selection':'')+([...plan.warnings,...classPlan.warnings].length?' · '+[...plan.warnings,...classPlan.warnings].join('; '):'');
   const cmd={...command,bends};previews.submit(()=>engine.previewNetwork(cmd),physical=>{if(ticket!==generation||!isCurrent()||currentModel()!==model)return;
   const applied=(physical.connections?.length??0)>(model.connections?.length??0)||physical.components?.some(c=>c.id===cmd.nozzleId&&c.metadata?.portRefs?.EP2);
   renderTerminalPreview(previewBox,physicalTerminalPreview(model,physical,t.routeId));
   status.textContent+=' · '+(applied?'Physical preparation reached destination':'No physical connection prepared')+(physical.warnings?.length?' · '+physical.warnings.join('; '):'');
   if(applied)prepared={model,command:cmd};
   },error=>{if(ticket===generation&&isCurrent()&&currentModel()===model)status.textContent=error.message;});
  }catch(error){if(ticket===generation)status.textContent=error.message;}
 }
 detail.append(button('Preview terminal route',preview),button('Connect fixed destination',async()=>{
  if(!prepared||currentModel()!==prepared.model){status.textContent='Preview current terminal route before applying';return;}
  try{const model=prepared.model,cmd=prepared.command,result=await engine.executeNetwork(cmd,{isCurrent:()=>isCurrent()&&currentModel()===model});
   if(!result)return;const applied=(result.connections?.length??0)>(model.connections?.length??0)||Boolean(result.components?.some(c=>c.id===cmd.nozzleId&&c.metadata?.portRefs?.EP2))||Boolean(cmd.nozzleId&&currentModel().components?.some(c=>c.id===cmd.nozzleId&&c.metadata?.portRefs?.EP2)),message=[applied?'Physical route and explicit connection applied':'No automatic connection applied',...(result.warnings||[])].join('; ');status.textContent=message;onStatus?.(message);
   if(applied)onChange();
  }catch(error){status.textContent=error.message;}
 }));
 const cut=field(detail,'New straight pipe length (mm)',el('input'));cut.type='number';cut.step='any';cut.min='0';
 detail.append(button('Use current pipe length',()=>{try{cut.value=String(terminalFrame(currentModel(),ref(),{allowProvisional:true}).l);}catch(error){status.textContent=error.message;}}),button('Trim / extend free end',async()=>{
  try{const model=currentModel(),result=await engine.executeNetwork({type:'trimPipeEnd',...ref(),segmentId:t.segmentId,lengthMm:cut.value},{isCurrent:()=>isCurrent()&&currentModel()===model});if(!result)return;const message=result.warnings?.join('; ')||'Pipe length updated; opposite endpoint retained';status.textContent=message;onStatus?.(message);if(result.routes?.length)onChange();}catch(error){status.textContent=error.message;}
 }));
 detail.append(status,previewBox);root.append(detail);
 if(onViewPreset){const bar=el('div');bar.className='designer-view-shortcuts';bar.setAttribute('aria-label','Selected pipe workspace views');for(const [key,label] of [['plan','Plan'],['front','Front elevation'],['right','Right elevation'],['iso-ne','ISO']])bar.append(button(label,()=>onViewPreset(key)));root.append(bar);}
}
