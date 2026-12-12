import {axisDirection,isTopologyEditTextControl} from './aa3-interaction-keys.js';
import {basisCurrent,captureBasis,constrainedDelta,makeNativeCommand,nudgeDelta,readNumber} from './three-edit-intent.js';
import {createThreeEditPreview} from './three-edit-preview.js';
import {attachNativeGizmo} from './three-edit-gizmo.js';
import {createSpatialSnapIndex} from '../../../core/geometry/cad-spatial-snap-index.js';
import {SPATIAL_SNAP_KINDS,spatialSnapFeatures} from '../../../core/geometry/cad-spatial-snap-features.js';
import {on,off} from '../../../core/event-bus.js';

const el=(doc,tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function attachThreeEditWorkspace({toolbar,stage,renderer,session,getMode,setMode,setView,undo,redo,save,refreshNative,getEngineeringSelection,editEngineering,showEngineeringInspector,authorRoute,insertEngineering,openCatalogue,autoBend,autoTee,deleteEngineering,status}){
  if(!toolbar||!stage)return ()=>{};
  const doc=toolbar.ownerDocument,trigger=el(doc,'button','3D Edit');trigger.type='button';trigger.id='hifi-btn-three-edit';trigger.setAttribute('aria-expanded','false');
  toolbar.append(trigger);
  const panel=el(doc,'section');panel.className='three-edit-workspace';panel.hidden=true;panel.setAttribute('aria-label','3D Edit workspace');
  const style=el(doc,'style');style.textContent=`
    .three-edit-open{--three-edit-width:clamp(210px,30%,320px)}
    #hifi-viewer-stage.three-edit-open>#hifi-viewer-canvas,#hifi-viewer-stage.three-edit-open>#hifi-stage-hud-overlay{right:var(--three-edit-width)}
    .three-edit-workspace{position:absolute;inset:0 0 0 auto;width:var(--three-edit-width);box-sizing:border-box;z-index:12;overflow:auto;padding:10px;border-left:1px solid var(--steel,#718096);background:var(--panel-bg,#18212c);color:var(--text-color,#e2e8f0);font-size:12px}
    .three-edit-resize{position:absolute;inset:0 auto 0 0;width:8px;cursor:ew-resize;touch-action:none}
    .three-edit-operations{display:flex;gap:4px;flex-wrap:wrap;margin:6px 0}
    .three-edit-operations button[aria-pressed=true]{outline:2px solid #3b82f6}
    .three-edit-workspace details{margin:6px 0;border-top:1px solid var(--steel,#64748b);padding-top:5px}
    .three-edit-workspace summary{cursor:pointer;font-weight:600}
    .three-edit-workspace label{max-width:100%;flex-wrap:wrap}
    @media(max-width:640px){.three-edit-open{--three-edit-width:min(48%,250px)}.three-edit-workspace{padding:6px}}
    .three-edit-workspace[hidden]{display:none}.three-edit-workspace button,.three-edit-workspace select,.three-edit-workspace input{font:inherit;margin:2px;padding:4px;max-width:100%;color:inherit;background:var(--input-bg,#273544);border:1px solid #64748b;border-radius:3px}
    .three-edit-workspace label{display:inline-flex;align-items:center;gap:3px}.three-edit-workspace input[type=number]{width:72px}.three-edit-workspace p{margin:5px 0;overflow-wrap:anywhere}.three-edit-workspace h3{margin:2px 0 6px;font-size:14px}
  `;stage.append(style,panel);
  const divider=el(doc,'div');divider.className='three-edit-resize';divider.setAttribute('role','separator');divider.setAttribute('aria-orientation','vertical');divider.tabIndex=0;divider.setAttribute('aria-label','Resize 3D Edit inspector');
  const resize=()=>requestAnimationFrame(()=>renderer.onResize());
  const setWidth=n=>{const w=Math.max(Math.min(200,stage.clientWidth*.4),Math.min(stage.clientWidth*.65,n));stage.style.setProperty('--three-edit-width',w+'px');divider.setAttribute('aria-valuenow',String(Math.round(w)));resize();};
  divider.addEventListener('pointerdown',ev=>{divider.setPointerCapture(ev.pointerId);ev.preventDefault();});divider.addEventListener('pointermove',ev=>{if(divider.hasPointerCapture(ev.pointerId))setWidth(stage.getBoundingClientRect().right-ev.clientX);});divider.addEventListener('keydown',ev=>{if(['ArrowLeft','ArrowRight'].includes(ev.key)){ev.preventDefault();setWidth(panel.clientWidth+(ev.key==='ArrowLeft'?16:-16));}});
  let opened=false,previousMode=null,prepared=null,unsubscribeSelection=null,busy=false,gizmoEnabled=false,snapIndex=null;
  const preview=createThreeEditPreview(renderer),heading=el(doc,'h3','3D Edit'),info=el(doc,'p'),message=el(doc,'p');message.setAttribute('role','status');
  const views=el(doc,'div'),native=el(doc,'div'),engineering=el(doc,'div'),actions=el(doc,'div');
  const button=(parent,label,fn)=>{const b=el(doc,'button',label);b.type='button';b.addEventListener('click',fn);parent.append(b);return b;};
  const select=(parent,label,values)=>{const w=el(doc,'label',label),s=el(doc,'select');for(const v of values){const o=el(doc,'option',v);o.value=v;s.append(o);}w.append(s);parent.append(w);return s;};
  const number=(parent,label,value='')=>{const w=el(doc,'label',label),i=el(doc,'input');i.type='number';i.step='any';i.value=value;i.setAttribute('aria-label',label);w.append(i);parent.append(w);return i;};
  function say(m,t='active'){message.textContent=m;status?.(m,t);}
  function safely(fn){return async()=>{try{await fn();}catch(e){say(e.message,'error');}};}
  function clearPreview(){prepared=null;preview.clear();}
  function sync(){
    if(!opened)return;
    const cad=session.hasDocument(),count=session.selectionManager?.getIds().length||0;
    native.hidden=!cad;engineering.hidden=cad;info.textContent=cad?count+' native entities selected · drawing units':(getEngineeringSelection()?.type||'Select engineering geometry')+' · engineering mm';
  }
  function listenSelection(){
    unsubscribeSelection?.();unsubscribeSelection=session.selectionManager?.subscribe(()=>{clearPreview();sync();gizmo.refresh();})||null;
  }
  function close(){
    if(!opened)return;opened=false;clearPreview();gizmo.hide();unsubscribeSelection?.();unsubscribeSelection=null;
    panel.hidden=true;stage.classList.remove('three-edit-open');resize();trigger.setAttribute('aria-expanded','false');if(previousMode)setMode(previousMode);previousMode=null;
  }
  function open(){
    if(opened){close();return;}
    previousMode=getMode();opened=true;panel.hidden=false;stage.classList.add('three-edit-open');resize();trigger.setAttribute('aria-expanded','true');
    setMode('3d');setView('iso-ne');listenSelection();sync();gizmo.refresh();say('Select geometry in the shared canvas. Middle mouse: orbit; right mouse: pan.');
  }
  trigger.addEventListener('click',open);
  button(views,'Close',close);
  for(const [label,preset] of [['ISO','iso-ne'],['Top','plan'],['Bottom','bottom'],['Front','front'],['Back','back'],['Left','left'],['Right','right']])button(views,label,()=>{setView(preset);gizmo.refresh();});
  button(views,'Fit',()=>{renderer.fitAll();gizmo.refresh();});
  const op=select(native,'Operation ',['move','copy','rotate','delete']);op.parentElement.hidden=true;
  const operationBar=el(doc,'div');operationBar.className='three-edit-operations';native.append(operationBar);const operationButtons={};
  for(const [kind,icon] of [['move','✥'],['copy','▣'],['rotate','↻'],['delete','⌫']]){const label=kind[0].toUpperCase()+kind.slice(1),b=button(operationBar,icon+' '+label,()=>{op.value=kind;op.dispatchEvent(new Event('input',{bubbles:true}));gizmo.refresh();});b.title=label+' selected geometry';b.setAttribute('aria-label',label+' operation');operationButtons[kind]=b;}
  const deltaRow=el(doc,'div'),rotationRow=el(doc,'div');native.append(deltaRow,rotationRow);
  const lock=select(deltaRow,'Lock ',['XYZ','X','Y','Z','XY','XZ','YZ']);
  const delta=Object.fromEntries(['x','y','z'].map(k=>[k,number(deltaRow,'Δ'+k.toUpperCase(),'0')]));
  const precision=el(doc,'details');precision.append(el(doc,'summary','Snap and precision'));deltaRow.append(precision);
  const grid=number(precision,'Grid (optional)');const increment=number(precision,'Nudge step');
  const objectSnap=number(precision,'Object snap aperture (px, optional)');
  const releaseSnap=number(precision,'Release aperture (px, optional)');
  const anchorMode=select(precision,'Gizmo anchor ',['Selection centre','First endpoint','Last endpoint','Insertion point']);
  const snapKind=select(precision,'Object features ',['All',...SPATIAL_SNAP_KINDS]);
  const axis=select(rotationRow,'Axis ',['X','Y','Z','Custom']);
  const customAxis=el(doc,'div');rotationRow.append(customAxis);const vector=Object.fromEntries(['x','y','z'].map(k=>[k,number(customAxis,'Axis '+k.toUpperCase())]));
  const pivot=Object.fromEntries(['x','y','z'].map(k=>[k,number(rotationRow,'Pivot '+k.toUpperCase())]));
  const angle=number(rotationRow,'Angle (deg)');
  function intent(){
    if(op.value==='rotate')return {kind:'rotate',pivot:Object.fromEntries(Object.entries(pivot).map(([k,i])=>[k,readNumber(i.value,'pivot '+k)])),axis:axis.value==='Custom'?Object.fromEntries(Object.entries(vector).map(([k,i])=>[k,readNumber(i.value,'axis '+k)])):axisDirection(axis.value),angle:readNumber(angle.value,'angle')};
    if(op.value==='delete')return {kind:'delete'};
    return {kind:op.value,delta:constrainedDelta(Object.fromEntries(Object.entries(delta).map(([k,i])=>[k,i.value])),lock.value,grid.value.trim()===''?null:grid.value)};
  }
  function updateOperation(){for(const [k,b] of Object.entries(operationButtons))b.setAttribute('aria-pressed',String(k===op.value));deltaRow.hidden=!['move','copy'].includes(op.value);rotationRow.hidden=op.value!=='rotate';customAxis.hidden=axis.value!=='Custom';}
  native.addEventListener('input',()=>{clearPreview();updateOperation();});updateOperation();
  function prepare(value){
    const basis=captureBasis(session),command=makeNativeCommand(basis.ids,value);
    command.validate(session.document);
    preview.show(session.renderModel,basis.ids,value);prepared={basis,command};
    say(value.kind==='delete'?'Delete selected source entities; Apply to confirm.':'Preview only — Apply to commit to DXF history.');
  }
  async function apply(){
    if(busy)return;
    if(!prepared)prepare(intent());
    const {basis,command}=prepared;
    if(!basisCurrent(session,basis)){clearPreview();throw Error('Document or selection changed; preview again');}
    // Execute synchronously against the exact preview revision, avoiding an asynchronous stale-selection window.
    busy=true;
    try{const result=session.executeCommand(command);clearPreview();refreshNative(result);sync();gizmo.refresh();say('Applied to original DXF document','ok');}
    finally{busy=false;}
  }
  function selectedAnchor(){const mode=anchorMode.value;if(mode==='Selection centre')return null;const id=session.selectionManager?.getIds()[0],e=session.getEntity(id);let rows=[];try{rows=spatialSnapFeatures(e);}catch{return null;}const kind=mode==='Insertion point'?'INSERT':'END',points=rows.filter(r=>r.kind===kind);const point=(mode==='Last endpoint'?points.at(-1):points[0])?.point;if(!point){say('Selected entity has no '+mode.toLowerCase()+'; choose a supported gizmo anchor. Using selection centre.');}return point??null;}
  function resolveSnap(d,drag){
    if(!objectSnap.value.trim())return null;
    const px=readNumber(objectSnap.value,'snap aperture'),releasePx=releaseSnap.value.trim()?readNumber(releaseSnap.value,'release aperture'):px;
    if(px<=0||releasePx<px)throw Error('Snap aperture must be positive; release must not be smaller');
    if(!snapIndex||snapIndex.document!==session.document||snapIndex.revision!==session.document.revision)snapIndex=createSpatialSnapIndex(session.document);
    const T=renderer.getThree(),camera=renderer._camera,rect=renderer._renderer.domElement.getBoundingClientRect(),p=drag.anchor.clone().add(d),forward=camera.getWorldDirection(new T.Vector3());
    const units=camera.isOrthographicCamera?Math.abs(camera.top-camera.bottom)/camera.zoom/rect.height:2*Math.max(1e-9,p.clone().sub(camera.position).dot(forward))*Math.tan(camera.getEffectiveFOV()*Math.PI/360)/rect.height;
    const project=q=>{const v=new T.Vector3(q.x,q.y,q.z).project(camera);return v.z>=-1&&v.z<=1?{x:(v.x+1)*rect.width/2,y:(1-v.y)*rect.height/2}:null;};
    const result=snapIndex.resolve({point:p,anchor:drag.anchor,lock:drag.mode,acquire:px*units,release:releasePx*units,activeId:drag.activeId,exclude:session.selectionManager.getIds(),kinds:snapKind.value==='All'?SPATIAL_SNAP_KINDS:[snapKind.value],project,maxPx:px});
    return {...result,delta:result.candidate?Object.fromEntries(['x','y','z'].map(k=>[k,result.candidate.point[k]-drag.anchor[k]])):null};
  }
  const gizmo=attachNativeGizmo({stage,renderer,session,getOperation:()=>op.value,getAnchor:()=>{if(op.value==='rotate'&&Object.values(pivot).every(i=>i.value.trim()!==''&&Number.isFinite(Number(i.value))))return Object.fromEntries(Object.entries(pivot).map(([k,i])=>[k,Number(i.value)]));return selectedAnchor();},onRotation:(a,degrees,centre)=>{try{axis.value=a;for(const k of Object.keys(pivot))pivot[k].value=String(centre[k]);angle.value=String(degrees);updateOperation();prepare(intent());}catch(e){say(e.message,'error');}},resolveSnap:(d,drag)=>{try{return resolveSnap(d,drag);}catch(e){say(e.message,'error');return null;}},isActive:()=>opened&&gizmoEnabled&&['move','rotate'].includes(op.value),onDelta:(d,mode,candidate)=>{try{lock.value=mode;const constrained=constrainedDelta(d,mode,candidate||grid.value.trim()===''?null:grid.value);for(const k of Object.keys(delta))delta[k].value=String(constrained[k]);prepare({kind:'move',delta:constrained});if(candidate)say('Snap '+candidate.kind+' · '+candidate.entityId+' — Apply to commit');}catch(e){say(e.message,'error');}},onCancel:()=>{clearPreview();say('Drag cancelled; native geometry retained');}});
  const gizmoToggle=button(deltaRow,'Move gizmo',()=>{gizmoEnabled=!gizmoEnabled;op.value='move';updateOperation();gizmoToggle.setAttribute('aria-pressed',String(gizmoEnabled));clearPreview();gizmo.refresh();});
  const rotateGizmo=button(rotationRow,'Rotate gizmo',()=>{gizmoEnabled=!gizmoEnabled;op.value='rotate';updateOperation();rotateGizmo.setAttribute('aria-pressed',String(gizmoEnabled));clearPreview();gizmo.refresh();});
  gizmoToggle.setAttribute('aria-pressed','false');
  op.addEventListener('change',()=>gizmo.refresh());anchorMode.addEventListener('change',()=>gizmo.refresh());
  button(native,'Edit selected geometry properties',()=>showEngineeringInspector());
  button(native,'Preview',safely(()=>prepare(intent())));button(native,'Apply',safely(apply));button(native,'Cancel preview',()=>{clearPreview();say('Preview cancelled');});
  button(engineering,'Edit connected endpoint XYZ',safely(()=>{const c=getEngineeringSelection();if(!c?.attributes?.ROUTE_ID||!c?.attributes?.SEGMENT_ID)throw Error('Select a connected pipe segment');editEngineering(c);}));
  button(engineering,'Properties / equipment',()=>showEngineeringInspector());
  button(engineering,'Start / continue pipe',()=>authorRoute());
  button(engineering,'Auto bend',safely(()=>autoBend()));
  button(engineering,'Auto tee',safely(()=>autoTee()));
  const family=select(engineering,'Component ',['VALVE','FLANGE','ELBOW','TEE','REDUCER','SUPPORT']);
  button(engineering,'Insert component',()=>insertEngineering(family.value));
  button(engineering,'Catalogue',()=>openCatalogue(family.value,'browse'));
  button(engineering,'Find selected in catalogue',()=>openCatalogue(getEngineeringSelection()?.type??family.value,'browse'));
  button(engineering,'Replace selected from catalogue',safely(()=>{const c=getEngineeringSelection();if(!c||!['ELBOW','VALVE','FLANGE','TEE','REDUCER','SUPPORT'].includes(c.type))throw Error('Select a fitting or support to replace');return openCatalogue(c.type,'replace');}));
  button(engineering,'Delete selected component',safely(()=>deleteEngineering()));
  button(actions,'Undo',safely(()=>{clearPreview();return undo();}));button(actions,'Redo',safely(()=>{clearPreview();return redo();}));button(actions,'Save DXF',safely(()=>save()));
  panel.append(divider,heading,views,info,native,engineering,actions,message);
  const unsub=session.subscribe(({reason})=>{if(!opened)return;clearPreview();snapIndex=null;if(reason==='load'||reason==='clear'){listenSelection();gizmo.refresh();}sync();});
  const onSelection=()=>sync();const onModel=()=>{if(opened&&getMode()!=='3d'){setMode('3d');setView('iso-ne');}sync();if(opened)gizmo.refresh();};on('component-selected',onSelection);on('model-loaded',onModel);
  const keyHandler=ev=>{
    if(!opened||ev.defaultPrevented||isTopologyEditTextControl(ev.target)||ev.ctrlKey||ev.metaKey||ev.altKey)return;
    if(ev.key==='Escape'&&prepared){ev.preventDefault();ev.stopImmediatePropagation();clearPreview();say('Preview cancelled');return;}
    if(!session.hasDocument()||!session.selectionManager?.getIds().length||increment.value.trim()===''||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown'].includes(ev.key))return;
    ev.preventDefault();ev.stopImmediatePropagation();
    safely(async()=>{const d=nudgeDelta(ev.key,increment.value);prepare({kind:'move',delta:constrainedDelta(d,lock.value,grid.value.trim()===''?null:grid.value)});await apply();})();
  };
  doc.addEventListener('keydown',keyHandler,true);
  const stop=e=>e.stopPropagation();for(const name of ['pointerdown','pointerup','click','wheel','keydown'])panel.addEventListener(name,stop);
  return ()=>{opened=false;clearPreview();gizmo.destroy();unsub();unsubscribeSelection?.();off('component-selected',onSelection);off('model-loaded',onModel);doc.removeEventListener('keydown',keyHandler,true);trigger.remove();panel.remove();style.remove();stage.classList.remove('three-edit-open');stage.style.removeProperty('--three-edit-width');resize();};
}
