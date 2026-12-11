import {resolvePipeAttachment,createAttachmentLookup} from '../../core/engineering/pipe-attachments.js';
import {appendSceneOverlapChoices} from './designer-scene-overlap.js';
import {SpatialIndex2D} from '../../core/spatial/spatial-index-2d.js';
import {routeNode,routeDependencies} from '../../core/engineering/route-dependencies.js';
import {spanViewPoint,spanViewDisplacement} from './designer-span-editor.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const el=(t,s)=>{const n=document.createElement(t);if(s!==undefined)n.textContent=s;return n;};
function routeRows(r){
 const rows=[];const d=routeDependencies(r),add=(id,kind,a,b,nodeIds)=>{if(finite(a)&&finite(b))rows.push({routeId:r.id,componentId:id,kind,points:[a,b],...(nodeIds?{nodeIds}:{})});};
  for(const s of r.segments||[])add(s.id,(!s.kind||s.kind==='PIPE')?'pipe':'fitting',routeNode(r,s.from,d),routeNode(r,s.to,d),(!s.kind||s.kind==='PIPE')?[s.from,s.to]:null);
  if(r.engineering?.length){const lookup=createAttachmentLookup(r);for(const f of r.engineering){if(!f.ports)continue;const g=resolvePipeAttachment(r,f,lookup),a=g.ep1,b=g.ep2;if(!finite(a)||!finite(b))continue;if(f.type==='ELBOW'&&finite(g.cp)){add(f.id,'fitting',a,g.cp);add(f.id,'fitting',g.cp,b);}else add(f.id,'fitting',a,b);if(finite(g.bp)&&finite(g.cp))add(f.id,'fitting',g.cp,g.bp);}}
 return rows;
}
function componentRows(c){const g=c.geometry||{},rows=[],add=(a,b)=>{if(finite(a)&&finite(b))rows.push({componentId:c.id,kind:'inline',points:[a,b]});};if(c.type==='ELBOW'&&finite(g.cp)){add(g.ep1,g.cp);add(g.cp,g.ep2);}else add(g.ep1,g.ep2);if(c.type==='TEE')add(g.cp,g.bp);return rows;}
export function createSceneOverviewCache(){
 let previousModel=null,previousRows=[],routes=new Map(),components=new Map(),projections=new Map(),viewLayers=new Map();
 function rows(model){
  if(previousModel===model)return previousRows;
  const next=[],nextRoutes=new Map(),nextComponents=new Map();
  for(const r of model.routes||[]){const prior=routes.get(r.id),entry=prior?.record===r?prior:{record:r,rows:routeRows(r)};nextRoutes.set(r.id,entry);for(const row of entry.rows)next.push(row);}
  for(const c of model.components||[]){const prior=components.get(c.id),entry=prior?.record===c?prior:{record:c,rows:componentRows(c)};nextComponents.set(c.id,entry);for(const row of entry.rows)next.push(row);}
  previousModel=model;previousRows=next;routes=nextRoutes;components=nextComponents;projections=new Map();viewLayers=new Map();return next;
 }
 function projection(model,view,width,height){const r=rows(model),key=JSON.stringify([view,width,height]);if(!projections.has(key))projections.set(key,sceneProjection(r,view,width,height));return projections.get(key);}
 return {rows,projection,layer(model,view,width,height,color){const items=projection(model,view,width,height),key=JSON.stringify([view,width,height,color]);if(!viewLayers.has(key)){const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');if(!ctx)return null;ctx.beginPath();ctx.strokeStyle=color;ctx.globalAlpha=.6;ctx.lineWidth=1.5;const byId=new Map();for(const item of items){ctx.moveTo(...item.points[0]);ctx.lineTo(...item.points[1]);const id=sceneRowKey(item.row);if(!byId.has(id))byId.set(id,[]);byId.get(id).push(item);}ctx.stroke();let picker=null;viewLayers.set(key,{canvas,items,byId,pick(x,y,radius){picker??=createScenePicker(items);return picker(x,y,radius);}});}return viewLayers.get(key);}};
}
export const sceneRowKey=r=>JSON.stringify([r.routeId??null,r.componentId]);
const engineCaches=new WeakMap(),overviewOpen=new WeakMap();
export function sceneCentrelineRows(model){return createSceneOverviewCache().rows(model);}
export function sceneProjection(rows,view,width,height,pad=10){
 const data=rows.map(r=>({row:r,points:r.points.map(p=>spanViewPoint(p,view))}));if(!data.length)return [];
 let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;for(const r of data)for(const [x,y] of r.points){xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);}
 const scale=Math.min((width-2*pad)/Math.max(xmax-xmin,1),(height-2*pad)/Math.max(ymax-ymin,1)),cx=(xmax+xmin)/2,cy=(ymax+ymin)/2;
 return data.map(r=>({row:r.row,points:r.points.map(([x,y])=>[width/2+(x-cx)*scale,height/2-(y-cy)*scale])}));
}
function refineSceneHits(entries,x,y,radius){
 const hits=new Map();for(const {item:r,order} of entries){const [[a,b],[c,d]]=r.points,dx=c-a,dy=d-b,l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/l)):0,dist=(x-a-t*dx)**2+(y-b-t*dy)**2;if(!(dist<=radius*radius))continue;const key=sceneRowKey(r.row),old=hits.get(key);if(!old)hits.set(key,{row:r.row,dist,first:order,best:order});else{old.first=Math.min(old.first,order);if(dist<old.dist||dist===old.dist&&order<old.best){old.row=r.row;old.dist=dist;old.best=order;}}}return [...hits.values()].sort((a,b)=>a.dist-b.dist||a.first-b.first).map(h=>h.row);
}
export function scenePickCandidates(rows,x,y,radius){
 const hits=new Map();for(const r of rows){const [[a,b],[c,d]]=r.points,dx=c-a,dy=d-b,l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/l)):0,dist=(x-a-t*dx)**2+(y-b-t*dy)**2,key=sceneRowKey(r.row);if(dist<=radius*radius&&(!hits.has(key)||dist<hits.get(key).dist))hits.set(key,{row:r.row,dist});}return [...hits.values()].sort((a,b)=>a.dist-b.dist).map(h=>h.row);
}
export function createScenePicker(items){
 const tree=new SpatialIndex2D();tree.load(items.map((item,order)=>{const [[a,b],[c,d]]=item.points;return {minX:Math.min(a,c),minY:Math.min(b,d),maxX:Math.max(a,c),maxY:Math.max(b,d),item,order};}));
 return (x,y,radius)=>{if(![x,y,radius].every(Number.isFinite)||radius<0)return [];const candidates=tree.search({minX:x-radius,minY:y-radius,maxX:x+radius,maxY:y+radius});return refineSceneHits(candidates,x,y,radius);};
}
export function scenePick(rows,x,y,radius){return scenePickCandidates(rows,x,y,radius)[0]??null;}
export function sceneDragPoint(item,endpoint,dx,dy,view,isoPlane='xy'){
 const [a,b]=item.row.points.map(p=>spanViewPoint(p,view)),[u,v]=item.points;
 const world=Math.hypot(b[0]-a[0],b[1]-a[1]),screen=Math.hypot(v[0]-u[0],v[1]-u[1]);
 if(!(world>1e-9&&screen>1e-9)||![dx,dy].every(Number.isFinite)||![0,1].includes(endpoint))return null;
 const d=spanViewDisplacement(dx*world/screen,-dy*world/screen,view,isoPlane),p=item.row.points[endpoint];
 return {x:p.x+d.x,y:p.y+d.y,z:p.z+d.z};
}
export function appendSceneOverview(root,component,engine,{onSelectScene,onViewPreset,isCurrent,onChange,onStatus}){
 if(!engine||!onSelectScene)return;
 let cache=engineCaches.get(engine);if(!cache){cache=createSceneOverviewCache();engineCaches.set(engine,cache);}
 const detail=el('details');detail.append(el('summary','Linked model views'));const grid=el('div'),status=el('p'),plane=el('select');plane.setAttribute('aria-label','Linked ISO drag plane');for(const key of ['xy','xz','yz']){const o=el('option',key.toUpperCase());o.value=key;plane.append(o);}const labelPlane=el('label','Linked ISO drag plane ');labelPlane.append(plane);grid.style.display='grid';grid.style.gridTemplateColumns='repeat(2,minmax(0,1fr))';grid.style.gap='4px';detail.append(el('p','Select an authored pipe, fitting or equipment centreline in any view to edit its real record. Main viewport selection follows. Drag a visible endpoint of the selected pipe to apply connected editing.'),labelPlane,grid,status);
 let built=false;const choices=el('div');detail.append(choices);
 function draw(){if(built||!detail.open||!isCurrent())return;built=true;const model=engine.getState().model,rows=cache.rows(model),a=component.attributes||{},selectedId=sceneRowKey(a.ROUTE_ID&&(a.ENGINEERING_ATTACHMENT_ID||a.SEGMENT_ID)?{routeId:a.ROUTE_ID,componentId:a.ENGINEERING_ATTACHMENT_ID||a.SEGMENT_ID}:{componentId:component.id});
  const style=getComputedStyle(root).color;
  for(const [view,label,preset] of [['xy','Plan XY','plan'],['xz','Front XZ','front'],['yz','Right YZ','right'],['iso','ISO','iso-ne']]){
   const wrap=el('div'),b=el('button',label),canvas=el('canvas');b.type='button';b.onclick=()=>onViewPreset?.(preset);canvas.width=320;canvas.height=220;canvas.style.width='100%';canvas.style.border='1px solid currentColor';canvas.setAttribute('aria-label',label+' selectable model centrelines');wrap.append(b,canvas);grid.append(wrap);
   const layer=cache.layer(model,view,canvas.width,canvas.height,style),ctx=canvas.getContext('2d');if(!ctx||!layer)continue;
   const {items}=layer,selectedItems=layer.byId.get(selectedId)||[];ctx.drawImage(layer.canvas,0,0);ctx.beginPath();ctx.strokeStyle='#d97706';ctx.globalAlpha=1;ctx.lineWidth=4;for(const r of selectedItems){ctx.moveTo(...r.points[0]);ctx.lineTo(...r.points[1]);}ctx.stroke();
   let drag=null,suppressClick=false;
   const editable=selectedItems.find(r=>r.row.kind==='pipe'&&r.row.nodeIds);
   const live=()=>isCurrent()&&engine.getState().model===model;
   const pos=ev=>{const rect=canvas.getBoundingClientRect();return [(ev.clientX-rect.left)*canvas.width/rect.width,(ev.clientY-rect.top)*canvas.height/rect.height];};
   if(editable&&engine.executeNetwork&&Math.hypot(editable.points[1][0]-editable.points[0][0],editable.points[1][1]-editable.points[0][1])>16){
    canvas.style.touchAction='none';canvas.setAttribute('aria-label',label+' selectable model centrelines and draggable selected pipe endpoints');
    function preview(delta=null){ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(layer.canvas,0,0);ctx.globalAlpha=1;ctx.strokeStyle='#d97706';ctx.lineWidth=4;ctx.beginPath();for(const r of selectedItems){ctx.moveTo(...r.points[0]);ctx.lineTo(...r.points[1]);}ctx.stroke();for(const [x,y] of editable.points){ctx.beginPath();ctx.fillStyle='#d97706';ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();}if(delta&&drag){const [x,y]=editable.points[drag.i];ctx.beginPath();ctx.setLineDash([4,3]);ctx.lineWidth=2;ctx.moveTo(...editable.points[1-drag.i]);ctx.lineTo(x+delta[0],y+delta[1]);ctx.stroke();ctx.setLineDash([]);}}
    preview();
    canvas.addEventListener('pointerdown',ev=>{if(ev.button!==0||!live()||drag)return;suppressClick=false;const q=pos(ev),distance=editable.points.map(p=>Math.hypot(q[0]-p[0],q[1]-p[1])),i=distance[0]<distance[1]?0:1;if(distance[i]>8)return;drag={id:ev.pointerId,start:q,i};canvas.setPointerCapture(ev.pointerId);ev.preventDefault();});
    canvas.addEventListener('pointermove',ev=>{if(!drag||drag.id!==ev.pointerId||!live())return;const q=pos(ev);preview([q[0]-drag.start[0],q[1]-drag.start[1]]);});
    canvas.addEventListener('pointercancel',()=>{drag=null;preview();});
    canvas.addEventListener('lostpointercapture',()=>{if(drag){drag=null;preview();}});
    canvas.addEventListener('pointerup',async ev=>{if(!drag||drag.id!==ev.pointerId)return;const {start,i}=drag;drag=null;preview();const q=pos(ev),dx=q[0]-start[0],dy=q[1]-start[1];if(!live()||Math.hypot(dx,dy)<2)return;suppressClick=true;const point=sceneDragPoint(editable,i,dx,dy,view,plane.value);if(!point)return;try{const result=await engine.executeNetwork({type:'fitSpan',routeId:editable.row.routeId,segmentId:editable.row.componentId,operation:'endpoint',nodeId:editable.row.nodeIds[i],point},{isCurrent:live});if(!result)return;const message=result.warnings?.join('; ')||'Connected pipe geometry updated';status.textContent=message;onStatus?.(message);if(result.routes?.length)onChange?.();}catch(error){status.textContent=error.message;}});
   }
   canvas.onclick=ev=>{if(suppressClick){suppressClick=false;return;}if(!live())return;const rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;const hits=layer.pick((ev.clientX-rect.left)*canvas.width/rect.width,(ev.clientY-rect.top)*canvas.height/rect.height,8*canvas.width/rect.width);choices.replaceChildren();if(hits.length===1){if(!onSelectScene(hits[0]))status.textContent='Model record not currently available';}else if(hits.length){status.textContent=hits.length+' overlapping components; choose an exact record';appendSceneOverlapChoices(choices,hits,{isCurrent:live,onSelect:onSelectScene,preferenceOwner:engine});}else status.textContent='No centreline at selection';};
  }
  status.textContent=rows.length+' authored centreline chords · select to edit';
 }
 detail.addEventListener('toggle',()=>{if(!detail.isConnected||!isCurrent())return;overviewOpen.set(engine,detail.open);draw();});root.append(detail);if(overviewOpen.get(engine)){detail.open=true;draw();}
}
