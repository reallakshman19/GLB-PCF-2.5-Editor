export function attachThreeEditPanelResize(layout,side,panel,onResize){
 const bar=document.createElement('div');bar.className='three-edit-divider '+side;bar.tabIndex=0;bar.setAttribute('role','separator');bar.setAttribute('aria-label','Resize '+side+' panel');bar.setAttribute('aria-orientation','vertical');panel.append(bar);
 const variable='--three-'+(side==='left'?'tree':'inspector')+'-width';
 function set(n){const w=Math.round(Math.max(100,Math.min(layout.clientWidth*.45,n)));layout.style.setProperty(variable,w+'px');bar.setAttribute('aria-valuenow',String(w));onResize();}
 bar.onpointerdown=e=>{bar.setPointerCapture(e.pointerId);e.preventDefault();};
 bar.onpointermove=e=>{if(!bar.hasPointerCapture(e.pointerId))return;const r=layout.getBoundingClientRect();set(side==='left'?e.clientX-r.left:r.right-e.clientX);};
 bar.onkeydown=e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();set(panel.clientWidth+(e.key==='ArrowRight'?1:-1)*(side==='left'?1:-1)*16);};
 return ()=>bar.remove();
}
