import {cataloguePipeRoutePayload,isPinnedCatalogueRow} from './catalogue-authoring.js';
import {resolveCatalogueClassRule} from './catalogue-class-rules.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const mag=p=>Math.hypot(p.x,p.y,p.z);
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
export function catalogueRouteCorners(points){
 if(!Array.isArray(points)||points.length<2||!points.every(finite))throw Error('Enter at least two finite XYZ points');
 const spans=points.slice(1).map((p,i)=>sub(p,points[i]));if(spans.some(p=>mag(p)<=1e-6))throw Error('Consecutive points must be distinct');
 return spans.slice(1).map((p,i)=>{const a=spans[i],angle=Math.acos(Math.max(-1,Math.min(1,dot(a,p)/(mag(a)*mag(p)))))*180/Math.PI;return {index:i+1,angle:Math.abs(angle-45)<1e-4?45:Math.abs(angle-90)<1e-4?90:angle};});
}
export function catalogueRouteClassWarnings(row,template,angle){
 if(!template)return [];const rule=resolveCatalogueClassRule(template.values,{component:row.component,size:row.size,branchSize:row.branchSize,angle});return [...rule.warnings,...Object.entries(rule.fields).filter(([k,v])=>String(row[k]??'').toUpperCase()!==v).map(([k,v])=>row.component+' '+k+' differs from class '+template.id+' ('+v+'); explicit source retained')];
}
// Both ends of every straight span compete for the same physical length.
export const compatibleElbow=(row,chosen,angle)=>isPinnedCatalogueRow(chosen,'ELBOW')&&chosen.angle===angle&&String(chosen.size).replace(/^DN\s*/i,'')===String(row.size).replace(/^DN\s*/i,'')&&chosen.centerToEnd>0&&chosen.odMm>0&&Math.abs(chosen.odMm-row.odMm)<1e-6&&!(chosen.wallThicknessMm>0&&row.wallThicknessMm>0&&Math.abs(chosen.wallThicknessMm-row.wallThicknessMm)>1e-6);
export function catalogueRouteTakeouts(row,points,elbows={}){
 const corners=catalogueRouteCorners(points),chosen=new Map(),conflicts=new Set(),warnings=[],spans=[];
 for(const c of corners){const elbow=elbows[c.angle];if(c.angle>1e-4&&compatibleElbow(row,elbow,c.angle))chosen.set(c.index,elbow);}
 for(let i=0;i<points.length-1;i++){
  const left=chosen.get(i),right=chosen.get(i+1),length=mag(sub(points[i+1],points[i])),required=(left?.centerToEnd??0)+(right?.centerToEnd??0),available=length-required;
  spans.push({index:i,length,required,available,leftRecord:left?.id??null,rightRecord:right?.id??null});
  if(required>0&&available<=1e-6){if(left)conflicts.add(i);if(right)conflicts.add(i+1);warnings.push('Span '+(i+1)+': '+length.toFixed(3)+' mm centreline cannot accommodate '+required.toFixed(3)+' mm source fitting takeout and a positive straight pipe; affected corners retained as centreline');}
 }
 return {corners,chosen,conflicts,warnings,spans};
}
export function catalogueRouteCommands(row,points,elbows={},template=null){
 const takeouts=catalogueRouteTakeouts(row,points,elbows),corners=takeouts.corners,initial=createCommand(CommandTypes.ROUTE_POLYLINE_CREATE,cataloguePipeRoutePayload(row,points[0],points[1]),{source:'catalogue-route'}),routeId=initial.id;
 initial.payload.routeId=routeId;if(template)initial.payload.catalogueClass=template;const commands=[initial],warnings=[...catalogueRouteClassWarnings(row,template),...takeouts.warnings];
 for(const c of corners){const chosen=elbows[c.angle],p={routeId,to:points[c.index+1]};
  if(c.angle>1e-4){
   const valid=takeouts.chosen.has(c.index)&&!takeouts.conflicts.has(c.index);
   const warning=valid?null:takeouts.conflicts.has(c.index)?'Corner '+c.index+': insufficient straight span for source fitting takeout; centreline retained':'Corner '+c.index+': no exact compatible elbow source for '+c.angle.toFixed(3)+' degrees; centreline retained';
   if(warning)warnings.push(warning);else warnings.push(...catalogueRouteClassWarnings(chosen,template,c.angle));
   p.bend={catalogue:true,source:valid?chosen:null,angle:c.angle,radiusMm:valid?chosen.centerToEnd/Math.tan(c.angle*Math.PI/360):null,sourceWarning:warning};
  }
  commands.push(createCommand(CommandTypes.ROUTE_SEGMENT_ADD,p,{source:'catalogue-route'}));
 }
 return {commands,warnings,routeId};
}
