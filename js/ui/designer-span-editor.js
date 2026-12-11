import {networkPreviewRows,renderTerminalPreview} from './designer-terminal-preview.js';
import {routeNode} from '../../core/engineering/route-dependencies.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
const el=(t,s)=>{const n=document.createElement(t);if(s!==undefined)n.textContent=s;return n;};
const NS='http://www.w3.org/2000/svg';
const xyz=['x','y','z'];
const iso=Math.SQRT1_2;
export function spanViewPoint(p,view){if(view==='iso')return [(p.x-p.y)*iso,p.z+(p.x+p.y)*.5];return [p[view[0]],p[view[1]]];}
export function spanViewDisplacement(dx,dy,view,isoPlane='xy'){if(view==='iso'){if(isoPlane==='xz'){const x=dx/iso;return {x,y:0,z:dy-x*.5};}if(isoPlane==='yz'){const y=-dx/iso;return {x:0,y,z:dy-y*.5};}return {x:dx*iso+dy,y:-dx*iso+dy,z:0};}return {...{x:0,y:0,z:0},[view[0]]:dx,[view[1]]:dy};}
export function appendSpanDesigner(root,target,engine,{isCurrent,onChange,onStatus,onViewPreset}){
 const route=target.route,s=target.record,a=routeNode(route,s.from),b=routeNode(route,s.to);if(!a||!b)return;
 const model=engine.getState().model,detail=el('details');detail.append(el('summary','Graphical pipe modification'));
 const status=el('p');status.setAttribute('aria-live','polite');const views=el('div'),controls=el('div');views.style.display='grid';views.style.gridTemplateColumns='repeat(2,minmax(0,1fr))';views.style.gap='4px';
 const sceneViews=[['xy','Plan','plan'],['xz','Front','front'],['yz','Right','right'],['iso','ISO (drag in XY)','iso-ne']];
 const handles=[];let proposed=[a,b],active=false,pending=null;const isoPlane=el('select');isoPlane.setAttribute('aria-label','Isometric drag plane');for(const k of ['xy','xz','yz']){const o=el('option',k.toUpperCase());o.value=k;isoPlane.append(o);}const planeLabel=el('label','Isometric drag plane ');planeLabel.append(isoPlane);
 const preview=el('div'),previewOnly=el('input');previewOnly.type='checkbox';previewOnly.setAttribute('aria-label','Preview connected changes before applying');
 const previewLabel=el('label','Preview connected changes before applying ');previewLabel.append(previewOnly);const applyPreview=el('button','Apply previewed edit');applyPreview.type='button';applyPreview.disabled=true;
 const live=()=>isCurrent()&&engine.getState().model===model;
 function paint(){for(const v of handles){const p=proposed.map(q=>spanViewPoint(q,v.view)),pos=p.map(([x,y])=>[80+(x-v.cx)*v.scale,54-(y-v.cy)*v.scale]);v.line.setAttribute('x1',pos[0][0]);v.line.setAttribute('y1',pos[0][1]);v.line.setAttribute('x2',pos[1][0]);v.line.setAttribute('y2',pos[1][1]);v.circles.forEach((c,i)=>{c.setAttribute('cx',pos[i][0]);c.setAttribute('cy',pos[i][1]);});}}
 async function edit(values,apply=false){
  if(!live()||active)return;active=true;
  try{const command={type:'fitSpan',routeId:route.id,segmentId:s.id,...values};
   if(previewOnly.checked&&!apply){pending=null;applyPreview.disabled=true;const result=await engine.previewNetwork(command);if(!live())return;renderTerminalPreview(preview,networkPreviewRows(model,result,route.id),{includeIso:true});status.textContent=(result.warnings||[]).join('; ')||((result.routes||[]).length+' route(s) affected'+(result.placement?' · '+result.placement.mode+' · '+result.placement.totalDisplacement.toFixed(3)+' mm summed node movement':''));if(result.routes?.length){pending=values;applyPreview.disabled=false;}else{proposed=[a,b];paint();}return;}
   pending=null;applyPreview.disabled=true;const result=await engine.executeNetwork(command,{isCurrent:live});if(!result)return;
   const message=result.warnings?.join('; ')||'Connected pipe geometry updated';status.textContent=message;onStatus?.(message);
   if(result.routes?.length)onChange();else{proposed=[a,b];paint();}
  }catch(e){status.textContent=e.message;proposed=[a,b];paint();}finally{active=false;}
 }
 for(const [view,label,preset] of sceneViews){
  const card=el('div'),caption=el('button',label);caption.type='button';caption.onclick=()=>onViewPreset?.(preset);card.append(caption);
  const svg=document.createElementNS(NS,'svg');svg.setAttribute('viewBox','0 0 160 108');svg.setAttribute('aria-label',label+' interactive pipe endpoints');svg.style.width='100%';svg.style.border='1px solid currentColor';svg.style.touchAction='none';card.append(svg);views.append(card);
  const p=[a,b].map(q=>spanViewPoint(q,view)),cx=(p[0][0]+p[1][0])/2,cy=(p[0][1]+p[1][1])/2,length=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z),scale=Math.min(120/Math.max(Math.abs(p[1][0]-p[0][0]),length*.1,1),76/Math.max(Math.abs(p[1][1]-p[0][1]),length*.1,1));
  const line=document.createElementNS(NS,'line');line.setAttribute('stroke','currentColor');line.setAttribute('stroke-width','2');svg.append(line);
  const circles=[0,1].map(i=>{const c=document.createElementNS(NS,'circle');c.setAttribute('r','5');c.setAttribute('fill',i?'#d97706':'#0d9488');c.setAttribute('stroke','currentColor');c.style.cursor='move';svg.append(c);
   let drag=null;const pointer=e=>{const r=svg.getBoundingClientRect();return {x:(e.clientX-r.left)*160/r.width,y:(e.clientY-r.top)*108/r.height};};
   c.addEventListener('pointerdown',e=>{if(!live()||active)return;e.preventDefault();e.stopPropagation();drag={p:pointer(e),id:e.pointerId};c.setPointerCapture(e.pointerId);});
   c.addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId)return;const q=pointer(e),d=spanViewDisplacement((q.x-drag.p.x)/scale,-(q.y-drag.p.y)/scale,view,isoPlane.value),old=i?b:a;proposed=[a,b];proposed[i]={...old,x:old.x+d.x,y:old.y+d.y,z:old.z+d.z};paint();});
   c.addEventListener('pointercancel',()=>{drag=null;proposed=[a,b];paint();});
   c.addEventListener('pointerup',e=>{if(!drag||drag.id!==e.pointerId)return;drag=null;const point=proposed[i];if(Math.hypot(point.x-(i?b:a).x,point.y-(i?b:a).y,point.z-(i?b:a).z)>1e-7)edit({operation:'endpoint',nodeId:(i?b:a).id,point});});
   return c;});handles.push({view,line,circles,cx,cy,scale});
 }
 paint();detail.append(el('p','Drag either endpoint in any view. The connected solver preserves authored pipe axes, rigid fittings and protected terminals; incompatible edits retain original geometry.'),planeLabel,views);
 isoPlane.onchange=()=>{proposed=[a,b];pending=null;applyPreview.disabled=true;preview.replaceChildren();paint();};
 function number(label,value){const w=el('label',label+' '),input=el('input');input.type='number';input.step='any';input.setAttribute('aria-label',label);input.value=value==null?'':String(value);w.append(input);controls.append(w);return input;}
 const read=v=>v.value.trim()===''?NaN:Number(v.value),length=number('New pipe length (mm)',Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)),delta=Object.fromEntries(xyz.map(k=>[k,number('Span displacement '+k.toUpperCase()+' (mm)')]));
 function button(label,action){const b=el('button',label);b.type='button';b.onclick=action;controls.append(b);}
 button('Set length — fixed start',()=>edit({operation:'length',fixedEnd:'start',lengthMm:read(length)}));button('Set length — fixed end',()=>edit({operation:'length',fixedEnd:'end',lengthMm:read(length)}));
 button('Set length — fixed centre',()=>edit({operation:'length',fixedEnd:'centre',lengthMm:read(length)}));
 button('Set length — auto least movement',()=>edit({operation:'length',fixedEnd:'auto',lengthMm:read(length)}));
 button('Translate pipe span',()=>edit({operation:'translate',delta:Object.fromEntries(xyz.map(k=>[k,read(delta[k])]))}));
 const fraction=number('Split at fraction (0–1)');button('Split selected span',async()=>{if(!live()||active)return;const f=read(fraction);if(!(f>0&&f<1)){status.textContent='Enter an interior split fraction';return;}active=true;
  try{const point=Object.fromEntries(xyz.map(k=>[k,a[k]+(b[k]-a[k])*f])),result=await engine.executePrepared([createCommand(CommandTypes.ROUTE_SPLIT_SEGMENT,{routeId:route.id,segmentId:s.id,point},{source:'designer-graphical-split'})],{isCurrent:live});if(result)onChange();}catch(e){status.textContent=e.message;}finally{active=false;}
 });
 applyPreview.onclick=()=>{if(pending)edit(pending,true);};previewOnly.onchange=()=>{pending=null;applyPreview.disabled=true;preview.replaceChildren();};
 detail.append(previewLabel,controls,applyPreview,status,preview);root.append(detail);
}
