import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {pipeEndpointDatums,solveEndpointCentreline} from '../../core/engineering/pipe-elevation-datum.js';
import {explicitOutsideDiameter} from '../../core/engineering/physical-dimensions.js';
import {routeNode} from '../../core/engineering/route-dependencies.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function endpointElevationCommand(route,nodeId,input,{basis='CL',otherNodeId,od}={}){
 const n=routeNode(route,nodeId),z=String(input).trim()===''?NaN:Number(input);
 if(!n||!Number.isFinite(z))throw Error('Enter a finite centreline elevation');
 return createCommand(CommandTypes.ROUTE_NODE_MOVE,{routeId:route.id,nodeId,absolute:{x:n.x,y:n.y,z:solveEndpointCentreline(n,otherNodeId?routeNode(route,otherNodeId):null,od,basis,z)}},{source:'designer-endpoint-elevation'});
}
export function appendEndpointElevationEditor(root,target,engine,{isCurrent,onChange}){
 const section=el('details'),form=el('form'),select=el('select'),input=el('input'),status=el('p'),apply=el('button','Apply endpoint CL'),datum=el('select'),readout=el('small');
 section.append(el('summary','Edit endpoint elevation'));
 section.append(el('p','Moves the selected endpoint only; existing connected-route authority reconciles affected geometry.'));
 select.setAttribute('aria-label','Elevation endpoint');input.type='number';input.step='any';input.setAttribute('aria-label','Endpoint centreline elevation (mm)');datum.setAttribute('aria-label','Elevation reference');for(const name of ['CL','BOP','TOP']){const o=el('option',name);o.value=name;datum.append(o);}status.setAttribute('aria-live','polite');apply.type='submit';
 for(const [label,id] of [['Start',target.record.from],['End',target.record.to]]){const o=el('option',label);o.value=id;select.append(o);}
 const od=explicitOutsideDiameter({...target.route.spec,...target.record.properties}),otherId=()=>select.value===target.record.from?target.record.to:target.record.from;
 function show(){const n=routeNode(target.route,select.value),other=routeNode(target.route,otherId()),v=pipeEndpointDatums(n,other,od);input.value=v[datum.value]===null?'':String(Number(v[datum.value].toFixed(6)));apply.textContent='Apply endpoint '+datum.value;input.setAttribute('aria-label',datum.value==='CL'?'Endpoint centreline elevation (mm)':'Endpoint '+datum.value+' elevation (mm)');readout.textContent=['CL','BOP','TOP'].map(k=>k+': '+(v[k]===null?'Unresolved':v[k].toFixed(3)+' mm')).join(' · ')+' (bare pipe section)';}
 select.onchange=datum.onchange=show;show();
 form.append(select,datum,input,readout,apply,status);section.append(form);root.append(section);
 form.onsubmit=async e=>{e.preventDefault();if(!isCurrent())return;
  const model=engine.getState().model,route=engine.getRoutes().find(r=>r.id===target.routeId);
  if(route!==target.route){status.textContent='Route changed; refresh selected properties';return;}
  try{const command=endpointElevationCommand(route,select.value,input.value,{basis:datum.value,otherNodeId:otherId(),od});const result=await engine.executePrepared([command],{isCurrent:()=>isCurrent()&&engine.getState().model===model});if(result&&isCurrent())onChange();else status.textContent='Selection or route changed; refresh properties';}catch(error){status.textContent=error.message;}
 };
}
