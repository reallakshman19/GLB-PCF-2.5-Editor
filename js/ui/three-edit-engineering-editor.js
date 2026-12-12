import {attachNativeGizmo} from './cad/three-edit-gizmo.js';
import {openViewportEndpointEditor} from './viewport-endpoint-editor.js';
import {toThree,SCALE} from '../../geometry/pipe-geometry.js';
import {physicalTerminalPreview} from './designer-terminal-preview.js';
import {routeModelToComponents} from '../../editor/route-engine-utils.js';
import {buildMesh} from '../../domains/piping/geometry-builder.js';
// Map WCS X/Y/Z to the existing piping renderer basis; coordinates remain mm
// in the route engine, and only the temporary overlay is in render units.
const basis={X:{x:0,y:0,z:1},Y:{x:1,y:0,z:0},Z:{x:0,y:1,z:0}};
export function createIndependentEngineeringEditor({host,stage,renderer,getEngine,getSelected,active,status,onChange}){
 let form=null,selected=null,model=null,ghost=null;
 function clearGhost(){if(!ghost)return;renderer.removeOverlayGroup(ghost);renderer._disposeObjectTree(ghost);ghost=null;renderer.renderNow();}
 function draft(p){clearGhost();const anchor=form?.getAnchor?.();if(!anchor||!p||Math.hypot(p.x-anchor.x,p.y-anchor.y,p.z-anchor.z)<1e-9)return;const T=renderer.getThree(),g=new T.BufferGeometry().setFromPoints([toThree(anchor),toThree(p)]);ghost=new T.Line(g,new T.LineBasicMaterial({color:0x67e8f9,depthTest:false}));ghost.renderOrder=1001;ghost.raycast=()=>{};renderer.addOverlayGroup(ghost);renderer.renderNow();}
 function preparedPreview(before,result,routeId){clearGhost();const rows=physicalTerminalPreview(before,result,routeId);if(!rows.length)return;const T=renderer.getThree();ghost=new T.Group();ghost.name='three-edit-prepared-network-preview';ghost.userData.changedRows=rows.length;for(const kind of ['pipe','fitting']){const pts=rows.filter(r=>r.kind===kind).flatMap(r=>r.points.map(toThree));if(!pts.length)continue;const line=new T.LineSegments(new T.BufferGeometry().setFromPoints(pts),new T.LineBasicMaterial({color:kind==='pipe'?0x67e8f9:0xf59e0b,depthTest:false}));line.renderOrder=1001;line.raycast=()=>{};ghost.add(line);}
 // The envelope uses the prepared source OD; unknown OD stays a chord.
 const changed=new Set(rows.filter(r=>r.kind==='pipe').map(r=>JSON.stringify([r.routeId,r.componentId])));let envelopes=0;
 for(const c of routeModelToComponents(result.routes||[])){if(c.type!=='PIPE'||!changed.has(JSON.stringify([c.attributes?.ROUTE_ID,c.attributes?.SEGMENT_ID])))continue;const g=c.geometry,od=g.odMm;if(!Number.isFinite(od)||od<=0||!g.ep1||!g.ep2)continue;const a=toThree(g.ep1),b=toThree(g.ep2),d=b.clone().sub(a),length=d.length();if(!(length>0))continue;const mesh=new T.Mesh(new T.CylinderGeometry(od*SCALE/2,od*SCALE/2,length,16,1,true),new T.MeshBasicMaterial({color:0x67e8f9,transparent:true,opacity:.28,depthWrite:false,side:T.DoubleSide}));mesh.position.copy(a).add(b).multiplyScalar(.5);mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),d.normalize());mesh.raycast=()=>{};ghost.add(mesh);envelopes++;}ghost.userData.sourceOdEnvelopes=envelopes;
 // Reuse physical-wall geometry only; unresolved fitting bodies remain chords.
 const changedFittings=new Set(rows.filter(r=>r.kind==='fitting').map(r=>JSON.stringify([r.routeId,r.componentId])));let physical=0;
 for(const c of routeModelToComponents(result.routes||[])){if(!changedFittings.has(JSON.stringify([c.attributes?.ROUTE_ID,c.attributes?.ENGINEERING_ATTACHMENT_ID])))continue;const mesh=buildMesh(c,renderer._theme,{visualProfile:'3d'});if(!mesh)continue;let exact=false;mesh.traverse(n=>{if(n.geometry?.userData?.physicalWall===true)exact=true;});if(!exact){renderer._disposeObjectTree(mesh);continue;}mesh.traverse(n=>{if(n.material){for(const m of Array.isArray(n.material)?n.material:[n.material]){m.transparent=true;m.opacity=.35;m.depthWrite=false;m.color?.set(0xf59e0b);}}n.raycast=()=>{};});ghost.add(mesh);physical++;}ghost.userData.physicalFittings=physical;renderer.addOverlayGroup(ghost);renderer.renderNow();}
 const session={get document(){return getEngine()?.getState().model;},hasDocument:()=>Boolean(form?.isLive?.()),selectionManager:{getIds:()=>selected?[selected.id]:[]}};
 const gizmo=attachNativeGizmo({stage,renderer,session,axisBasis:basis,cadOnly:false,isActive:()=>active()&&Boolean(form?.isLive?.()),getAnchor:()=>form?.getAnchor?.()?toThree(form.getAnchor()):null,onDelta:d=>{const a=form?.getAnchor?.();if(a)form.setPoint({x:a.x+d.z/SCALE,y:a.y+d.x/SCALE,z:a.z+d.y/SCALE});},onCancel:()=>{if(form?.getAnchor?.())form.setPoint(form.getAnchor());}});
 function close(){clearGhost();form?.();form=null;selected=null;model=null;gizmo.hide();}
 function open(c){close();const e=getEngine();selected=c;model=e.getState().model;form=openViewportEndpointEditor(host,c,e,{isCurrent:()=>active()&&getSelected()?.id===c.id&&e.getState().model===model,onStatus:status,onChange:()=>{close();onChange?.();},onEndpointChange:()=>queueMicrotask(()=>gizmo.refresh()),onDraftChange:draft,onPreparedPreview:preparedPreview,onClose:close});gizmo.refresh();return close;}
 return {open,previewNetwork:preparedPreview,clearNetworkPreview:clearGhost,refresh(){if(form&&!form.isLive?.())close();else gizmo.refresh();},destroy(){close();gizmo.destroy();}};
}
