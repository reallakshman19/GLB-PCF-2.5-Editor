// Presentation-only command index. Execute existing command handlers, never
// maintain duplicate editing state or a second model.
export function attachThreeEditCommandPalette(toolbar,controls){
 const dialog=document.createElement('dialog');dialog.className='three-edit-command-palette';dialog.setAttribute('aria-label','3D Edit commands');
 const search=document.createElement('input');search.type='search';search.placeholder='Find a command';search.setAttribute('aria-label','Find 3D command');const results=document.createElement('div'),close=document.createElement('button');close.type='button';close.textContent='Close commands';close.onclick=()=>dialog.close();dialog.append(search,results,close);toolbar.parentNode.append(dialog);
 const trigger=document.createElement('button');trigger.className='hifi-btn three-edit-command-trigger';trigger.type='button';trigger.textContent='Commands';trigger.setAttribute('aria-haspopup','dialog');toolbar.prepend(trigger);
 const refresh=()=>{const q=search.value.trim().toLowerCase();results.replaceChildren();for(const [label,source] of controls){if(!label.toLowerCase().includes(q))continue;const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=source.disabled;b.onclick=()=>{dialog.close();source.click();};results.append(b);}};
 const open=()=>{search.value='';refresh();dialog.showModal();search.focus();};trigger.onclick=open;search.oninput=refresh;search.onkeydown=e=>{if(e.key==='ArrowDown'){e.preventDefault();results.querySelector('button:not(:disabled)')?.focus();}if(e.key==='Enter'){e.preventDefault();results.querySelector('button:not(:disabled)')?.click();}};
 const key=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&toolbar.getClientRects().length){e.preventDefault();if(dialog.open)dialog.close();else open();}};document.addEventListener('keydown',key);
 return {close:()=>{if(dialog.open)dialog.close();},destroy(){document.removeEventListener('keydown',key);dialog.remove();trigger.remove();}};
}
