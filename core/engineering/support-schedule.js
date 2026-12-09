import {supportSolidAssembly} from '../../geometry/support-solid-assembly.js';
import {supportPrism,supportPrismProfile} from '../../geometry/support-polygon-prism.js';
import {supportAssembly,supportAssemblyProfile} from '../../geometry/support-assembly-kernel.js';
import {supportPlateProfile} from './support-plate.js';
import {resolveRestraint} from './support-restraints.js';
// Individual authored supports, including unresolved stations. Do not infer
// load, stiffness, gap, mass or restraint axes from the tag or display symbol.
export function supportScheduleRecord(c,{solidAssembly}={}){
 if(c.type!=='SUPPORT')return null;
 const a=c.attributes||{},g=c.geometry||{},m=c.metadata||{},p=g.origin,valid=p&&[p.x,p.y,p.z].every(Number.isFinite),anchor=m.attachment;
 const assembly=g.supportProfile==='BOX_ASSEMBLY'?supportAssemblyProfile(c):null,plate=g.supportProfile==='RECTANGULAR_PLATE'?supportPlateProfile(c):null;
 const prism=supportPrismProfile(c),solid=solidAssembly===undefined?supportSolidAssembly(c):solidAssembly,materials=assembly?supportAssembly(c):prism?supportPrism(c):solid;
 const physicalWarning=g.supportProfile&&!assembly&&!plate&&!prism&&!solid?'Authored support geometry unresolved; station and restraints retained':'';
 const restraints=(m.restraints||[]).map(r=>resolveRestraint(r,g.pipeAxis));
 const value=(k)=>a[k]===undefined||a[k]===null?'':a[k];
 return {id:c.id,tag:value('SUPPORT-NAME')||value('SUPPORT_NAME')||value('NAME'),routeId:value('ROUTE_ID'),pipeline:value('PIPELINE-REFERENCE'),type:value('SUPPORT-KIND')||value('SUBTYPE'),segmentId:anchor?.segmentId??'',fraction:anchor?.fraction??null,xMm:valid?p.x:null,yMm:valid?p.y:null,zMm:valid?p.z:null,isonote:value('ISONOTE'),physicalProfile:g.supportProfile||'',physicalParts:assembly?.boxes.length??solid?.parts??(plate||prism?1:null),materialBreakdown:materials?.materialBreakdown||[],ownershipCells:solid?.ownershipCells||[],conflictVolumeM3:materials?.conflictVolumeM3??null,unknownDensityVolumeM3:materials?.unknownDensityVolumeM3??null,restraints,warning:[...(m.warnings||[]),value('ENGINEERING-WARNING'),!anchor&&!m.portRefs?.support?'No authored pipe station':'',physicalWarning,...(materials?.materialWarnings||[]),...restraints.map(r=>r.directionWarning)].filter(Boolean).join('; ')};
}
export const SUPPORT_COLUMNS=[['id','ID'],['tag','Tag'],['routeId','Route'],['pipeline','Pipeline'],['type','Support type'],['segmentId','Host segment'],['fraction','Station fraction'],['xMm','X (mm)'],['yMm','Y (mm)'],['zMm','Z / elevation (mm)'],['isonote','ISONOTE'],['physicalProfile','Physical profile'],['physicalParts','Authored parts'],['materialBreakdown','Part material / density / volume / mass'],['ownershipCells','Part ownership / volume / mass'],['conflictVolumeM3','Conflicting overlap (m³)'],['unknownDensityVolumeM3','Unknown density volume (m³)'],['restraints','Restraints'],['warning','Warning']];
export function supportCell(row,k){if(k==='ownershipCells')return (row.ownershipCells||[]).map(v=>v.partIds.join(' + ')+' / '+v.volumeM3+' m³ / '+(v.conflict?'conflicting material':v.massKg===null?'unknown mass':v.massKg+' kg')).join('; ');if(k==='materialBreakdown')return (row.materialBreakdown||[]).map(v=>[v.material||'Unspecified',v.densityKgM3??'unknown density',v.volumeM3+' m³',v.massKg===null?'unknown mass':v.massKg+' kg'].join(' / ')).join('; ');if(k==='restraints')return row.restraints.map(r=>[r.kind,r.frame,r.direction,r.unilateral?'one-way':'',r.gap==null?'':'gap='+r.gap,r.stiffness==null?'':'stiffness='+r.stiffness,r.load==null?'':'load='+r.load,r.resolvedAxis?'XYZ='+[r.resolvedAxis.x,r.resolvedAxis.y,r.resolvedAxis.z].map(v=>Number(v.toFixed(6))).join(','):r.directionWarning].filter(Boolean).join(' / ')).join('; ');return row[k]??'';}
