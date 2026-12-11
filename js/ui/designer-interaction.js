// Shared pointer semantics for the live piping viewport; native CAD keeps its own tools.
export function installDesignerInteractions(container,{canPick,pick,select,showInspector,onCatalogue,onInsert,onDelete,onFit,getSelected,onEditEndpoint}){
 let right=null,menu=null;
 const close=()=>{menu?.remove();menu=null;};
 const blocked=ev=>Boolean(ev.target?.closest?.('.hud-overlay,.designer-context-menu,.cad-context-menu,.hifi-layer-panel,.cad-inline-text-prompt'));
 const click=ev=>{if(!canPick()||blocked(ev)||ev.button!==0)return;const hit=pick(ev);select(hit?.comp||null,hit?.mesh||null,'pick');};
 const double=ev=>{if(!canPick()||blocked(ev))return;const hit=pick(ev);if(hit?.comp){select(hit.comp,hit.mesh,'double-click-properties');showInspector();}};
 const down=ev=>{if(ev.button===2&&canPick()&&!blocked(ev))right={x:ev.clientX,y:ev.clientY,id:ev.pointerId};else{right=null;if(!blocked(ev))close();}};
 const up=ev=>{
  const start=right;right=null;if(!start||ev.button!==2||start.id!==ev.pointerId||!canPick()||blocked(ev)||Math.hypot(ev.clientX-start.x,ev.clientY-start.y)>4)return;
  close();const hit=pick(ev);if(hit?.comp)select(hit.comp,hit.mesh,'right-click-selection');else select(null,null,'right-click-empty');
  const comp=hit?.comp,items=comp?[['Properties',showInspector],['Find in catalogue',()=>onCatalogue(comp.type)],...(comp.attributes?.ENGINEERING_ATTACHMENT_ID&&['VALVE','FLANGE','TEE','REDUCER'].includes(comp.type)?[['Replace from catalogue',()=>onCatalogue(comp.type,'replace')]]:[]),...(comp.type==='PIPE'?[...(onEditEndpoint?[['Edit endpoint XYZ',()=>onEditEndpoint(comp)]]:[]),['Insert valve',()=>onInsert('VALVE')],['Insert flange',()=>onInsert('FLANGE')],['Insert tee',()=>onInsert('TEE')],['Insert reducer',()=>onInsert('REDUCER')],['Insert support',()=>onInsert('SUPPORT')]]:[]),['Fit model',onFit],['Delete selected',onDelete]]:[['Open catalogue',()=>onCatalogue()],['Fit model',onFit]];
  menu=document.createElement('div');menu.className='designer-context-menu';menu.setAttribute('role','menu');
  for(const [label,action] of items){const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitem');b.textContent=label;b.onclick=()=>{close();if(!comp||(canPick()&&getSelected?.()?.id===comp.id))action();};menu.append(b);}
  container.append(menu);const rect=container.getBoundingClientRect();menu.style.left=Math.max(0,Math.min(ev.clientX-rect.left,rect.width-menu.offsetWidth))+'px';menu.style.top=Math.max(0,Math.min(ev.clientY-rect.top,rect.height-menu.offsetHeight))+'px';
 };
 const context=ev=>{if(canPick()&&!blocked(ev))ev.preventDefault();};
 const key=ev=>{if(ev.key==='Escape')close();};
 const cancel=()=>{right=null;};
 const bindings=[['click',click],['dblclick',double],['pointerdown',down],['pointerup',up],['pointercancel',cancel],['contextmenu',context]];
 for(const [event,fn] of bindings)container.addEventListener(event,fn);
 document.addEventListener('keydown',key);
 return ()=>{close();for(const [event,fn] of bindings)container.removeEventListener(event,fn);document.removeEventListener('keydown',key);};
}
