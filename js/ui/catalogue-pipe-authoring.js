const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function appendCataloguePipeAuthoring(parent,row,onCreate,isCurrent){
 const details=el('details');details.append(el('summary','Create pipe from this source record'));const controls=[];
 for(const end of ['Start','End']){const group=el('div');group.append(el('span',end+' XYZ (mm)'));for(const axis of ['X','Y','Z']){const input=el('input');input.type='number';input.step='any';input.placeholder=axis;input.setAttribute('aria-label',end+' '+axis+' mm');controls.push(input);group.append(input);}details.append(group);}
 const apply=el('button','Create source pipe'),status=el('p');apply.type='button';details.append(apply,status);parent.append(details);
 apply.onclick=async()=>{try{if(controls.some(x=>!x.value.trim()))throw Error('Enter all six XYZ coordinates');const v=controls.map(x=>Number(x.value));const ok=await onCreate(row,{x:v[0],y:v[1],z:v[2]},{x:v[3],y:v[4],z:v[5]});if(isCurrent())status.textContent=ok?'Pipe created':'Model changed; reopen catalogue';}catch(e){if(isCurrent())status.textContent=e.message;}};
}
