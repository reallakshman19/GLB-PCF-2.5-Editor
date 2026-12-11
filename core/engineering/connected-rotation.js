import {rotatePipeRestraints} from './support-restraints.js';
import {transformPhysicalFields,rotateAttachmentProperties} from './physical-frame-transform.js';
import {resolvePipeAttachment,createAttachmentLookup} from './pipe-attachments.js';
import {fittingRefs,transformLegacyFitting} from './legacy-fitting-ports.js';
import {rotationTransform} from './network-rigid-transform.js';
import {connectedPortGraph,routeRecords} from './network-record-index.js';
import {routeDependencies} from './route-dependencies.js';
import {copyRouteNodes} from '../../editor/route-copy-on-write.js';
const key=(r,n)=>JSON.stringify([r,n]);
export function rotateConnectedNodes({command,originals,components,connections}){
 const root=routeRecords(originals).get(command.routeId),selected=new Set(command.nodeIds??root.nodes.map(n=>n.id)),{adj}=connectedPortGraph(originals,connections,components),warnings=[];
 const {point,vector}=rotationTransform(command.pivot,command.axis,Number(command.angle));
 const moved=new Set([...selected].filter(id=>routeDependencies(root).nodes.has(id)).map(id=>key(root.id,id))),queue=[...moved];
 for(let i=0;i<queue.length;i++)for(const n of adj.get(queue[i])||[])if(!moved.has(n)){moved.add(n);queue.push(n);}
 const byRoute=new Map();for(const k of moved){const [rid,nid]=JSON.parse(k);if(!byRoute.has(rid))byRoute.set(rid,new Set());byRoute.get(rid).add(nid);}
 const routes=[],full=new Set(),nodeSets=new Map();

 for(const r of originals){
  const ids=byRoute.get(r.id);if(!ids?.size)continue;nodeSets.set(r.id,ids);
  if(ids.size===r.nodes.length)full.add(r.id);
  const edited=copyRouteNodes(r,ids,point),deps=routeDependencies(r),lookup=createAttachmentLookup(r);
  const engineering=(r.engineering||[]).map(e=>{
   const s=r.segments[deps.segments.get(e.anchor?.segmentId)],ports=Object.values(e.ports||{});
   if(!(full.has(r.id)||(ports.length?ports.every(n=>ids.has(n)):s&&ids.has(s.from)&&ids.has(s.to))))return e;
   const out=structuredClone(e),physical=rotateAttachmentProperties(r,e,resolvePipeAttachment(r,e,lookup),vector);out.lastPoint=point(out.lastPoint);if(out.anchor?.offsetMm)out.anchor.offsetMm=vector(out.anchor.offsetMm);out.branchDirection=vector(out.branchDirection);if(out.restraints)out.restraints=rotatePipeRestraints(out.restraints,vector);transformPhysicalFields(out.payload,point,vector);if(Object.keys(physical).length)out.properties={...out.properties,...physical};return out;
  });
  routes.push(r.engineering?{...edited,engineering}:edited);
 }
 const updated=[];
 for(const c of components){
  const refs=fittingRefs(c);
  if(refs.length){if(refs.every(r=>moved.has(key(r.routeId,r.nodeId))))updated.push(transformLegacyFitting(c,point,vector));else if(refs.some(r=>moved.has(key(r.routeId,r.nodeId))))warnings.push('Unresolved rotated fitting: '+c.id);continue;}
  const routeId=c.attributes?.ROUTE_ID||c.metadata?.source?.routeId,source=c.metadata?.source;
  if(!nodeSets.has(routeId))continue;
  if(!full.has(routeId)&&!nodeSets.get(routeId).has(source?.nodeId)){warnings.push('Legacy inline component '+c.id+' retained; exact rotated attachment unavailable');continue;}
  const out=structuredClone(c);transformPhysicalFields(out.geometry,point,vector);transformPhysicalFields(out.metadata?.source,point,vector);if(out.metadata?.restraints)out.metadata.restraints=rotatePipeRestraints(out.metadata.restraints,vector);for(const k of ['circleCoord','squarePos'])if(out.metadata?.[k])out.metadata[k]=point(out.metadata[k]);updated.push(out);
 }
 return {kind:'network',routes,components:updated,connections,warnings};
}
