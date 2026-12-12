import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {uid} from '../../editor/route-engine-utils.js';
import {prepareNetworkDraft,readNetworkDelta,draftRevisionCurrent} from './three-edit-network-draft.js';
import {segmentFrame} from '../../core/engineering/pipe-attachments.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const pointLabel=p=>'X '+Math.round(p.x)+' Y '+Math.round(p.y)+' EL '+Math.round(p.z);
export function appendEngineeringNetworkEditor(container,component,engine,{onChange=()=>{},isCurrent=()=>true,querySpatial,onPreview,onResult=()=>{}}={}){
 const routeId=component?.attributes?.ROUTE_ID,segmentId=component?.attributes?.SEGMENT_ID;
 if(!routeId||!segmentId||!engine?.executeNetwork)return;
 const route=engine.getRoutes().find(r=>r.id===routeId),f=route&&segmentFrame(route,segmentId);
 if(!f)return;
 const root=el('div');root.className='panel-section';root.append(el('div','Connected network'));const baseModel=engine.getState().model,live=()=>draftRevisionCurrent(baseModel,engine.getState().model,root.isConnected,isCurrent());let committing=false;
 const status=el('div');status.setAttribute('aria-live','polite');const publish=(kind,message)=>{status.textContent=message;onResult({kind,message});};
 const button=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=fn;return b;};
 const source=el('select'),target=el('select');let hits=[],generation=0;
 const tolerance=el('input');tolerance.type='number';tolerance.min='0';tolerance.max='25';tolerance.step='any';const configuredTolerance=engine.getProjectDefaults?.().connectionToleranceMm;tolerance.value=Number.isFinite(configuredTolerance)?String(configuredTolerance):'';
 const toleranceLabel=el('label','Connection tolerance (mm) ');toleranceLabel.append(tolerance);root.append(toleranceLabel);tolerance.onchange=()=>{generation++;hits=[];target.replaceChildren();};
 const option=(value,label)=>{const n=el('option',label);n.value=value;return n;};
 source.append(option(f.a.id,'Start · '+pointLabel(f.a)),option(f.b.id,'End · '+pointLabel(f.b)));
 const sourceNode=()=>source.value===f.a.id?f.a:f.b;
 source.onchange=()=>{generation++;hits=[];target.replaceChildren();};
 async function find(){
  if(!live()){publish('warning','Model changed; reopen network editor');return;}const g=++generation,point=sourceNode();
  try{if(!tolerance.value.trim()||!Number.isFinite(tolerance.valueAsNumber)||tolerance.valueAsNumber<0||tolerance.valueAsNumber>25)throw Error('Enter connection tolerance from 0 to 25 mm');
   const result=await querySpatial?.(point,{mode:'3d',tolerance:Number(tolerance.value),limit:60});
   if(!live()||g!==generation)return;
   hits=[];const seen=new Set();
   for(const hit of result?.hits||[]){
    if(hit.routeId===routeId)continue;
    const r=engine.getRoutes().find(r=>r.id===hit.routeId),frame=r&&segmentFrame(r,hit.segmentId);
    if(!frame)continue;
    for(const p of [frame.a,frame.b]){
     const gap=Math.hypot(p.x-point.x,p.y-point.y,p.z-point.z),k=JSON.stringify([r.id,p.id]);
     if(gap>Number(tolerance.value)||seen.has(k))continue;seen.add(k);
     hits.push({routeId:r.id,nodeId:p.id,gap,label:(r.spec?.pipelineRef||r.id.slice(0,12))+' · '+pointLabel(p)+' · gap '+gap.toFixed(2)+' mm'});
    }
   }
   hits.sort((a,b)=>a.gap-b.gap);target.replaceChildren(...hits.map((h,i)=>option(String(i),h.label)));
   status.textContent=hits.length?'Choose target endpoint; existing gap will be retained':'No nearby endpoint found within '+tolerance.value+' mm';
  }catch(e){publish('error',e.message);}
 }
 let prepared=null,previewGeneration=0;const previewButton=el('button','Apply prepared network change');previewButton.type='button';previewButton.hidden=true;
 const cancelPreview=el('button','Cancel network preview');cancelPreview.type='button';cancelPreview.hidden=true;function clearPrepared(){previewGeneration++;prepared=null;previewButton.hidden=cancelPreview.hidden=true;onPreview?.(engine.getState().model,{routes:[]},routeId);}cancelPreview.onclick=clearPrepared;root.addEventListener('input',()=>{if(prepared||!previewButton.hidden)clearPrepared();else previewGeneration++;});root.addEventListener('change',()=>{if(prepared||!previewButton.hidden)clearPrepared();else previewGeneration++;});
 previewButton.onclick=async()=>{const p=prepared;if(!p||!live()||engine.getState().model!==p.model){clearPrepared();publish('warning','Model changed; prepare again');return;}clearPrepared();await commit(p.command,p.model);};
 async function run(command){
  if(!live()){publish('warning','Model changed; reopen network editor');return;}if(committing){publish('notice','Network operation already running');return;}try{command=prepareNetworkDraft(command,()=>uid('copy'));}catch(e){publish('error',e.message);return;}
  if(onPreview&&['translate','rotateNetwork','copyNetwork','moveBranch','nodeEdit'].includes(command.type)){try{clearPrepared();const generation=previewGeneration,model=engine.getState().model,result=await engine.previewNetwork(command);if(generation!==previewGeneration||!live()||engine.getState().model!==model)return;if(!result.routes.length&&!result.components?.length){publish('warning',result.warnings?.join('; ')||'No network geometry changed');return;}prepared={model,command};const previewWarnings=onPreview(model,result,routeId)||[];previewButton.hidden=cancelPreview.hidden=false;status.textContent=[result.routes.length+' changed routes — preview',...(result.warnings||[]),...previewWarnings].join('; ');}catch(e){publish('error',e.message);}return;}
  await commit(command);
 }
 async function commit(command,expectedModel=baseModel){
  if(committing){publish('notice','Network operation already running');return;}if(!live()){publish('warning','Model changed; reopen network editor');return;}committing=true;
  try{const before=engine.getState().model,current=()=>live()&&engine.getState().model===expectedModel;const result=await engine.executeNetwork(command,{isCurrent:current});if(result&&engine.getState().model!==before){const warnings=result.warnings||[];publish(warnings.length?'warning':'notice',warnings.join('; ')||'Network edit applied');onChange();}else if(root.isConnected)publish('warning',result?.warnings?.join('; ')||'No network change applied');}
  catch(e){publish('error',e.message);}finally{committing=false;}
 }
 root.append(source,button('Find nearby pipe ends',find),target,button('Link selected ends',()=>{
  const h=target.value===''?null:hits[Number(target.value)];if(!h){status.textContent='Choose a target first';return;}
  run({type:'link',a:{routeId,nodeId:sourceNode().id},b:{routeId:h.routeId,nodeId:h.nodeId},toleranceMm:Number(tolerance.value)});
 }),button('Join selected routes',()=>{
  const h=target.value===''?null:hits[Number(target.value)];if(!h){status.textContent='Choose a target first';return;}
  run({type:'joinRoutes',a:{routeId,nodeId:sourceNode().id},b:{routeId:h.routeId,nodeId:h.nodeId},toleranceMm:Number(tolerance.value)});
 }));
 for(const link of engine.getState().model.connections||[]){
  if(link.a.routeId!==routeId&&link.b.routeId!==routeId)continue;
  const a=engine.getRoutes().find(r=>r.id===link.a.routeId)?.nodes.find(n=>n.id===link.a.nodeId),b=engine.getRoutes().find(r=>r.id===link.b.routeId)?.nodes.find(n=>n.id===link.b.nodeId);
  const gap=a&&b?Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z):null;
  root.append(el('div','Connection to '+(link.a.routeId===routeId?link.b.routeId:link.a.routeId)+' · '+(gap===null?'unresolved':gap.toFixed(3)+' mm gap')),button('Unlink',()=>run({type:'unlink',id:link.id})));
 }
 const controls=['X','Y','Z'].map(k=>{const label=el('label',k+' mm '),input=el('input');input.type='number';input.value='0';input.setAttribute('aria-label','Network delta '+k+' mm');input.style.width='100%';label.append(input);root.append(label);return input;});
 const delta=()=>readNetworkDelta(controls.map(c=>c.value));const withDelta=fn=>{try{return fn(delta());}catch(e){publish('error',e.message);}};
 root.append(button('Move both selected endpoints',()=>{
  const h=target.value===''?null:hits[Number(target.value)];if(!h){status.textContent='Choose a target endpoint first';return;}
  return withDelta(d=>run({type:'nodeEdit',routeId,commands:[{type:CommandTypes.ROUTE_NODE_MOVE,payload:{routeId,nodeId:sourceNode().id,...d}},{type:CommandTypes.ROUTE_NODE_MOVE,payload:{routeId:h.routeId,nodeId:h.nodeId,...d}}]}));
 }),button('Extend selected endpoint',async()=>{
  try{if(!live())throw Error('Model changed; reopen network editor');const d=delta(),before=engine.getState().model,result=await engine.executeAsync(createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId,fromNodeId:sourceNode().id,...d},{source:'network-endpoint-extension'}),{isCurrent:live});if(result&&engine.getState().model!==before){const warnings=engine.getState().diagnostics.networkWarnings||[];publish(warnings.length?'warning':'notice',warnings.join('; ')||'Pipe extended');onChange();}else if(root.isConnected)publish('warning','No pipe extension applied');}catch(e){publish('error',e.message);}
 }));
 root.append(button('Move selected branch (stretch selected span)',()=>withDelta(d=>run({type:'moveBranch',routeId,segmentId,nodeId:sourceNode().id,...d}))));
 root.append(button('Move connected routes',()=>withDelta(d=>run({type:'translate',routeId,...d}))),button('Copy connected routes',()=>withDelta(d=>run({type:'copyNetwork',routeId,...d}))));
 root.append(button('Split route at selected straight endpoint',()=>run({type:'splitRoute',routeId,nodeId:sourceNode().id,segmentId})));
 const rotationAxis=el('select'),rotationAngle=el('input'),customAxis=el('div');for(const axis of ['X','Y','Z','Custom XYZ'])rotationAxis.append(option(axis,axis));rotationAxis.value='Z';rotationAngle.type='number';rotationAngle.value='90';
 const axisFields=['X','Y','Z'].map(k=>{const label=el('label',k+' direction '),input=el('input');input.type='number';input.step='any';label.append(input);customAxis.append(label);return input;});customAxis.hidden=true;rotationAxis.onchange=()=>{customAxis.hidden=rotationAxis.value!=='Custom XYZ';};
 root.append(el('div','Rotate connected routes about selected endpoint'),rotationAxis,customAxis,rotationAngle,button('Rotate network',()=>{if(!customAxis.hidden&&axisFields.some(i=>i.value.trim()==='')){status.textContent='Enter all three axis direction components';return;}const axis=customAxis.hidden?rotationAxis.value:Object.fromEntries(axisFields.map((v,i)=>[['x','y','z'][i],Number(v.value)]));run({type:'rotateNetwork',routeId,pivot:sourceNode(),axis,angle:Number(rotationAngle.value)});}));
 const property=el('select'),custom=el('input'),value=el('input'),type=el('select'),overwrite=el('input');custom.placeholder='Custom field name';value.placeholder='Property value';overwrite.type='checkbox';
 for(const [k,l] of [['size','Pipe size'],['schedule','Schedule'],['pipingClass','Piping class'],['rating','Rating'],['material','Material'],['insulation','Insulation'],['insulationThickness','Insulation thickness'],['custom','Custom property']])property.append(option(k,l));
 for(const k of ['text','number','boolean'])type.append(option(k,k));
 custom.hidden=true;property.onchange=()=>{custom.hidden=property.value!=='custom';};
 const label=el('label','Replace component overrides ');label.append(overwrite);
 root.append(el('div','Bulk connected-route property'),property,custom,type,value,label,button('Apply to connected routes',()=>{
  const k=property.value==='custom'?custom.value.trim():property.value;
  let v=value.value;
  if(!k){status.textContent='Enter property name';return;}
  if(type.value==='number'){if(!v.trim()||!Number.isFinite(Number(v))){status.textContent='Enter a finite number';return;}v=Number(v);}
  if(type.value==='boolean'){if(!/^(true|false)$/i.test(v)){status.textContent='Enter true or false';return;}v=v.toLowerCase()==='true';}
  run({type:'bulkProperty',routeId,key:k,value:v,overwriteLocal:overwrite.checked});
 }),previewButton,cancelPreview,status);
 const propagate=el('input');propagate.type='checkbox';const propagationLabel=el('label','Replace conflicting local pipe sizes / dimensions ');propagationLabel.append(propagate);
 root.append(el('div','Propagate selected pipe size and actual dimensions (stops at fittings)'),propagationLabel,button('Propagate pipe specification',()=>run({type:'propagatePipeSpec',routeId,segmentId,overwriteLocal:propagate.checked})));
 const waypoints=el('div'),rows=[];root.append(el('div','Replace selected pipe span (absolute XYZ mm)'),waypoints);
 function addWaypoint(){const row=el('div'),inputs=['X','Y','Z'].map(k=>{const label=el('label',k+' '),v=el('input');v.type='number';v.step='any';v.style.width='100%';label.append(v);row.append(label);return v;});const record={row,inputs};rows.push(record);row.append(button('Remove waypoint',()=>{rows.splice(rows.indexOf(record),1);row.remove();}));waypoints.append(row);}
 root.append(button('Add waypoint',addWaypoint),button('Replace pipe span',async()=>{
  if(!rows.length||rows.some(r=>r.inputs.some(v=>v.value.trim()===''))){status.textContent='Enter XYZ for at least one waypoint';return;}
  try{if(!live())throw Error('Model changed; reopen network editor');const before=engine.getState().model,points=rows.map(r=>Object.fromEntries(r.inputs.map((v,i)=>[['x','y','z'][i],Number(v.value)])));if(points.some(p=>!Object.values(p).every(Number.isFinite)))throw Error('Enter finite waypoint XYZ');const result=await engine.executePrepared([createCommand(CommandTypes.ROUTE_REPLACE_SPAN,{routeId,segmentId,points})],{isCurrent:live});if(result&&engine.getState().model!==before){const warnings=engine.getState().diagnostics.networkWarnings||[];publish(warnings.length?'warning':'notice',warnings.join('; ')||'Pipe span replaced');onChange();}else if(root.isConnected)publish('warning','No span replacement applied');}catch(e){publish('error',e.message);}
 }));container.append(root);
}
