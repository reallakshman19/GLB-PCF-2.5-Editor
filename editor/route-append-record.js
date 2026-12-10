import {inheritElevation} from './route-elevation.js';
import {appendTee} from './route-append-tee.js';
import {appendRouteCollections} from '../core/engineering/route-append-change.js';
import {routeDependencies} from '../core/engineering/route-dependencies.js';
import {trimSegmentEndpoint} from '../core/engineering/pipe-attachments.js';
import {physicalGeometryFields} from '../core/engineering/physical-dimensions.js';
import {createRouteNode,createRouteSegment} from './route-contract.js';
import {classifySegmentOrientation} from './route-metrics.js';
import {resolveTargetPoint,uid} from './route-engine-utils.js';
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),mag=p=>Math.hypot(p.x,p.y,p.z),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const xyz=p=>({x:p.x,y:p.y,z:p.z}),add=(a,b,k)=>({x:a.x+b.x*k,y:a.y+b.y*k,z:a.z+b.z*k});
const directions={EAST:{x:1,y:0,z:0},WEST:{x:-1,y:0,z:0},NORTH:{x:0,y:1,z:0},SOUTH:{x:0,y:-1,z:0},UP:{x:0,y:0,z:1},DOWN:{x:0,y:0,z:-1}};
function segmentProperties(route,prior,overrides){
 if(!overrides||!Object.keys(overrides).length)return prior?.properties;
 const old={...route.spec,...prior?.properties},next={...prior?.properties,...overrides};
 if(['size','schedule','odMm'].some(k=>Object.hasOwn(overrides,k)&&overrides[k]!==old[k])){
  for(const k of ['odMm','wallThicknessMm'])if(!Object.hasOwn(overrides,k))next[k]=null;
 }
 for(const [k,d] of [['material','materialDensityKgM3'],['insulation','insulationDensityKgM3']])if(Object.hasOwn(overrides,k)&&old[k]!==overrides[k]&&!Object.hasOwn(overrides,d))next[d]=null;
 return next;
}
export function appendRouteRecord(route,command,lookup=null){
 const p=command.payload,index=routeDependencies(route),get=lookup||((k,id)=>route[k]?.[(k==='nodes'?index.nodes:index.segments).get(id)]);
 const a=p.fromNodeId?get('nodes',p.fromNodeId):route.nodes.at(-1);
 if(!a)throw Error('Continuation node no longer exists');
 const target=resolveTargetPoint(route,p,a);
 if(![target.x,target.y,target.z].every(Number.isFinite)||mag(sub(target,a))<=1e-6)throw Error('Enter a finite nonzero pipe span');
 const b={...createRouteNode(p.nodeId||uid('node'),target.x,target.y,target.z),...target};
 const segment=createRouteSegment(p.segmentId||uid('segment'),a.id,b.id,p.kind||'PIPE',classifySegmentOrientation(a,b));
 if(index.nodes.has(b.id)||index.segments.has(segment.id))throw Error('Duplicate route record identity');
 const incident=index.incident.get(a.id)||[],incoming=incident.map(id=>get('segments',id)).filter(s=>s.to===a.id),prior=incoming.length===1?incoming[0]:null;
 const props=segmentProperties(route,prior,p.properties);if(props)segment.properties=props;
 const warnings=[];
 if(!p.bend&&!p.tee)return {route:appendRouteCollections(route,[b],[segment]),warnings};
 const next={...route,nodes:[...route.nodes,b],segments:[...route.segments,segment]};
 if(p.tee)return appendTee(route,next,p,{a,b,prior,props,index,get,incident});
 // Retain the requested fitting and actual corner when a physical trim is
 // unresolved. No geometry or dimensional defaults are substituted.
 next.engineering=(route.engineering||[]).slice();next.convertedBendNodes=[...new Set([...(route.convertedBendNodes||[]),a.id])];
 const id=p.bend.id||uid('elbow'),radius=Number(p.bend.radiusMm),old=prior&&get('nodes',prior.from),v=old&&sub(a,old),w=sub(b,a),l=v&&mag(v),r=mag(w);
 const u=l?add({x:0,y:0,z:0},v,1/l):null,dir=add({x:0,y:0,z:0},w,1/r),angle=u?Math.acos(Math.max(-1,Math.min(1,dot(u,dir)))):NaN,trim=radius*Math.tan(angle/2);
 const left={...route.spec,...prior?.properties},right={...route.spec,...props},dims=physicalGeometryFields(left),other=physicalGeometryFields(right);
 const source=p.bend.source,sourceFields=p.bend.catalogue?{subtype:source?.subtype??null,endType:source?.endType??null,odMm:source?.odMm??null,wallThicknessMm:source?.wallThicknessMm??null,weight:source?.weight??null,catalogueRecordId:source?.id??null,catalogueSource:source?.source??null,revision:source?.revision??null,datasetVersion:source?.datasetVersion??null,standard:source?.standard??null,catalogueFieldSources:source?.fieldSources??{},matchKey:source?.matchKey??null,provenance:source?'pipe-component-data':'manual'}:{};
 const record={id,type:'ELBOW',anchor:null,lastPoint:{...xyz(a),...(a.elevationBasis?{elevationBasis:a.elevationBasis}:{})},payload:{id,component:'ELBOW',routeId:route.id,...left,...dims,...sourceFields,radiusMm:p.bend.radiusMm??null,angle:Number.isFinite(angle)?angle*180/Math.PI:null,requestedAngle:p.bend.angle??null,requestedDirection:p.bend.direction||null}};
 const expected=directions[p.bend.direction],protectedCorner=(p.protectedPorts||[]).includes(a.id)||(index.byNode.get(a.id)||[]).length;
 let reason;
 if(p.bend.sourceWarning)reason=p.bend.sourceWarning;
 else if(!old||incident.length!==1||protectedCorner||a.fixed||a.locked||p.hasUnboundRouteComponents)reason='Corner has additional or unresolved constraints';
 else if(p.bend.catalogue&&(!source||!(source.odMm>0)||dims.odMm&&Math.abs(source.odMm-dims.odMm)>1e-6))reason='Source elbow outside diameter does not match the adjacent pipe';
 else if(!Number.isFinite(angle)||angle<=1e-6||angle>=Math.PI-1e-6||p.bend.angle!=null&&Math.abs(angle*180/Math.PI-Number(p.bend.angle))>1e-4||expected&&dot(expected,dir)<1-1e-8)reason='Requested elbow direction or angle differs from actual spans';
 else if(!(radius>0&&trim>1e-6&&trim<l-1e-6&&trim<r-1e-6))reason='Explicit elbow radius missing or tangent trim exceeds available pipe';
 else if(dims.odMm!==other.odMm||dims.wallThicknessMm!==other.wallThicknessMm||dims.odMm&&radius<=dims.odMm/2)reason='Pipe dimensions differ or bend radius is smaller than pipe radius';
 if(reason){record.warning=reason+'; original centerline retained';warnings.push(record.warning);}
 else{
  const ep1=add(a,u,-trim),ep2=add(a,dir,trim),n1=inheritElevation(createRouteNode(uid('node'),ep1.x,ep1.y,ep1.z),old,a),n2=inheritElevation(createRouteNode(uid('node'),ep2.x,ep2.y,ep2.z),a,b);
  trimSegmentEndpoint(next,index.segments.get(prior.id),n1,'to');trimSegmentEndpoint(next,next.segments.length-1,n2,'from');
  record.ports={runIn:n1.id,runOut:n2.id,center:a.id};record.payload.length=radius*angle;record.payload.centerToEnd=trim;
  // Preserve legacy UI continuation order while identity-based continuation
  // no longer depends on this array position.
  next.nodes=next.nodes.filter(n=>n.id!==b.id).concat(b);
 }
 next.engineering.push(record);return {route:next,warnings};
}
