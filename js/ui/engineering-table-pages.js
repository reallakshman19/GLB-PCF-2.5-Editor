// Bounded DOM publication. The underlying authored records are independent
// of the mounted page, so navigation never discards edits or export rows.
export function engineeringTablePages({table,count,pageSize,renderRow,label='Rows'}){
 const body=document.createElement('tbody'),nav=document.createElement('div'),previous=document.createElement('button'),next=document.createElement('button'),jump=document.createElement('input'),summary=document.createElement('span');
 table.append(body);previous.type=next.type='button';previous.textContent='Previous';next.textContent='Next';
 jump.type='number';jump.min='1';jump.step='1';jump.setAttribute('aria-label',label+' page');jump.style.width='5em';
 summary.setAttribute('aria-live','polite');nav.style.display='flex';nav.style.alignItems='center';nav.style.gap='8px';nav.style.flexWrap='wrap';nav.append(previous,jump,next,summary);
 let page=0;
 function refresh(target=page){
  const size=pageSize(),total=count(),pages=Math.max(1,Math.ceil(total/size));
  page=Math.min(pages-1,Math.max(0,Number.isFinite(target)?Math.trunc(target):page));
  const start=page*size,end=Math.min(total,start+size),fragment=document.createDocumentFragment();
  for(let index=start;index<end;index++)fragment.append(renderRow(index));
  body.replaceChildren(fragment);previous.disabled=page===0;next.disabled=page===pages-1;jump.max=String(pages);jump.value=String(page+1);
  summary.textContent=label+': '+(total?start+1:0)+'–'+end+' of '+total;
 }
 previous.onclick=()=>refresh(page-1);next.onclick=()=>refresh(page+1);jump.onchange=()=>refresh(jump.valueAsNumber-1);refresh();
 return {nav,body,refresh,last:()=>refresh(Math.ceil(count()/pageSize())-1)};
}
