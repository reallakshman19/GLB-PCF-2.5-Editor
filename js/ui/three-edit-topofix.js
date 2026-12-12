import {inspectTopoFix} from '../../core/engineering/topofix-port-audit.js';
import {uid} from '../../editor/route-engine-utils.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function openTopoFix(host,engine,{isCurrent=()=>true,onChange=()=>{},onPreview=()=>{}}={}){
 const root=el('section'),limit=el('input'),status=el('p'),rows=el('div'),scan=el('button','Analyze physical connections'),applyAll=el('button','Autofix compatible joints'),cancel=el('button','Cancel'),label=el('label','Maximum closure (mm, 0–25) ');root.className='panel-section';root.append(el('h3','TopoFix — physical connections'));limit.type='number';limit.min='0';limit.max='25';limit.step='any';limit.value=String(Math.min(25,engine.getProjectDefaults?.().connectionToleranceMm??25));label.append(limit);status.setAttribute('aria-live','polite');for(const b of [scan,applyAll,cancel])b.type='button';root.append(label,scan,applyAll,cancel,status,rows);host.append(root);
 let stopped=false,generation=0,busy=false,prepared=null;
 const alive=()=>root.isConnected&&isCurrent(),valid=()=>alive()&&!stopped,read=()=>limit.value.trim()?limit.valueAsNumber:NaN,model=()=>engine.getState().model;
 function clear(){generation++;prepared=null;onPreview(model(),{routes:[],components:[]});}
 cancel.onclick=()=>{stopped=true;clear();status.textContent='Cancelled; applied changes retained in undo history';};limit.oninput=()=>{clear();rows.replaceChildren();};
 function report(m=model(),mm=read()){
  const result=inspectTopoFix(m,mm);rows.replaceChildren(el('p',result.ports+' physical ports · '+result.existing.length+' existing joints · '+result.eligible.length+' repair candidates · '+result.review.length+' review · '+result.unmatched.length+' exposed terminals'));
  for(const finding of result.findings){const row=el('div'),text=el('span',finding.aType+' '+finding.aSource+' → '+finding.bType+' '+finding.bSource+' · '+finding.gapMm.toFixed(3)+' mm · '+(finding.reason||finding.authority));row.append(text);if(finding.status==='CANDIDATE'){const b=el('button','Preview repair');b.type='button';b.onclick=()=>preview(finding,mm);row.append(b);}rows.append(row);}
  for(const f of result.unmatched)rows.append(el('p','Exposed '+f.sourceId+' · '+(f.declaredReference||'no declared target')));
  for(const f of result.unresolved)rows.append(el('p',f.reason+' · '+f.from+' → '+f.to));
  for(const f of result.existing.filter(f=>f.gapMm>1e-6))rows.append(el('p','Existing linked gap '+f.gapMm.toFixed(3)+' mm — review; no automatic overwrite'));
  return result;
 }
 const command=(f,mm)=>({type:'topoFixClose',findingId:f.id,limitMm:mm,connectionId:uid('topofix')});
 async function preview(f,mm){if(busy)return;stopped=false;clear();const m=model(),g=generation,c=command(f,mm);try{const result=await engine.previewNetwork(c);if(!valid()||g!==generation||model()!==m)return;status.textContent=result.warnings?.join('; ')||'Prepared '+result.routes.length+' changed routes; source faces retained';if(result.warnings?.length)return;prepared={m,c,g};onPreview(m,result,result.routes[0]?.id);const b=el('button','Apply prepared repair');b.type='button';b.onclick=async()=>{if(busy||!prepared||prepared.g!==generation||model()!==prepared.m||!valid())return;busy=true;try{const p=prepared,result=await engine.executeNetwork(p.c,{isCurrent:()=>valid()&&model()===p.m&&generation===p.g});clear();onChange();report();status.textContent=result?.warnings?.join('; ')||'Repair applied; current model reanalyzed';}catch(e){status.textContent=e.message;}finally{busy=false;}};rows.prepend(b);}catch(e){status.textContent=e.message;}}
 scan.onclick=()=>{if(busy)return;stopped=false;clear();try{report();status.textContent='Current model analyzed. Only unique compatible joints qualify for automatic repair.';}catch(e){status.textContent=e.message;}};
 applyAll.onclick=async()=>{if(busy)return;busy=true;stopped=false;clear();let applied=0;const attempted=new Set(),mm=read(),reasons=[];try{while(valid()){
   const m=model(),audit=inspectTopoFix(m,mm),f=audit.eligible.find(x=>!attempted.has(x.id));if(!f)break;attempted.add(f.id);
   const c=command(f,mm),preview=await engine.previewNetwork(c);if(!valid()||model()!==m)break;if(preview.warnings?.length){reasons.push(f.id+': '+preview.warnings.join('; '));continue;}
   const result=await engine.executeNetwork(c,{isCurrent:()=>valid()&&model()===m});if(!valid())break;
   if(result?.warnings?.length){reasons.push(f.id+': '+result.warnings.join('; '));continue;}if(model()===m)break;applied++;attempted.clear();status.textContent=applied+' repairs applied; rechecking current geometry';onChange();await new Promise(r=>setTimeout(r,0));
  }if(alive()){report();status.textContent=applied+' repairs applied. '+reasons.length+' repair attempts left for review. Each applied joint is undoable.';for(const reason of reasons)rows.append(el('p',reason));}}catch(e){status.textContent=e.message;}finally{busy=false;}};
 return ()=>{stopped=true;clear();root.remove();};
}
