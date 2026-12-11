import {buildLafeaModel} from '../../formats/engineering/export-lafea.js';
// Scope preview is advisory and comes from the same export adapter as the file.
export function attachLafeaExport(button,{getModel,getSelectedId,download,status}){
 let dialog=null;
 const close=()=>{if(dialog?.open)dialog.close();dialog?.remove();dialog=null;};
 const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
 function open(){
  close();const d=el('dialog');dialog=d;d.className='engineering-dialog engineering-dialog--compact';d.setAttribute('aria-label','Export editable LAFEA Local modeller');
  const title=el('h3','Export editable LAFEA Local modeller'),scope=el('select'),summary=el('p'),warnings=el('ul'),go=el('button','Download JSON'),cancel=el('button','Cancel');
  scope.setAttribute('aria-label','LAFEA export scope');summary.setAttribute('aria-live','polite');summary.setAttribute('data-lafea-summary','');warnings.setAttribute('data-lafea-warnings','');
  for(const [value,label] of [['selected','Selected shell or nozzle'],['local','Selected equipment and directly bound pipe spans'],['all','All authored equipment']]){const option=el('option',label);option.value=value;scope.append(option);}
  const compute=()=>buildLafeaModel({model:getModel(),revision:0,selectedId:getSelectedId?.(),scope:scope.value});
  const render=result=>{summary.textContent=result.exported.length+' source records · '+result.document.features.length+' native features';warnings.replaceChildren(...result.warnings.map(w=>el('li',w)));};
  const refresh=()=>{try{render(compute());}catch(error){summary.textContent=error.message;warnings.replaceChildren();}};
  scope.onchange=refresh;cancel.onclick=close;go.onclick=()=>{try{const result=compute();render(result);download(JSON.stringify(result.document,null,2),'lafea-local-stress.json');status([result.exported.length+' equipment/pipe records exported',...result.warnings].join('; '),'active');close();}catch(error){summary.textContent=error.message;status(error.message,'error');}};
  d.append(title,scope,summary,warnings,go,cancel);document.body.append(d);d.addEventListener('close',()=>{d.remove();if(dialog===d)dialog=null;},{once:true});refresh();d.showModal();
 }
 button.addEventListener('click',open);return ()=>{button.removeEventListener('click',open);close();};
}
