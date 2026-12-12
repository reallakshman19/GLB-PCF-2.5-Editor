// Catalogue-backed physical rerouting of one selected span. Preview and
// commit use the same route transaction; no alternate geometry authority.
import {catalogueRouteTakeouts} from '../core/engineering/catalogue-route-plan.js';
import {catalogueOccurrencePayload} from '../core/engineering/catalogue-authoring.js';
import {circularBend} from '../core/engineering/circular-bend.js';
import {physicalGeometryFields} from '../core/engineering/physical-dimensions.js';
import {trimSegmentEndpoint} from '../core/engineering/pipe-attachments.js';
import {createRouteNode} from './route-contract.js';
export function reroutePipeDimensions(route,segment){
 const values={...route.spec,...segment.properties,custom:{...route.spec?.custom,...segment.properties?.custom}};
 return {...physicalGeometryFields(values),size:String(values.size??'').replace(/^DN\s*/i,'')};
}
export function materializeRerouteElbows(route,oldSpan,chain,segments,elbows,identity){
 const spec=reroutePipeDimensions(route,oldSpan),plan=catalogueRouteTakeouts(spec,chain,elbows),warnings=[...plan.warnings],converted=new Set(route.convertedBendNodes||[]),terminal=route.nodes.at(-1);
 const positions=new Map(route.segments.map((s,i)=>[s.id,i]));
 for(const corner of plan.corners){
  const i=corner.index,center=chain[i];if(corner.angle<=1e-4)continue;
  const row=plan.chosen.get(i);
  if(!row||plan.conflicts.has(i)){warnings.push('Corner '+i+': '+(plan.conflicts.has(i)?'insufficient source fitting takeout':'no selected compatible catalogue elbow')+'; centerline retained');continue;}
  const bend=circularBend(chain[i-1],center,chain[i+1],{centerToEnd:row.centerToEnd,expectedAngle:row.angle,odMm:row.odMm});
  if(bend.warning){warnings.push('Corner '+i+': '+bend.warning+'; centerline retained');continue;}
  const inNode=createRouteNode(identity('elbow-in',i),bend.ep1.x,bend.ep1.y,bend.ep1.z),outNode=createRouteNode(identity('elbow-out',i),bend.ep2.x,bend.ep2.y,bend.ep2.z),id=identity('elbow',i);
  trimSegmentEndpoint(route,positions.get(segments[i-1].id),inNode,'to');
  trimSegmentEndpoint(route,positions.get(segments[i].id),outNode,'from');
  const payload={...catalogueOccurrencePayload(row),id,component:'ELBOW',routeId:route.id,radiusMm:bend.radiusMm,angle:bend.angle,centerToEnd:bend.centerToEnd,length:bend.arcLengthMm,odMm:row.odMm,wallThicknessMm:row.wallThicknessMm>0?row.wallThicknessMm:null};
  const record={id,type:'ELBOW',anchor:null,lastPoint:{x:center.x,y:center.y,z:center.z},ports:{runIn:inNode.id,runOut:outNode.id,center:center.id},payload};
  if(!(row.wallThicknessMm>0)){record.warning='Selected catalogue elbow has no physical wall dimension; review wall before fabrication';warnings.push(record.warning);}
  route.engineering.push(record);converted.add(center.id);
 }
 route.convertedBendNodes=[...converted];if(terminal)route.nodes=route.nodes.filter(n=>n.id!==terminal.id).concat(terminal);
 for(const e of route.engineering)if(!e.anchor&&e.warning&&e.warning.includes('outside trimmed pipe'))warnings.push(e.id+': '+e.warning);
 return warnings;
}
