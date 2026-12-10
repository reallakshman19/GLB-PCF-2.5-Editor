// Draw three orthographic views from actual prepared physical port records.
import {routeNode,routeDependencies} from '../../core/engineering/route-dependencies.js';
export function physicalTerminalPreview(before,result,routeId){
 const route=result.routes?.find(r=>r.id===routeId);if(!route)return [];
 const original=before.routes.find(r=>r.id===routeId);if(!original)return [];const known=routeDependencies(original),index=routeDependencies(route),rows=[];
 for(const s of route.segments){const old=original.segments[known.segments.get(s.id)],a=routeNode(route,s.from,index),b=routeNode(route,s.to,index);if(!a||!b)continue;
  if(old){const x=routeNode(original,old.from,known),y=routeNode(original,old.to,known);if(x===a&&y===b||x&&y&&['x','y','z'].every(k=>x[k]===a[k]&&y[k]===b[k]))continue;}
  rows.push({kind:'pipe',points:[a,b]});
 }
 const ids=new Set((original.engineering||[]).map(e=>e.id));
 for(const e of route.engineering||[]){if(ids.has(e.id)||!e.ports)continue;const a=routeNode(route,e.ports.runIn,index),b=routeNode(route,e.ports.runOut,index);if(a&&b)rows.push({kind:'fitting',points:[a,b]});}
 return rows;
}
export function renderTerminalPreview(container,rows){
 container.replaceChildren();if(!rows.length)return;
 const ns='http://www.w3.org/2000/svg';
 const bounds={x:[Infinity,-Infinity],y:[Infinity,-Infinity],z:[Infinity,-Infinity]};
 for(const row of rows)for(const p of row.points)for(const k of ['x','y','z']){bounds[k][0]=Math.min(bounds[k][0],p[k]);bounds[k][1]=Math.max(bounds[k][1],p[k]);}
 const span=k=>Math.max(bounds[k][1]-bounds[k][0],1),scale=Math.min(300/span('x'),120/span('y'),120/span('z'));
 for(const [label,horizontal,vertical] of [['Plan XY','x','y'],['Elevation XZ','x','z'],['Elevation YZ','y','z']]){
  const caption=document.createElement('p');caption.textContent=label+' — prepared pipe spans and fitting port chords; common scale '+(1/scale).toFixed(3)+' mm / view unit';container.append(caption);
  const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 320 140');svg.setAttribute('role','img');svg.setAttribute('aria-label',label+' physical routing preview');svg.style.width='100%';
  const xy=p=>[10+(p[horizontal]-bounds[horizontal][0])*scale,130-(p[vertical]-bounds[vertical][0])*scale];
  for(const kind of ['pipe','fitting']){const parts=[];for(const row of rows)if(row.kind===kind&&row.points.length){parts.push('M'+row.points.map(p=>xy(p).join(',')).join(' L'));}if(!parts.length)continue;const l=document.createElementNS(ns,'path');l.setAttribute('d',parts.join(' '));l.setAttribute('fill','none');l.setAttribute('stroke','currentColor');l.setAttribute('stroke-width',kind==='pipe'?'2':'3');if(kind==='fitting')l.setAttribute('stroke-dasharray','4 3');svg.append(l);}
  container.append(svg);
 }
}
