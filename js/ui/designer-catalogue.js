import {PCD_FAMILIES,familyForComponent} from '../../data/catalogue/source-pin.js';
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const option=(value,label=value)=>{const e=node('option',label);e.value=value;return e;};
const insertable=new Set(['ELBOW','TEE','VALVE','FLANGE','REDUCER','SUPPORT']);
const label=r=>[r.component,r.subtype,r.size?'DN '+r.size:'',r.nominalNps?'NPS '+r.nominalNps:'',r.branchSize?'× DN '+r.branchSize:'',r.angle!=null?r.angle+'°':'',r.rating?'CL '+r.rating:'',r.schedule?'SCH '+r.schedule:'',r.facing,r.endType].filter(Boolean).join(' · ');
export function createDesignerCatalogue({library,getSelected,onInsert,openOverrides}){
 let dialog=null,epoch=0;
 function close(){epoch++;dialog?.remove();dialog=null;}
 function open(component=null){
  close();const d=dialog=node('dialog');d.className='designer-catalogue';d.setAttribute('aria-label','Component catalogue');
  const title=node('h2','Component catalogue'),note=node('p','PipeComponentData · source-backed records. Select a record to inspect its real dimensions.');
  const family=node('select'),search=node('input'),size=node('input'),subtype=node('select'),results=node('div'),source=node('div'),pager=node('div'),status=node('p');
  const selection=getSelected?.(),contextSize=selection?.attributes?.SIZE;
  family.setAttribute('aria-label','Catalogue family');family.append(...PCD_FAMILIES.map(x=>option(x)));
  family.value=familyForComponent(component||selection?.type)||'PIPE';
  search.type='search';search.placeholder='Search type, alias, schedule, class';search.setAttribute('aria-label','Catalogue search');
  size.placeholder='DN or NPS 6';size.setAttribute('aria-label','Catalogue nominal size');size.value=contextSize??'';
  subtype.setAttribute('aria-label','Catalogue type');status.setAttribute('aria-live','polite');
  const controls=node('div');controls.className='designer-catalogue-controls';controls.append(family,size,subtype,search);
  const cols=node('div');cols.className='designer-catalogue-columns';cols.append(results,source);results.className='designer-catalogue-results';
  const closeButton=node('button','Close'),overrides=node('button','Project overrides');closeButton.onclick=close;overrides.onclick=()=>{close();openOverrides?.();};
  let rows=[],page=0,selected=null;
  const limit=node('select');limit.setAttribute('aria-label','Catalogue results per page');limit.append(...[20,50,100].map(x=>option(String(x))));pager.append(limit);
  const prev=node('button','Previous'),next=node('button','Next'),pageLabel=node('span');pager.append(prev,pageLabel,next);
  function matches(row){
   const nominal=size.value.trim().toUpperCase(),tokens=search.value.trim().toUpperCase().split(/\s+/).filter(Boolean);
   if(nominal){const nps=nominal.startsWith('NPS'),key=nominal.replace(/^(DN|NPS)\s*/,'').trim();if(String(nps?row.nominalNps:row.size)!==key)return false;}
   if(subtype.value&&row.subtype!==subtype.value)return false;
   return tokens.every(t=>(label(row)+' '+row.id+' '+(row.standard??'')).toUpperCase().includes(t));
  }
  function inspect(r){
   selected=r;source.replaceChildren(node('h3',r.component+' '+r.subtype),node('p',label(r)),node('p',r.dataStatus||'Source status unspecified'));
   const raw=library.raw(r.id),items=node('dl');items.className='designer-catalogue-fields';
   for(const [k,v] of Object.entries(r))if(typeof v==='number'&&k!=='angle'){items.append(node('dt',k),node('dd',String(v)));}
   const rawFields=node('details');rawFields.append(node('summary','Original source dimensions'),node('pre',JSON.stringify({dimensions:raw?.dimensions,weights:raw?.weights,valueBasis:raw?.valueBasis},null,2)));
   source.append(items,node('p',r.source||'Source unspecified'),node('small',[r.id,r.datasetVersion||'Version unspecified'].join(' · ')),rawFields);
   if(library.hasConflict(r.id))source.append(node('p','Upstream source conflict: selected canonical record must be reviewed.'));
   if(insertable.has(r.component)){
    const button=node('button','Use in insertion');button.type='button';button.onclick=()=>{const chosen=selected;close();onInsert(chosen);};source.append(button);
   }else source.append(node('p','Reference catalogue only for this component family; existing modelling tools remain available.'));
  }
  function render(){
   const filtered=rows.filter(matches),n=Number(limit.value),pages=Math.max(1,Math.ceil(filtered.length/n));page=Math.min(page,pages-1);results.replaceChildren();
   for(const row of filtered.slice(page*n,(page+1)*n)){const b=node('button',label(row));b.type='button';b.className='designer-catalogue-row';b.dataset.recordId=row.id;b.onclick=()=>inspect(row);results.append(b);}
   if(!filtered.length)results.append(node('p','No matching records. Clear filters or use manual modelling.'));
   pageLabel.textContent=(page+1)+' / '+pages+' · '+filtered.length+' records';prev.disabled=page===0;next.disabled=page+1>=pages;status.textContent=rows.length+' source rows loaded';
  }
  async function load(){
   const ticket=++epoch;status.textContent='Loading source catalogue…';rows=[];page=0;selected=null;results.replaceChildren();source.replaceChildren();
   try{const found=await library.loadFamily(family.value);if(dialog!==d||ticket!==epoch)return;rows=found;subtype.replaceChildren(option('','All types'),...[...new Set(rows.map(x=>x.subtype).filter(Boolean))].sort().map(x=>option(x)));render();}
   catch(e){if(dialog===d&&ticket===epoch)status.textContent=e.message+' — manual modelling remains available.';}
  }
  family.onchange=load;for(const c of [search,size,subtype,limit]){c.oninput=()=>{page=0;source.replaceChildren();selected=null;render();};}
  prev.onclick=()=>{page--;render();};next.onclick=()=>{page++;render();};
  d.append(title,note,controls,status,cols,pager,overrides,closeButton);document.body.append(d);d.addEventListener('close',()=>{if(dialog===d)close();});d.showModal();load();
 }
 return {open,close,isOpen:()=>Boolean(dialog?.open),destroy:close};
}
