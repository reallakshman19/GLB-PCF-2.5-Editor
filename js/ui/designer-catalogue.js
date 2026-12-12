import {renderTerminalPreview,physicalTerminalPreview} from './designer-terminal-preview.js';
import {appendCataloguePipeAuthoring} from './catalogue-pipe-authoring.js';
import {appendCatalogueJoint} from './catalogue-joint-authoring.js';
import {appendCatalogueOutlet} from './catalogue-outlet-authoring.js';
import {appendFlangedAssemblyPlanner} from './catalogue-assembly-planner.js';
import {createLatestPreviewQueue} from './latest-preview-queue.js';
import {appendCatalogueBodyAuthoring} from './catalogue-body-authoring.js';
import {appendFlangeSourcePlacement} from './flange-source-placement.js';
import {appendReducerEndSourceControls} from './reducer-end-source-controls.js';
import {useMatchingPipeEndWalls,useMatchingPipeEndOds} from '../../data/catalogue/pipe-end-authority.js';
import {createDiscoveryIndex,contextCompatibility} from '../../data/catalogue/discovery.js';
import {catalogueReplacement} from '../../data/catalogue/replacement.js';
import {PCD_FAMILIES,familyForComponent} from '../../data/catalogue/source-pin.js';
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const option=(value,label=value)=>{const e=node('option',label);e.value=value;return e;};
const insertable=new Set(['ELBOW','TEE','VALVE','FLANGE','REDUCER','SUPPORT']);
const label=r=>[r.component,r.subtype,r.size?'DN '+r.size:'',r.nominalNps?'NPS '+r.nominalNps:'',r.branchSize?'× DN '+r.branchSize:'',r.angle!=null?r.angle+'°':'',r.rating?'CL '+r.rating:'',r.schedule?'SCH '+r.schedule:'',r.smallSchedule?'Small-end SCH '+r.smallSchedule:'',r.facing,r.endType,r.materialGrade].filter(Boolean).join(' · ');
export function createDesignerCatalogue({library,getSelected,onInsert,onApplyPipe,onCreatePipe,getCatalogueClasses,onAssembly,onBranchOutlet,onPreviewBranchPipe,openOverrides,onPreviewReplacement,onReplace,onStageReplacement}){
 let dialog=null,epoch=0;
 const previewQueue=createLatestPreviewQueue();
 function close(){epoch++;previewQueue.clear();dialog?.remove();dialog=null;}
 function open(component=null,mode='browse'){
  close();const d=dialog=node('dialog');d.className='designer-catalogue';d.setAttribute('aria-label','Component catalogue');
  const title=node('h2','Component catalogue'),note=node('p','PipeComponentData · source-backed records. Select a record to inspect its real dimensions.');
  const family=node('select'),search=node('input'),size=node('input'),subtype=node('select'),results=node('div'),source=node('div'),pager=node('div'),status=node('p');
  const selection=getSelected?.(),contextSize=selection?.attributes?.SIZE;
  family.setAttribute('aria-label','Catalogue family');family.append(...PCD_FAMILIES.map(x=>option(x)));
  family.value=familyForComponent(component||selection?.type)||'PIPE';
  search.type='search';search.placeholder='Search type, alias, schedule, class';search.setAttribute('aria-label','Catalogue search');
  size.placeholder='DN or NPS 6';size.setAttribute('aria-label','Catalogue nominal size');size.value=contextSize??'';
  subtype.setAttribute('aria-label','Catalogue type');status.setAttribute('aria-live','polite');
  const controls=node('div');controls.className='designer-catalogue-controls';const compatToggle=node('input');compatToggle.type='checkbox';compatToggle.setAttribute('aria-label','Hide conflicting catalogue records');const compatLabel=node('label','Hide conflicting records ');compatLabel.append(compatToggle);controls.append(family,size,subtype,search,compatLabel);
  const facets=node('div');facets.className='designer-catalogue-controls';
  const facetInputs=new Map();for(const [key,label] of [['rating','Class'],['schedule','Schedule'],['smallSchedule','Small-end schedule'],['endType','End type'],['facing','Facing'],['branchSize','Branch size'],['angle','Angle'],['materialGrade','Material grade']]){const sel=node('select');sel.setAttribute('aria-label','Catalogue '+label);sel.append(option('','All '+label));facetInputs.set(key,{sel,label});facets.append(sel);}
  const useContext=node('button','Use selected pipe context'),clearFacets=node('button','Clear filters');useContext.type=clearFacets.type='button';facets.append(useContext,clearFacets);
  const cols=node('div');cols.className='designer-catalogue-columns';cols.append(results,source);results.className='designer-catalogue-results';
  const closeButton=node('button','Close'),overrides=node('button','Project overrides');closeButton.onclick=close;overrides.onclick=()=>{close();openOverrides?.();};
  let rows=[],page=0,selected=null,index=createDiscoveryIndex([]),inspectEpoch=0;
  const limit=node('select');limit.setAttribute('aria-label','Catalogue results per page');limit.append(...[20,50,100].map(x=>option(String(x))));pager.append(limit);
  const prev=node('button','Previous'),next=node('button','Next'),pageLabel=node('span');pager.append(prev,pageLabel,next);
  function inspect(r){
   previewQueue.clear();const ticket=++inspectEpoch;selected=r;source.replaceChildren(node('h3',r.component+' '+r.subtype),node('p',label(r)),node('p',r.dataStatus||'Source status unspecified'));
   const raw=library.raw(r.id),items=node('dl');items.className='designer-catalogue-fields';
   for(const [k,v] of Object.entries(r))if(typeof v==='number'&&k!=='angle'){items.append(node('dt',k),node('dd',String(v)));}
   const rawFields=node('details');rawFields.append(node('summary','Original source dimensions'),node('pre',JSON.stringify({dimensions:raw?.dimensions,weights:raw?.weights,valueBasis:raw?.valueBasis},null,2)));
   source.append(items,node('p',r.source||'Source unspecified'),node('small',[r.id,r.datasetVersion||'Version unspecified'].join(' · ')),node('p','Material grade: '+(r.materialGrade||'Not specified by source')),rawFields);
   if(library.hasConflict(r.id))source.append(node('p','Upstream source conflict: selected canonical record must be reviewed.'));
   const compat=contextCompatibility(r,selection?.attributes);if(compat.conflicts.length)source.append(node('p','Context differs: '+compat.conflicts.join(', ')));if(compat.unknown.length)source.append(node('p','Not specified in source: '+compat.unknown.join(', ')));
   const wallChoice=node('input'),odChoice=node('input');wallChoice.type=odChoice.type='checkbox';const side=node('select');side.setAttribute('aria-label','Eccentric flat side');side.append(option('','Choose flat side'),...['X+','X-','Y+','Y-','Z+','Z-'].map(x=>option(x)));if(r.component==='REDUCER'){const label=node('label','Explicitly adopt matching pipe-end wall dimensions (not certified fitting wall) ');label.append(wallChoice);const detail=node('details');detail.append(node('summary','Matching pipe-end provenance'),node('pre',JSON.stringify({ends:r.matingPipeEnds,warnings:r.matingPipeWarnings},null,2)));const odLabel=node('label','Explicitly adopt matching pipe-end OD (preserve original fitting source) ');odLabel.append(odChoice);source.append(detail,label,odLabel);if(/ECC/i.test(r.subtype))source.append(side);}const current=()=>dialog===d&&ticket===inspectEpoch&&selected===r;let refreshEndPreview=()=>{};const chooseEnds=r.component==='REDUCER'?appendReducerEndSourceControls(source,r,library,current,()=>refreshEndPreview()):x=>x;const authorBody=appendCatalogueBodyAuthoring(source,r,()=>refreshEndPreview());const placeFlange=appendFlangeSourcePlacement(source,r,()=>refreshEndPreview());const chosenRow=()=>{const selected=odChoice.checked?useMatchingPipeEndOds(r):r;const explicit=chooseEnds(selected);return placeFlange(authorBody(wallChoice.checked?useMatchingPipeEndWalls(explicit):explicit));};const replacement=catalogueReplacement(r,selection);
   const jointApply=async(...args)=>{const ok=await onAssembly?.(...args);if(ok&&dialog===d)close();return ok;};
   if(mode!=='replace'&&r.component==='PIPE'&&onCreatePipe)appendCataloguePipeAuthoring(source,r,async(...args)=>{const ok=await onCreatePipe(...args);if(ok&&dialog===d)close();return ok;},current,library,getCatalogueClasses?.()||[]);
   if(mode!=='replace')appendCatalogueJoint(source,r,library,selection,onAssembly?jointApply:null,current);
   if(mode!=='replace'&&onBranchOutlet)appendCatalogueOutlet(source,r,library,selection,async(...args)=>{const ok=await onBranchOutlet(...args);if(ok&&dialog===d)close();return ok;},current,onPreviewBranchPipe);
   if(mode==='replace'&&replacement&&onReplace){
    const status=node('p','Preparing existing-port comparison…'),button=node('button','Replace at existing ports'),modeSelect=node('select'),networkView=node('div');
    modeSelect.setAttribute('aria-label','Replacement placement');
    for(const [value,label] of [['keep','Keep ports / unresolved if different'],['auto','Automatic feasible fit'],['inlet','Fix inlet, adjust outlet pipe'],['centre','Fix centre, adjust both pipes'],['outlet','Fix outlet, adjust inlet pipe']])modeSelect.append(option(value,label));
    if(r.component==='FLANGE'&&r.subtype==='BLIND')modeSelect.append(option('close-inlet','Close inlet; retain separate outlet pipe'));
    button.type='button';source.append(modeSelect,status,networkView,button);
    let previewEpoch=0;
    const request=()=>{const p=catalogueReplacement(chosenRow(),selection).payload;return {...p,fields:{...p.fields,...(side.value?{eccentricFacing:side.value}:{})},placementMode:modeSelect.value};};
    function preview(){
     const generation=++previewEpoch,mode=modeSelect.value;button.textContent=mode==='keep'?'Replace at existing ports':'Replace using selected placement';
     status.textContent='Preparing physical fit…';
     let payload;try{payload=request();}catch(e){status.textContent=e.message;return;}previewQueue.submit(()=>onPreviewReplacement?.(payload,selection),p=>{if(dialog!==d||ticket!==inspectEpoch||selected!==r||generation!==previewEpoch)return;const span=p?.placement;if(p?.preparedRoutes)renderTerminalPreview(networkView,physicalTerminalPreview({routes:p.beforeRoutes||[]},{routes:p.preparedRoutes},payload.routeId),{includeIso:true});status.textContent=p?`${p.portCount} physical ports. ${span?`Installed ${span.installedLengthMm.toFixed(3)} mm; nominal ${span.nominalLengthMm??'unknown'} mm. `:''}${span?.mode?'Placement: '+span.mode+'. ':''}${p.geometryStatus||''} ${p.warnings.join('; ')}`:'Preview unavailable; review physical placement.';},e=>{if(dialog===d&&ticket===inspectEpoch&&generation===previewEpoch)status.textContent=e.message;});
    }
    if(onStageReplacement){const stage=node('button','Preview replacement in 3D');stage.type='button';stage.onclick=()=>{try{const payload=request();close();onStageReplacement(payload,selection);}catch(e){status.textContent=e.message;}};source.append(stage);}
    modeSelect.onchange=preview;side.onchange=preview;wallChoice.onchange=preview;odChoice.onchange=preview;refreshEndPreview=preview;preview();
    button.onclick=async()=>{try{const applied=await onReplace(request(),selection);if(applied&&dialog===d)close();else status.textContent='Selection or model changed; reopen catalogue for current target.';}catch(e){status.textContent=e.message;}};
   }else if(insertable.has(r.component)){
    if(r.component==='VALVE')appendFlangedAssemblyPlanner(source,r,library,()=>dialog===d&&ticket===inspectEpoch&&selected===r,{selection,onApply:async(...args)=>{const applied=await onAssembly?.(...args);if(applied&&dialog===d)close();return applied;}});
    const button=node('button','Use in insertion');button.type='button';button.onclick=()=>{const chosen=chosenRow();close();onInsert(chosen);};source.append(button);
   }else if(r.component==='PIPE'&&selection?.type==='PIPE'&&selection.attributes?.SEGMENT_ID&&onApplyPipe){
    const apply=node('button','Apply exact pipe record to selected span'),message=node('p');apply.type='button';source.append(apply,message);apply.onclick=async()=>{try{const ok=await onApplyPipe(r,selection);if(ok&&dialog===d)close();else message.textContent='Selection changed; reopen catalogue';}catch(e){message.textContent=e.message;}};
   }else source.append(node('p',r.component==='GASKET'?'Use this source family in a flanged valve assembly; select the valve and mating gasket.':'Reference catalogue only for this component family; existing modelling tools remain available.'));
  }
  function render(){
   const filtered=index({text:search.value,size:size.value,subtype:subtype.value,context:selection?.attributes,compatibleOnly:compatToggle.checked,facets:Object.fromEntries([...facetInputs].map(([k,{sel}])=>[k,sel.value]))}),n=Number(limit.value),pages=Math.max(1,Math.ceil(filtered.length/n));page=Math.min(page,pages-1);results.replaceChildren();
   for(const {row,compatibility:c} of filtered.slice(page*n,(page+1)*n)){const suffix=c.conflicts.length?' · Context differs':c.unknown.length?' · Source incomplete':c.matches.length?' · Context matches':'';const b=node('button',label(row)+suffix);b.type='button';b.className='designer-catalogue-row';b.dataset.recordId=row.id;b.onclick=()=>inspect(row);results.append(b);}
   if(!filtered.length)results.append(node('p','No matching records. Clear filters or use manual modelling.'));
   pageLabel.textContent=(page+1)+' / '+pages+' · '+filtered.length+' records';prev.disabled=page===0;next.disabled=page+1>=pages;status.textContent=rows.length+' source rows loaded';
  }
  async function load(){
   previewQueue.clear();const ticket=++epoch;status.textContent='Loading source catalogue…';rows=[];index=createDiscoveryIndex([]);page=0;selected=null;results.replaceChildren();source.replaceChildren();
   try{const found=await library.loadFamily(family.value);if(dialog!==d||ticket!==epoch)return;rows=found;index=createDiscoveryIndex(rows);for(const [k,{sel,label}] of facetInputs){const values=[...new Set(rows.map(r=>r[k]).filter(v=>v!==null&&v!==undefined&&v!=='').map(String))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));sel.replaceChildren(option('','All '+label),...values.map(v=>option(v)));sel.hidden=!values.length;}subtype.replaceChildren(option('','All types'),...[...new Set(rows.map(x=>x.subtype).filter(Boolean))].sort().map(x=>option(x)));render();}
   catch(e){if(dialog===d&&ticket===epoch)status.textContent=e.message+' — manual modelling remains available.';}
  }
  family.onchange=load;for(const c of [search,size,subtype,limit,compatToggle,...[...facetInputs.values()].map(x=>x.sel)]){c.oninput=()=>{previewQueue.clear();page=0;source.replaceChildren();selected=null;render();};}
  useContext.onclick=()=>{const a=selection?.attributes||{};size.value=a.SIZE??'';for(const [k,attr] of [['rating','RATING'],['schedule','SCHEDULE'],['smallSchedule','SMALL-SCHEDULE'],['endType','END-TYPE'],['facing','FACING'],['branchSize','BRANCH-SIZE'],['materialGrade','MATERIAL-GRADE']]){const sel=facetInputs.get(k).sel,v=String(a[attr]??'');sel.value=[...sel.options].some(o=>o.value===v)?v:'';}compatToggle.checked=true;page=0;source.replaceChildren();selected=null;previewQueue.clear();render();};
  clearFacets.onclick=()=>{size.value=search.value=subtype.value='';for(const {sel} of facetInputs.values())sel.value='';compatToggle.checked=false;page=0;source.replaceChildren();selected=null;previewQueue.clear();render();};
  prev.onclick=()=>{page--;render();};next.onclick=()=>{page++;render();};
  d.append(title,note,controls,facets,status,cols,pager,overrides,closeButton);document.body.append(d);d.addEventListener('close',()=>{if(dialog===d)close();});d.showModal();load();
 }
 return {open,close,isOpen:()=>Boolean(dialog?.open),destroy:close};
}
