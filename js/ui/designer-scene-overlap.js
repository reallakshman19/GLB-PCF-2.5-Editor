import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
const el=(t,s)=>{const n=document.createElement(t);if(s!==undefined)n.textContent=s;return n;};
const limit=RUNTIME_SETTINGS.propertyEditorPageSize,preferences=new WeakMap();
export function sceneOverlapPage(hits,query,page,pageSize){
 const q=String(query).trim().toLowerCase(),rows=q?hits.filter(r=>((r.routeId||'')+' '+r.componentId).toLowerCase().includes(q)):hits;
 const pages=Math.max(1,Math.ceil(rows.length/pageSize)),current=Math.min(pages,Math.max(1,page));
 return {rows:rows.slice((current-1)*pageSize,current*pageSize),count:rows.length,page:current,pages};
}
export function appendSceneOverlapChoices(host,hits,{isCurrent,onSelect,preferenceOwner}){
 const search=el('input'),size=el('input'),prev=el('button','Previous'),next=el('button','Next'),jump=el('input'),info=el('p'),list=el('div'),dismiss=el('button','Close overlap choices');
 search.type='search';search.placeholder='Filter route or component ID';search.setAttribute('aria-label','Filter overlapping components');
 size.type='number';size.min=String(limit.min);size.max=String(limit.max);size.value=String(preferenceOwner&&preferences.get(preferenceOwner)||limit.initial);size.setAttribute('aria-label','Overlap records per page');
 jump.type='number';jump.min='1';jump.value='1';jump.setAttribute('aria-label','Overlap page');prev.type=next.type=dismiss.type='button';dismiss.onclick=()=>host.replaceChildren();info.setAttribute('aria-live','polite');
 const label=(text,input)=>{const n=el('label',text+' ');n.append(input);return n;};let page=1;
 function paint(){if(!isCurrent())return;const n=Number(size.value),pageSize=Number.isInteger(n)&&n>=limit.min&&n<=limit.max?n:limit.initial,r=sceneOverlapPage(hits,search.value,page,pageSize);page=r.page;jump.value=String(page);jump.max=String(r.pages);prev.disabled=page<=1;next.disabled=page>=r.pages;info.textContent=r.count+' matches · page '+page+' of '+r.pages;list.replaceChildren();for(const row of r.rows){const choice=el('button',(row.routeId?row.routeId+' / ':'')+row.componentId);choice.type='button';choice.dataset.overlapRecord='true';choice.onclick=()=>{if(isCurrent())onSelect(row);};list.append(choice);}}
 search.oninput=()=>{page=1;paint();};size.onchange=()=>{const n=Number(size.value);if(preferenceOwner&&Number.isInteger(n)&&n>=limit.min&&n<=limit.max)preferences.set(preferenceOwner,n);page=1;paint();};jump.onchange=()=>{page=Number.isFinite(Number(jump.value))?Math.trunc(Number(jump.value)):1;paint();};prev.onclick=()=>{page--;paint();};next.onclick=()=>{page++;paint();};
 host.append(search,label('Rows',size),prev,label('Page',jump),next,dismiss,info,list);host.onkeydown=ev=>{if(ev.key==='Escape'&&host.contains(ev.target)){ev.stopPropagation();host.replaceChildren();}};paint();
}
