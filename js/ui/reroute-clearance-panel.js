import {compareRerouteOrders,screenRerouteClearance,clearanceSummary} from '../../core/engineering/reroute-clearance.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function attachRerouteClearance(host,{model,context,getWaypoints,getElbows,onChoose,onChange}){
 const area=el('div'),label=el('label','Pipe envelope clearance (mm, optional) '),input=el('input'),compare=el('button','Compare six axis orders'),results=el('div');input.type='number';input.min='0';input.step='any';input.placeholder='Enter clearance';input.setAttribute('aria-label','Reroute clearance mm');compare.type='button';results.setAttribute('aria-live','polite');label.append(input);area.append(label,compare,results);host.append(area);
 const read=()=>input.value.trim()?input.valueAsNumber:null;
 const clear=()=>results.replaceChildren();
 input.oninput=()=>{clear();onChange();};
 const summarize=points=>{const value=read();if(value===null)return [];if(!Number.isFinite(value)||value<0)return ['Invalid requested clearance; centerline editing remains available'];try{return clearanceSummary(screenRerouteClearance(model,context,points,value,getElbows()));}catch(e){return ['Clearance screen unavailable: '+e.message];}};
 compare.onclick=()=>{clear();const value=read();if(value===null||!Number.isFinite(value)||value<0){results.append(el('p','Enter a nonnegative clearance requirement.'));return;}if(!getWaypoints().length){results.append(el('p','Add explicit waypoints first.'));return;}try{
  for(const r of compareRerouteOrders(model,context,getWaypoints(),value,getElbows())){const b=el('button',r.order+' · '+r.hits.length+' envelope conflicts · '+r.unresolvedCorners+' unresolved corners · '+r.length.toFixed(1)+' mm');b.type='button';b.onclick=()=>onChoose(r.order);results.append(b);}
  results.append(el('p','Ranking is an advisory straight-pipe screen, not fitting solid or obstacle certification. Choose an order explicitly.'));
 }catch(e){results.append(el('p',e.message));}};
 return {summarize,clear,dispose(){area.remove();}};
}
