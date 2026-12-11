const el=(t,s)=>{const n=document.createElement(t);if(s!==undefined)n.textContent=s;return n;};
export function openViewportEndpointEditor(container,component,engine,{isCurrent,onStatus,onChange}){
 const a=component?.attributes||{},model=engine.getState().model,route=model.routes.find(r=>r.id===a.ROUTE_ID),segment=route?.segments.find(s=>s.id===a.SEGMENT_ID);if(!segment)return ()=>{};
 const nodes=[segment.from,segment.to].map(id=>route.nodes.find(n=>n.id===id));if(nodes.some(n=>!n))return ()=>{};
 container.querySelector('.viewport-endpoint-editor')?.remove();
 const form=el('form');form.className='designer-context-menu viewport-endpoint-editor';form.setAttribute('aria-label','Viewport XYZ endpoint editor');form.style.cssText='left:12px;top:12px;min-width:230px;max-width:calc(100% - 24px);';const endpoint=el('select');endpoint.setAttribute('aria-label','Viewport pipe endpoint');for(const [i,n] of nodes.entries()){const o=el('option',i?'End':'Start');o.value=String(i);endpoint.append(o);}
 const title=el('strong','Edit selected pipe endpoint XYZ');form.append(title,endpoint);const inputs=Object.fromEntries(['x','y','z'].map(k=>{const w=el('label',k.toUpperCase()+' (mm) '),i=el('input');i.type='number';i.step='any';i.setAttribute('aria-label','Viewport endpoint '+k.toUpperCase()+' mm');w.append(i);form.append(w);return [k,i];}));
 const status=el('p'),apply=el('button','Apply endpoint'),preview=el('button','Preview endpoint'),close=el('button','Close');preview.type=close.type='button';form.append(preview,apply,close,status);
 let ticket=0,prepared=null;const live=()=>form.isConnected&&isCurrent()&&engine.getState().model===model;
 const reset=()=>{ticket++;prepared=null;for(const k of Object.keys(inputs))inputs[k].value=String(nodes[Number(endpoint.value)][k]);status.textContent='';};endpoint.onchange=reset;reset();
 for(const i of Object.values(inputs))i.oninput=()=>{ticket++;prepared=null;};
 const command=()=>{const point=Object.fromEntries(Object.entries(inputs).map(([k,i])=>[k,i.value.trim()?Number(i.value):NaN]));if(!Object.values(point).every(Number.isFinite))throw Error('Enter finite X, Y and Z');return {type:'fitSpan',routeId:route.id,segmentId:segment.id,operation:'endpoint',nodeId:nodes[Number(endpoint.value)].id,point};};
 preview.onclick=async()=>{const id=++ticket;try{const cmd=command(),r=await engine.previewNetwork(cmd);if(id!==ticket||!live())return;prepared=cmd;status.textContent=[r.routes.length+' changed route(s)',...(r.warnings||[])].join('; ');}catch(e){if(live())status.textContent=e.message;}};
 form.onsubmit=async ev=>{ev.preventDefault();if(!live()){status.textContent='Selection or model changed; reopen editor';return;}try{const r=await engine.executeNetwork(prepared??command(),{isCurrent:live});if(!r)return;const message=(r.warnings||[]).join('; ')||'Connected endpoint updated';onStatus?.(message);if(r.routes?.length){form.remove();onChange?.();}else status.textContent=message;}catch(e){status.textContent=e.message;}};
 close.onclick=()=>form.remove();form.addEventListener('keydown',ev=>{ev.stopPropagation();if(ev.key==='Escape')form.remove();});container.append(form);return ()=>{ticket++;form.remove();};
}
