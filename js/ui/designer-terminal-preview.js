// Draw two orthographic views from actual prepared physical port records.
import {routeNode} from '../../core/engineering/route-dependencies.js';
export function physicalTerminalPreview(before,result,routeId){
 const route=result.routes?.find(r=>r.id===routeId);if(!route)return [];
 const original=before.routes.find(r=>r.id===routeId),known=new Map(original.segments.map(s=>[s.id,s])),rows=[];
 for(const s of route.segments){const old=known.get(s.id),a=routeNode(route,s.from),b=routeNode(route,s.to);if(!a||!b)continue;
  if(old){const x=routeNode(original,old.from),y=routeNode(original,old.to);if(x===a&&y===b||x&&y&&['x','y','z'].every(k=>x[k]===a[k]&&y[k]===b[k]))continue;}
  rows.push({kind:'pipe',points:[a,b]});
 }
 const ids=new Set((original.engineering||[]).map(e=>e.id));
 for(const e of route.engineering||[]){if(ids.has(e.id)||!e.ports)continue;const a=routeNode(route,e.ports.runIn),b=routeNode(route,e.ports.runOut);if(a&&b)rows.push({kind:'fitting',points:[a,b]});}
 return rows;
}
export function renderTerminalPreview(container,rows){
 container.replaceChildren();if(!rows.length)return;
 const ns='http://www.w3.org/2000/svg';
 for(const [label,axis] of [['Plan XY','y'],['Elevation XZ','z']]){
  const caption=document.createElement('p');caption.textContent=label+' — prepared pipe spans and fitting port chords';container.append(caption);
  const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 320 140');svg.setAttribute('role','img');svg.setAttribute('aria-label',label+' physical routing preview');svg.style.width='100%';
  const pts=rows.flatMap(r=>r.points);let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for(const p of pts){x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);y0=Math.min(y0,p[axis]);y1=Math.max(y1,p[axis]);}
  const scale=Math.min(300/Math.max(x1-x0,1),120/Math.max(y1-y0,1)),xy=p=>[10+(p.x-x0)*scale,130-(p[axis]-y0)*scale];
  for(const row of rows){const l=document.createElementNS(ns,'polyline');l.setAttribute('points',row.points.map(p=>xy(p).join(',')).join(' '));l.setAttribute('fill','none');l.setAttribute('stroke','currentColor');l.setAttribute('stroke-width',row.kind==='pipe'?'2':'3');if(row.kind==='fitting')l.setAttribute('stroke-dasharray','4 3');svg.append(l);}
  container.append(svg);
 }
}
