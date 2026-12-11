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
export function catalogueRouteCommands(row,points,elbows={},template=null){
 const corners=catalogueRouteCorners(points),initial=createCommand(CommandTypes.ROUTE_POLYLINE_CREATE,cataloguePipeRoutePayload(row,points[0],points[1]),{source:'catalogue-route'}),routeId=initial.id;
 initial.payload.routeId=routeId;if(template)initial.payload.catalogueClass=template;const commands=[initial],warnings=catalogueRouteClassWarnings(row,template);
 for(const c of corners){const chosen=elbows[c.angle],p={routeId,to:points[c.index+1]};
  if(c.angle>1e-4){
   const valid=isPinnedCatalogueRow(chosen,'ELBOW')&&chosen.angle===c.angle&&chosen.size===row.size&&chosen.centerToEnd>0&&chosen.odMm>0&&Math.abs(chosen.odMm-row.odMm)<1e-6&&!(chosen.wallThicknessMm>0&&row.wallThicknessMm>0&&Math.abs(chosen.wallThicknessMm-row.wallThicknessMm)>1e-6);
   const warning=valid?null:'Corner '+c.index+': no exact compatible elbow source for '+c.angle.toFixed(3)+' degrees; centreline retained';
   if(warning)warnings.push(warning);else warnings.push(...catalogueRouteClassWarnings(chosen,template,c.angle));
   p.bend={catalogue:true,source:valid?chosen:null,angle:c.angle,radiusMm:valid?chosen.centerToEnd/Math.tan(c.angle*Math.PI/360):null,sourceWarning:warning};
  }
  commands.push(createCommand(CommandTypes.ROUTE_SEGMENT_ADD,p,{source:'catalogue-route'}));
 }
 return {commands,warnings,routeId};
}
