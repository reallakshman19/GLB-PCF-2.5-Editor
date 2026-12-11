import {CommandTypes} from '../../editor/command-types.js';
import {resolveRestraint,RESTRAINT_DIRECTIONS,RESTRAINT_NUMERIC_FIELDS} from '../../core/engineering/support-restraints.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const textVector=v=>v?[v.x,v.y,v.z].join(','):'';
export function appendRestraintEditor(root,rows,pipeAxis,run,{type=CommandTypes.SET_SUPPORT_RESTRAINT}={}){
 root.append(el('div','Support restraints · model XYZ'));
 const button=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=fn;return b;};
 function editor(record,index){
  const details=el('details'),summary=el('summary',record?record.kind+' · '+record.frame+' · '+(record.direction||'Unspecified'):'Add restraint');details.append(summary);
  const fields={};
  function control(k,label,options){
   const wrap=el('label',label+' '),c=el(options?'select':'input');if(options)for(const v of options){const o=el('option',v||'Not specified');o.value=v;c.append(o);}
   c.setAttribute('aria-label',label);c.style.width='100%';wrap.append(c);details.append(wrap);fields[k]={wrap,c};return c;
  }
  control('kind','Kind').value=record?.kind||'';
  control('frame','Frame',['','GLOBAL','PIPE']).value=record?.frame||'';
  control('direction','Direction',['',...RESTRAINT_DIRECTIONS]).value=record?.direction||'';
  control('vector','Global custom XYZ').value=textVector(record?.vector);
  control('reference','Pipe lateral reference XYZ').value=textVector(record?.reference);
  for(const [k,label] of RESTRAINT_NUMERIC_FIELDS){
   const c=control(k,label);c.type='number';c.step='any';c.value=record?.[k]??'';
  }
  control('connectionTargetId','Connection target ID (optional; source identity)').value=record?.connectionTargetId??'';
  const side=control('unilateral','Action',['','Bilateral','Unilateral']);side.value=typeof record?.unilateral==='boolean'?(record.unilateral?'Unilateral':'Bilateral'):'';
  function refresh(){const frame=fields.frame.c.value,direction=fields.direction.c.value.replace(/[+-]$/,'');fields.vector.wrap.hidden=frame!=='GLOBAL'||direction!=='CUSTOM';fields.reference.wrap.hidden=frame!=='PIPE'||!['LATERAL','LATERAL_2'].includes(direction);}
  fields.frame.c.onchange=refresh;fields.direction.c.onchange=refresh;refresh();
  const status=el('div');status.setAttribute('aria-live','polite');
  if(record){const d=resolveRestraint(record,pipeAxis);status.textContent=d.resolvedAxis?'Resolved XYZ: '+textVector(d.resolvedAxis):d.directionWarning||'';}
  details.append(button(record?'Apply restraint':'Add restraint',()=>{
   const payload={kind:fields.kind.c.value.trim(),frame:fields.frame.c.value,direction:fields.direction.c.value||null};
   if(!payload.kind||!payload.frame){status.textContent='Enter kind and frame';return;}
   for(const k of ['vector','reference'])if(!fields[k].wrap.hidden)payload[k]=fields[k].c.value.trim()||null;
   for(const [k] of RESTRAINT_NUMERIC_FIELDS){const c=fields[k].c;payload[k]=c.value.trim()===''?null:c.valueAsNumber;}
   payload.connectionTargetId=fields.connectionTargetId.c.value.trim()||null;
   if(side.value)payload.unilateral=side.value==='Unilateral';
   run(type,{action:record?'update':'add',index,fields:payload});
  }));
  if(record)details.append(button('Remove restraint',()=>run(type,{action:'remove',index})));
  details.append(status);root.append(details);
 }
 rows.forEach(editor);editor(null,rows.length);
}
