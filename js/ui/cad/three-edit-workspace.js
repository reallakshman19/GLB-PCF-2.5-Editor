import {axisDirection,isTopologyEditTextControl} from './aa3-interaction-keys.js';
import {basisCurrent,captureBasis,constrainedDelta,makeNativeCommand,nudgeDelta,readNumber} from './three-edit-intent.js';
import {createThreeEditPreview} from './three-edit-preview.js';

const el=(doc,tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function attachThreeEditWorkspace({toolbar,stage,renderer,session,getMode,setMode,setView,undo,redo,save,refreshNative,getEngineeringSelection,editEngineering,showEngineeringInspector,status}){
  if(!toolbar||!stage)return ()=>{};
  const doc=toolbar.ownerDocument,trigger=el(doc,'button','3D Edit');trigger.type='button';trigger.id='hifi-btn-three-edit';trigger.setAttribute('aria-expanded','false');
  toolbar.append(trigger);
  const panel=el(doc,'section');panel.className='three-edit-workspace';panel.hidden=true;panel.setAttribute('aria-label','3D Edit workspace');
  const style=el(doc,'style');style.textContent=`
    .three-edit-workspace{position:absolute;top:48px;left:56px;z-index:12;max-width:min(300px,75%);max-height:75%;overflow:auto;padding:10px;border:1px solid #718096;border-radius:5px;background:var(--panel-bg,#18212c);color:var(--text-color,#e2e8f0);box-shadow:0 4px 16px #0005;font-size:12px}
    .three-edit-workspace[hidden]{display:none}.three-edit-workspace button,.three-edit-workspace select,.three-edit-workspace input{font:inherit;margin:2px;padding:4px;max-width:100%;color:inherit;background:var(--input-bg,#273544);border:1px solid #64748b;border-radius:3px}
    .three-edit-workspace label{display:inline-flex;align-items:center;gap:3px}.three-edit-workspace input[type=number]{width:72px}.three-edit-workspace p{margin:5px 0;overflow-wrap:anywhere}.three-edit-workspace h3{margin:2px 0 6px;font-size:14px}
  `;stage.append(style,panel);
  let opened=false,previousMode=null,prepared=null,unsubscribeSelection=null,busy=false;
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
    unsubscribeSelection?.();unsubscribeSelection=session.selectionManager?.subscribe(()=>{clearPreview();sync();})||null;
  }
  function close(){
    if(!opened)return;opened=false;clearPreview();unsubscribeSelection?.();unsubscribeSelection=null;
    panel.hidden=true;trigger.setAttribute('aria-expanded','false');if(previousMode)setMode(previousMode);previousMode=null;
  }
  function open(){
    if(opened){close();return;}
    previousMode=getMode();opened=true;panel.hidden=false;trigger.setAttribute('aria-expanded','true');
    setMode('3d');setView('iso-ne');listenSelection();sync();say('Select geometry in the shared canvas. Middle mouse: orbit; right mouse: pan.');
  }
  trigger.addEventListener('click',open);
  button(views,'Close',close);
  for(const [label,preset] of [['ISO','iso-ne'],['Top','plan'],['Bottom','bottom'],['Front','front'],['Back','back'],['Left','left'],['Right','right']])button(views,label,()=>setView(preset));
  button(views,'Fit',()=>renderer.fitAll());
  const op=select(native,'Operation ',['move','copy','rotate','delete']);
  const deltaRow=el(doc,'div'),rotationRow=el(doc,'div');native.append(deltaRow,rotationRow);
  const lock=select(deltaRow,'Lock ',['XYZ','X','Y','Z','XY','XZ','YZ']);
  const delta=Object.fromEntries(['x','y','z'].map(k=>[k,number(deltaRow,'Δ'+k.toUpperCase(),'0')]));
  const grid=number(deltaRow,'Grid (optional)');const increment=number(deltaRow,'Nudge step');
  const axis=select(rotationRow,'Axis ',['X','Y','Z']);
  const pivot=Object.fromEntries(['x','y','z'].map(k=>[k,number(rotationRow,'Pivot '+k.toUpperCase())]));
  const angle=number(rotationRow,'Angle (deg)');
  function intent(){
    if(op.value==='rotate')return {kind:'rotate',pivot:Object.fromEntries(Object.entries(pivot).map(([k,i])=>[k,readNumber(i.value,'pivot '+k)])),axis:axisDirection(axis.value),angle:readNumber(angle.value,'angle')};
    if(op.value==='delete')return {kind:'delete'};
    return {kind:op.value,delta:constrainedDelta(Object.fromEntries(Object.entries(delta).map(([k,i])=>[k,i.value])),lock.value,grid.value.trim()===''?null:grid.value)};
  }
  function updateOperation(){deltaRow.hidden=!['move','copy'].includes(op.value);rotationRow.hidden=op.value!=='rotate';}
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
    try{const result=session.executeCommand(command);clearPreview();refreshNative(result);sync();say('Applied to original DXF document','ok');}
    finally{busy=false;}
  }
  button(native,'Preview',safely(()=>prepare(intent())));button(native,'Apply',safely(apply));button(native,'Cancel preview',()=>{clearPreview();say('Preview cancelled');});
  button(engineering,'Edit connected endpoint XYZ',safely(()=>{if(!getEngineeringSelection())throw Error('Select a pipe segment');editEngineering(getEngineeringSelection());}));
  button(engineering,'Properties / catalogue / equipment',()=>showEngineeringInspector());
  button(actions,'Undo',safely(()=>{clearPreview();return undo();}));button(actions,'Redo',safely(()=>{clearPreview();return redo();}));button(actions,'Save DXF',safely(()=>save()));
  panel.append(heading,views,info,native,engineering,actions,message);
  const unsub=session.subscribe(({reason})=>{if(!opened)return;clearPreview();if(reason==='load'||reason==='clear')listenSelection();sync();});
  const keyHandler=ev=>{
    if(!opened||isTopologyEditTextControl(ev.target)||ev.ctrlKey||ev.metaKey||ev.altKey)return;
    if(ev.key==='Escape'&&prepared){ev.preventDefault();ev.stopImmediatePropagation();clearPreview();say('Preview cancelled');return;}
    if(!session.hasDocument()||!session.selectionManager?.getIds().length||increment.value.trim()===''||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown'].includes(ev.key))return;
    ev.preventDefault();ev.stopImmediatePropagation();
    safely(async()=>{const d=nudgeDelta(ev.key,increment.value);prepare({kind:'move',delta:constrainedDelta(d,lock.value,grid.value.trim()===''?null:grid.value)});await apply();})();
  };
  doc.addEventListener('keydown',keyHandler,true);
  const stop=e=>e.stopPropagation();for(const name of ['pointerdown','pointerup','click','wheel','keydown'])panel.addEventListener(name,stop);
  return ()=>{opened=false;clearPreview();unsub();unsubscribeSelection?.();doc.removeEventListener('keydown',keyHandler,true);trigger.remove();panel.remove();style.remove();};
}
