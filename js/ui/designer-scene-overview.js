import {routeNode,routeDependencies} from '../../core/engineering/route-dependencies.js';
import {spanViewPoint} from './designer-span-editor.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const el=(t,s)=>{const n=document.createElement(t);if(s!==undefined)n.textContent=s;return n;};
export function sceneCentrelineRows(model){
 const rows=[];
 for(const r of model.routes||[]){const d=routeDependencies(r),add=(id,kind,a,b)=>{if(finite(a)&&finite(b))rows.push({routeId:r.id,componentId:id,kind,points:[a,b]});};
  for(const s of r.segments||[])add(s.id,'pipe',routeNode(r,s.from,d),routeNode(r,s.to,d));
  for(const f of r.engineering||[]){const a=routeNode(r,f.ports?.runIn,d),b=routeNode(r,f.ports?.runOut,d);if(!finite(a)||!finite(b))continue;add(f.id,'fitting',a,b);if(f.ports?.branch)add(f.id,'fitting',{x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2},routeNode(r,f.ports.branch,d));}
 }
 for(const c of model.components||[]){const a=c.geometry?.ep1,b=c.geometry?.ep2;if(finite(a)&&finite(b))rows.push({componentId:c.id,kind:'inline',points:[a,b]});}
 return rows;
}
export function sceneProjection(rows,view,width,height,pad=10){
 const data=rows.map(r=>({row:r,points:r.points.map(p=>spanViewPoint(p,view))}));if(!data.length)return [];
 let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;for(const r of data)for(const [x,y] of r.points){xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);}
 const scale=Math.min((width-2*pad)/Math.max(xmax-xmin,1),(height-2*pad)/Math.max(ymax-ymin,1)),cx=(xmax+xmin)/2,cy=(ymax+ymin)/2;
 return data.map(r=>({row:r.row,points:r.points.map(([x,y])=>[width/2+(x-cx)*scale,height/2-(y-cy)*scale])}));
}
export function scenePickCandidates(rows,x,y,radius){
 const hits=new Map();for(const r of rows){const [[a,b],[c,d]]=r.points,dx=c-a,dy=d-b,l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/l)):0,dist=(x-a-t*dx)**2+(y-b-t*dy)**2,key=JSON.stringify([r.row.routeId??null,r.row.componentId]);if(dist<=radius*radius&&(!hits.has(key)||dist<hits.get(key).dist))hits.set(key,{row:r.row,dist});}return [...hits.values()].sort((a,b)=>a.dist-b.dist).map(h=>h.row);
}
export function scenePick(rows,x,y,radius){return scenePickCandidates(rows,x,y,radius)[0]??null;}
export function appendSceneOverview(root,component,engine,{onSelectScene,onViewPreset,isCurrent}){
 if(!engine||!onSelectScene)return;
 const detail=el('details');detail.append(el('summary','Linked model views'));const grid=el('div'),status=el('p');grid.style.display='grid';grid.style.gridTemplateColumns='repeat(2,minmax(0,1fr))';grid.style.gap='4px';detail.append(el('p','Select an authored pipe, fitting or equipment centreline in any view to edit its real record. Main viewport selection follows.'),grid,status);
 let built=false;const choices=el('div');detail.append(choices);
 function draw(){if(built||!detail.open||!isCurrent())return;built=true;const rows=sceneCentrelineRows(engine.getState().model),a=component.attributes||{},selected=r=>r.routeId?r.routeId===a.ROUTE_ID&&r.componentId===(a.ENGINEERING_ATTACHMENT_ID||a.SEGMENT_ID):r.componentId===component.id;
  const style=getComputedStyle(root).color;
  for(const [view,label,preset] of [['xy','Plan XY','plan'],['xz','Front XZ','front'],['yz','Right YZ','right'],['iso','ISO','iso-ne']]){
   const wrap=el('div'),b=el('button',label),canvas=el('canvas');b.type='button';b.onclick=()=>onViewPreset?.(preset);canvas.width=320;canvas.height=220;canvas.style.width='100%';canvas.style.border='1px solid currentColor';canvas.setAttribute('aria-label',label+' selectable model centrelines');wrap.append(b,canvas);grid.append(wrap);
   const items=sceneProjection(rows,view,canvas.width,canvas.height),ctx=canvas.getContext('2d');if(!ctx)continue;
   for(const highlight of [false,true]){ctx.beginPath();ctx.strokeStyle=highlight?'#d97706':style;ctx.globalAlpha=highlight?1:.6;ctx.lineWidth=highlight?4:1.5;for(const r of items){if(selected(r.row)!==highlight)continue;ctx.moveTo(...r.points[0]);ctx.lineTo(...r.points[1]);}ctx.stroke();}
   canvas.onclick=ev=>{if(!isCurrent())return;const rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;const hits=scenePickCandidates(items,(ev.clientX-rect.left)*canvas.width/rect.width,(ev.clientY-rect.top)*canvas.height/rect.height,8*canvas.width/rect.width);choices.replaceChildren();if(hits.length===1){if(!onSelectScene(hits[0]))status.textContent='Model record not currently available';}else if(hits.length){status.textContent='Choose overlapping component';for(const r of hits){const choice=el('button',(r.routeId?r.routeId+' / ':'')+r.componentId);choice.type='button';choice.onclick=()=>{if(isCurrent())onSelectScene(r);};choices.append(choice);}}else status.textContent='No centreline at selection';};
  }
  status.textContent=rows.length+' authored centreline chords · select to edit';
 }
 detail.addEventListener('toggle',draw);root.append(detail);
}
