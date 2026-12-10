// Draw changed prepared physical spans and fitting ports across all affected routes.
import {routeNode,routeDependencies} from '../../core/engineering/route-dependencies.js';
const same=(a,b)=>a===b||Boolean(a&&b&&['x','y','z'].every(k=>a[k]===b[k]));
const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2});
export function physicalTerminalPreview(before,result,routeId){
 const changed=result.routes||[];if(!changed.length)return [];
 const originals=new Map((before.routes||[]).map(r=>[r.id,r])),rows=[];
 for(const route of changed){
  const original=originals.get(route.id),known=original&&routeDependencies(original),index=routeDependencies(route);
  for(const s of route.segments||[]){
   const old=original?.segments[known?.segments.get(s.id)],a=routeNode(route,s.from,index),b=routeNode(route,s.to,index);if(!a||!b)continue;
   if(old&&same(routeNode(original,old.from,known),a)&&same(routeNode(original,old.to,known),b))continue;
   rows.push({kind:'pipe',routeId:route.id,componentId:s.id,points:[a,b]});
  }
  for(const e of route.engineering||[]){
   if(!e.ports)continue;const old=original?.engineering?.[known?.attachments.get(e.id)],a=routeNode(route,e.ports.runIn,index),b=routeNode(route,e.ports.runOut,index),branch=e.ports.branch&&routeNode(route,e.ports.branch,index);
   if(!a||!b)continue;
   if(old===e&&same(routeNode(original,old.ports.runIn,known),a)&&same(routeNode(original,old.ports.runOut,known),b)&&same(old.ports.branch&&routeNode(original,old.ports.branch,known),branch))continue;
   rows.push({kind:'fitting',routeId:route.id,componentId:e.id,points:[a,b]});
   if(branch)rows.push({kind:'fitting',routeId:route.id,componentId:e.id,points:[midpoint(a,b),branch]});
  }
 }
 return rows;
}
export function renderTerminalPreview(container,rows,{includeIso=false}={}){
 container.replaceChildren();if(!rows.length)return;
 const ns='http://www.w3.org/2000/svg';
 const bounds={x:[Infinity,-Infinity],y:[Infinity,-Infinity],z:[Infinity,-Infinity]};
 for(const row of rows)for(const p of row.points)for(const k of ['x','y','z']){bounds[k][0]=Math.min(bounds[k][0],p[k]);bounds[k][1]=Math.max(bounds[k][1],p[k]);}
 const span=k=>Math.max(bounds[k][1]-bounds[k][0],1),scale=Math.min(300/span('x'),120/span('y'),120/span('z'));
 const views=[['Plan XY','x','y'],['Elevation XZ','x','z'],['Elevation YZ','y','z']];if(includeIso)views.push(['Isometric','iso','iso']);
 for(const [label,horizontal,vertical] of views){
  const caption=document.createElement('p');caption.textContent=label+' — prepared pipe spans and fitting port chords; common scale '+(1/scale).toFixed(3)+' mm / view unit';container.append(caption);
  const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 320 140');svg.setAttribute('role','img');svg.setAttribute('aria-label',label+' physical routing preview');svg.style.width='100%';
  const xy=horizontal==='iso'?p=>{const x=p.x-bounds.x[0],y=p.y-bounds.y[0],z=p.z-bounds.z[0],s=scale/2;return [160+(x-y)*Math.SQRT1_2*s,130-(z+(x+y)*.5)*s];}:p=>[10+(p[horizontal]-bounds[horizontal][0])*scale,130-(p[vertical]-bounds[vertical][0])*scale];
  for(const kind of ['context','pipe','fitting']){const parts=[];for(const row of rows)if(row.kind===kind&&row.points.length){parts.push('M'+row.points.map(p=>xy(p).join(',')).join(' L'));}if(!parts.length)continue;const l=document.createElementNS(ns,'path');l.setAttribute('d',parts.join(' '));l.setAttribute('fill','none');l.setAttribute('stroke','currentColor');l.setAttribute('stroke-width',kind==='pipe'?'2':'3');if(kind==='context')l.setAttribute('stroke-opacity','.25');if(kind==='fitting')l.setAttribute('stroke-dasharray','4 3');svg.append(l);}
  container.append(svg);
 }
}
export function networkPreviewRows(before,result,routeId){
 const changed=physicalTerminalPreview(before,result,routeId),ids=new Set((result.routes||[]).map(r=>r.id));ids.add(routeId);
 const updated=new Map(changed.map(r=>[JSON.stringify([r.routeId,r.componentId]),true])),context=[];
 for(const route of before.routes||[]){if(!ids.has(route.id))continue;const index=routeDependencies(route);
  for(const s of route.segments||[]){if(updated.has(JSON.stringify([route.id,s.id])))continue;const a=routeNode(route,s.from,index),b=routeNode(route,s.to,index);if(a&&b)context.push({kind:'context',routeId:route.id,componentId:s.id,points:[a,b]});}
 }
 return [...context,...changed];
}
