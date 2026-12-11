// A nozzle is an authored fixed terminal, not a guessed pipe endpoint.
// The two explicit points describe the physical neck root and open face.
import {deriveRadialEquipmentJoint} from './equipment-joint-projection.js';
import {radialShellJoint} from './radial-shell-joint.js';
import {routeNode,routeDependencies} from './route-dependencies.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const delta=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const unit=p=>{const l=Math.hypot(p.x,p.y,p.z);if(!(l>1e-6))throw Error('Nozzle root and face must be distinct');return {x:p.x/l,y:p.y/l,z:p.z/l};};
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
export function createAuthoredNozzle({id,equipment,tag,root,face,odMm,wallThicknessMm=null,size=null,shell=null,attachmentMode='radial'}){
 const inclined=shell&&attachmentMode==='inclined';
 const joint=shell&&!inclined?radialShellJoint(shell,face,odMm):inclined?{shellId:shell.id,geometryStatus:'AUTHORED_AXIS',warnings:[]}:null;
 if(joint){equipment=shell.attributes?.['EQUIPMENT-ID'];if(!inclined)root=joint.root;}
 if(!id||!String(equipment??'').trim()||!String(tag??'').trim()||!finite(root)||!finite(face)||root.elevationBasis==='UNRESOLVED'||face.elevationBasis==='UNRESOLVED')throw Error('Enter equipment ID, nozzle tag and both authored XYZ points');
 unit(delta(face,root));
 if(!(Number.isFinite(odMm)&&odMm>0)||wallThicknessMm!==null&&!(Number.isFinite(wallThicknessMm)&&wallThicknessMm>0&&wallThicknessMm<odMm/2))throw Error('Enter actual OD and a valid wall, or leave wall unresolved');
 const record={id,type:'NOZZLE',label:String(tag).trim(),fixed:true,geometry:{origin:{...face},ep1:{...root},ep2:{...face},odMm,wallThicknessMm},attributes:{'EQUIPMENT-ID':String(equipment).trim(),'NOZZLE-TAG':String(tag).trim(),...(size?{SIZE:String(size)}:{})},metadata:{nozzleDefinition:'face-axis-v1',source:{kind:'user-authored-nozzle'},...(joint?{shellJoint:joint}:{})},...(joint?{warnings:joint.warnings}:{})};
 if(inclined&&!deriveRadialEquipmentJoint(shell,record))record.warnings=['Inclined physical opening unresolved: root, wall, axial footprint or axis; authored nozzle retained.'];
 return record;
}
export function authoredNozzleFrame(component,{allowBound=false}={}){
 const g=component?.geometry;
 if(component?.type!=='NOZZLE'||component.metadata?.nozzleDefinition!=='face-axis-v1'||component.fixed!==true||!finite(g?.ep1)||!finite(g?.ep2)||!finite(g?.origin)||Math.hypot(...Object.values(delta(g.origin,g.ep2)))>1e-6||g.ep1.elevationBasis==='UNRESOLVED'||g.ep2.elevationBasis==='UNRESOLVED'||!(Number.isFinite(g.odMm)&&g.odMm>0))throw Error('Select a nozzle with explicit fixed face, neck axis and OD');
 if(g.wallThicknessMm!=null&&!(Number.isFinite(g.wallThicknessMm)&&g.wallThicknessMm>0&&g.wallThicknessMm<g.odMm/2))throw Error('Invalid authored nozzle wall');
 if(!allowBound&&Object.keys(component.metadata.portRefs||{}).length)throw Error('Nozzle already connected');
 return {component,p:g.ep2,axis:unit(delta(g.ep2,g.ep1)),spec:{size:component.attributes?.SIZE??null,odMm:g.odMm,wallThicknessMm:g.wallThicknessMm??null}};
}
export function bindAuthoredNozzle(component,ref){authoredNozzleFrame(component);return {...component,metadata:{...component.metadata,portRefs:{EP2:{...ref}}}};}
export function nozzleBindingWarning(component,route){
 const ref=component.metadata?.portRefs?.EP2;if(!ref)return null;
 try{
  const frame=authoredNozzleFrame(component,{allowBound:true});
  const p=route&&routeNode(route,ref.nodeId),d=route&&routeDependencies(route),ids=d?.incident.get(ref.nodeId)||[];
  if(!p||p.elevationBasis==='UNRESOLVED'||Math.hypot(...Object.values(delta(p,frame.p)))>1e-6||ids.length!==1)return 'Fixed nozzle face or unique pipe endpoint changed: '+component.id;
  const s=route.segments[d.segments.get(ids[0])],q=routeNode(route,s.from===p.id?s.to:s.from,d),spec=effectivePipeSpecification(route,s);
  if(!q||s.kind&&s.kind!=='PIPE'||dot(unit(delta(q,p)),frame.axis)<1-1e-8)return 'Fixed nozzle approach axis changed: '+component.id;
  if(!(spec.odMm>0)||Math.abs(spec.odMm-frame.spec.odMm)>1e-6||spec.wallThicknessMm!=null&&frame.spec.wallThicknessMm!=null&&Math.abs(spec.wallThicknessMm-frame.spec.wallThicknessMm)>1e-6)return 'Fixed nozzle pipe dimensions changed: '+component.id;
  return null;
 }catch(e){return e.message;}
}

// Open cylindrical shell only: the ends are axis stations, not inferred heads.
export function createAuthoredEquipmentShell({id,equipment,start,end,odMm,wallThicknessMm=null}){
 if(!id||!String(equipment??'').trim()||!finite(start)||!finite(end)||start.elevationBasis==='UNRESOLVED'||end.elevationBasis==='UNRESOLVED')throw Error('Enter equipment ID and both authored shell axis points');
 unit(delta(end,start));
 if(!(Number.isFinite(odMm)&&odMm>0)||wallThicknessMm!==null&&!(Number.isFinite(wallThicknessMm)&&wallThicknessMm>0&&wallThicknessMm<odMm/2))throw Error('Enter actual shell OD and valid wall, or leave wall unresolved');
 return {id,type:'EQUIPMENT-SHELL',label:String(equipment).trim(),fixed:true,geometry:{origin:{x:(start.x+end.x)/2,y:(start.y+end.y)/2,z:(start.z+end.z)/2},ep1:{...start},ep2:{...end},odMm,wallThicknessMm},attributes:{'EQUIPMENT-ID':String(equipment).trim(),'EQUIPMENT-PROFILE':'OPEN-CYLINDRICAL-SHELL'},metadata:{source:{kind:'user-authored-equipment-shell'},warnings:['Open cylindrical shell only; heads, penetrations and nozzle-to-shell joints are not inferred']}};
}
