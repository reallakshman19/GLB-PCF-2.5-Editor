import {rigidTangentNeighbour,routeTangentFitting} from './rigid-tangent-neighbour.js';
import {preparePrescribedSpanEdit} from './connected-span-edit.js';
import {connectionRecords,componentRecords} from './network-record-index.js';
import {createEndpointLinkIndex,endpointLinkClosure} from './endpoint-link-index.js';
import {circularBend} from './circular-bend.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
import {fittingRefs} from './legacy-fitting-ports.js';
const eps=1e-6,dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z),protectedItem=e=>e?.fixed||e?.locked||e?.payload?.fixed||e?.payload?.locked;
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite)&&p.elevationBasis!=='UNRESOLVED';
export function boundElbowRouteScope(component,connections=[],components=[]){
 const ids=new Set(fittingRefs(component||{}).map(r=>r.routeId)),queue=[...ids],links=connectionRecords(connections),bound=componentRecords(components).bound;
 const visit=id=>{if(id&&!ids.has(id)){ids.add(id);queue.push(id);}};for(let i=0;i<queue.length;i++){const id=queue[i];for(const l of links.get(id)||[]){visit(l.a.routeId);visit(l.b.routeId);}for(const c of bound.get(id)||[])for(const r of fittingRefs(c))visit(r.routeId);}return ids;
}
export function editBoundElbow(model,{id,routeId,radiusMm}){
 const component=(model.components||[]).find(c=>c.id===id),refs=component?.metadata?.portRefs||{},roles=['ep1','ep2','center'];
 if(component?.type!=='ELBOW'||protectedItem(component)||refs.center?.routeId!==routeId||!roles.every(k=>refs[k]?.routeId&&refs[k]?.nodeId)||Object.keys(refs).length!==3)throw Error('Select a resolved bound elbow with explicit route ports');
 if(!(Number.isFinite(radiusMm)&&radiusMm>0))throw Error('Enter positive physical elbow radius');
 const key=r=>JSON.stringify([r.routeId,r.nodeId]),routesById=new Map((model.routes||[]).map(r=>[r.id,r]));
 const ports=roles.map(role=>{const ref=refs[role],route=routesById.get(ref.routeId),d=route&&routeDependencies(route);return {ref,route,d,node:route&&routeNode(route,ref.nodeId,d)};});
 const [inlet,outlet,center]=ports,[a,b,c]=ports.map(p=>p.node);
 if(![a,b,c].every(finite)||new Set(ports.map(p=>key(p.ref))).size!==3||[a,b].some(protectedItem))throw Error('Elbow ports unresolved or protected');
 if(![component.geometry?.ep1,component.geometry?.ep2,component.geometry?.cp].every(finite)||dist(a,component.geometry.ep1)>eps||dist(b,component.geometry.ep2)>eps||dist(c,component.geometry.cp)>eps)throw Error('Elbow geometry and authored port references differ');
 const links=createEndpointLinkIndex(model.connections||[]),groups=ports.map(p=>[...endpointLinkClosure(links,key(p.ref))].map(k=>{const [rid,nid]=JSON.parse(k),route=routesById.get(rid),d=route&&routeDependencies(route);return {ref:{routeId:rid,nodeId:nid},route,d,node:route&&routeNode(route,nid,d)};}));
 for(const [i,group] of groups.entries())if(group.some(p=>!finite(p.node)||dist(p.node,ports[i].node)>eps||i!==2&&protectedItem(p.node)))throw Error('Unresolved, separated or protected linked elbow port');
 const all=groups.flat(),affected=new Set(all.map(p=>key(p.ref)));if(affected.size!==all.length)throw Error('Linked elbow ports overlap');
 const od=component.geometry.odMm,wall=component.geometry.wallThicknessMm,others=(model.components||[]).filter(e=>e!==component);
 if(!(od>0&&wall>0&&wall<od/2))throw Error('Explicit elbow OD/wall required');
 const compatible=spec=>spec.odMm>0&&spec.wallThicknessMm>0&&Math.abs(spec.odMm-od)<=eps&&Math.abs(spec.wallThicknessMm-wall)<=eps;
 const adjacent=(group,port)=>{
  const ids=new Set(group.map(p=>key(p.ref))),found=[];
  for(const {route,d,node} of group)for(const sid of d.incident.get(node.id)||[]){const s=route.segments[d.segments.get(sid)];if(!s||s.kind&&s.kind!=='PIPE'||protectedItem(s))throw Error('Protected or non-pipe elbow neighbour');const far=routeNode(route,s.from===node.id?s.to:s.from,d);if(!finite(far)||affected.has(key({routeId:route.id,nodeId:far.id})))throw Error('Unresolved elbow neighbour');if(!compatible(effectivePipeSpecification(route,s)))throw Error('Elbow and adjoining pipe OD/wall must be explicitly compatible');found.push({far,rigid:false});}
  const routeMembers=new Map();for(const {route,node} of group)for(const e of route.engineering||[]){const hits=Object.entries(e.ports||{}).filter(([,n])=>n===node.id);if(!hits.length)continue;const id=JSON.stringify([route.id,e.id]);if(!routeMembers.has(id))routeMembers.set(id,{route,e,roles:new Set()});for(const [role] of hits)routeMembers.get(id).roles.add(role);}
  for(const {route,e,roles} of routeMembers.values()){if(roles.size!==1)throw Error('Linked attachment shares multiple elbow tangent identities');const role={runIn:'ep1',runOut:'ep2',branch:'bp'}[[...roles][0]];if(!role)throw Error('Attachment reference is not a physical tangent');found.push(rigidTangentNeighbour(routeTangentFitting(route,e),role,port,c,routesById,compatible));}
  for(const fitting of others){const refs=fitting.metadata?.portRefs||{},entries=Object.entries(refs),hits=entries.filter(([,r])=>ids.has(key(r)));if(!hits.length)continue;
   if(hits.length!==1)throw Error('Linked fitting shares multiple elbow tangent identities');
   found.push(rigidTangentNeighbour(fitting,hits[0][0],port,c,routesById,compatible));
  }
  return found.length===1?found[0]:null;
 };
 const left=adjacent(groups[0],a),right=adjacent(groups[1],b);if(!left||!right)throw Error('Elbow requires exactly one physical pipe or compatible straight fitting per tangent');
 if(groups[2].some(p=>(p.d.incident.get(p.node.id)||[]).length||(p.route.engineering||[]).some(e=>Object.values(e.ports||{}).includes(p.node.id)))||others.some(e=>fittingRefs(e).some(r=>groups[2].some(p=>key(p.ref)===key(r)))))throw Error('Linked elbow corner is not a physical tangent');
 const old=circularBend(left.far,c,right.far,{centerToEnd:dist(a,c),odMm:od});
 if(old.warning||dist(old.ep1,a)>eps||dist(old.ep2,b)>eps)throw Error('Existing elbow tangent geometry is inconsistent');
 // Use the existing bend kernel on the proven approach directions; actual physical spans are checked by the shared constrained solver.
 const extend=(side)=>{if(!side.rigid)return side.far;const l=dist(side.far,c),k=Math.max(1,(radiusMm*Math.tan(old.angle*Math.PI/360)+1)/l);return {x:c.x+(side.far.x-c.x)*k,y:c.y+(side.far.y-c.y)*k,z:c.z+(side.far.z-c.z)*k};};
 const bend=circularBend(extend(left),c,extend(right),{radiusMm,expectedAngle:old.angle,odMm:od});if(bend.warning)throw Error(bend.warning+'; original elbow retained');
 const prescribed=new Map();for(const [group,point] of [[groups[0],bend.ep1],[groups[1],bend.ep2],[groups[2],c]])for(const port of group)prescribed.set(key(port.ref),{x:point.x-port.node.x,y:point.y-port.node.y,z:point.z-port.node.z});
 const scope=boundElbowRouteScope(component,model.connections||[],model.components||[]),originals=model.routes.filter(r=>scope.has(r.id)),components=others.filter(e=>fittingRefs(e).some(r=>scope.has(r.routeId))||scope.has(e.attributes?.ROUTE_ID)||scope.has(e.metadata?.source?.routeId)),connections=(model.connections||[]).filter(l=>scope.has(l.a.routeId)||scope.has(l.b.routeId));
 const result=preparePrescribedSpanEdit({originals,components,connections,rootId:routeId,prescribed});if(result.warnings.length)throw Error(result.warnings.join('; '));
 const routeEdits=result.routes.map(r=>[model.routes.findIndex(x=>x.id===r.id),r]),componentEdits=result.components.map(e=>[model.components.findIndex(x=>x.id===e.id),e]);
 const source={...component.metadata.source,ep1:bend.ep1,ep2:bend.ep2,cp:bend.cp,length:bend.centerToEnd,centerToEnd:bend.centerToEnd,radiusMm,arcLengthMm:bend.arcLengthMm,angle:bend.angle,provenance:'manual-radius-override',catalogueOverrides:{...component.metadata.source?.catalogueOverrides,radiusMm,centerToEnd:bend.centerToEnd}};
 delete source.weight;delete source.dryMassKg;delete source.matchKey;
 const attributes={...component.attributes,LENGTH:bend.centerToEnd,ANGLE:bend.angle,WEIGHT:'',MATCHKEY:'',PROVENANCE:source.provenance,'CATALOGUE-OVERRIDES':JSON.stringify(source.catalogueOverrides)};
 delete attributes['DRY-MASS-KG'];delete attributes['ENGINEERING-WARNING'];
 const geometry={...component.geometry,ep1:bend.ep1,ep2:bend.ep2,cp:bend.cp};delete geometry.dryMassKg;
 const next={...component,geometry,attributes,metadata:{...component.metadata,source,warnings:['Manual elbow radius override; previous catalogue mass is no longer authoritative.']}};
 return {routes:replaceFixedRecords(model.routes,routeEdits),components:replaceFixedRecords(model.components,[...componentEdits,[model.components.indexOf(component),next]])};
}
