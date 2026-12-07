import {solidSnapshotTransfers} from '../renderer/engineering-solid-snapshot.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function attachSolidContactAction(container,{getSnapshot,scheduler,isCurrent}){
 if(!getSnapshot)return ()=>{};
 const button=el('button','Detailed fitting / equipment contacts'),summary=el('p',''),body=el('div');
 container.append(button,summary,body);let worker=null,cancel=null,release=null,closed=false,epoch=0;
 const dispose=()=>{closed=true;epoch++;worker?.terminate();worker=null;cancel?.();release?.();};
 button.onclick=async()=>{
  if(worker||closed)return;
  const id=++epoch,current=()=>!closed&&id===epoch&&isCurrent();
  button.disabled=true;summary.textContent='Preparing solid geometry snapshot…';body.replaceChildren();
  try{
   const snapshot=await getSnapshot(current);if(!current())return;
   summary.textContent='Analyzing actual tessellated solid surfaces…';
   const dispatch=done=>{
    release=done;
    try{
     worker=new Worker(new URL('../../runtime/engineering/solid-contact-worker.js',import.meta.url),{type:'module'});
     worker.onmessage=({data:m})=>{if(!current()||m.id!==id)return;finish();if(m.error){summary.textContent=m.error;return;}render(m.result);};
     worker.onerror=e=>{finish();if(current())summary.textContent=e.message||'Solid analysis worker unavailable';};
     worker.postMessage({id,snapshot},solidSnapshotTransfers(snapshot));
    }catch(e){finish();if(current())summary.textContent=e.message;}
   };
   if(scheduler)cancel=scheduler.acquire({priority:6,background:true,service:'solid-contact'},dispatch);else dispatch(()=>{});
  }catch(e){if(current()){summary.textContent=e.message;button.disabled=false;}}
 };
 function finish(){worker?.terminate();worker=null;release?.();release=null;cancel=null;button.disabled=false;}
 function render(result){
  summary.textContent=result.objects+' solids · '+result.pairs+' candidate pairs · '+result.triangleTests+' triangle tests'+(result.partial?' · Partial scan: analysis budget reached':'')+' · '+result.excluded.length+' excluded entries';
  body.append(el('p','Surface-contact screening of actual rendered tessellation. Connected contacts may be intentional. Does not certify clearance, penetration volume, enclosed containment, or physical accuracy of simplified fitting models.'));
  body.append(el('p',Object.entries(result.counts).map(([k,v])=>k+': '+v).join(' · ')||'No surface contacts found in checked pairs'));
  const table=el('table'),header=el('tr');for(const h of ['Finding','Component','Other component'])header.append(el('th',h));table.append(header);body.append(table);
  let offset=0;const more=el('button','Show next 100');const add=()=>{for(const row of result.rows.slice(offset,offset+100)){const tr=el('tr');for(const k of ['code','entityId','otherId'])tr.append(el('td',String(row[k])));table.append(tr);}offset+=100;more.hidden=offset>=result.rows.length;};more.onclick=add;add();body.append(more);
  if(result.omittedRows)body.append(el('p',result.omittedRows+' additional contact pairs not listed'));
 }
 return dispose;
}
