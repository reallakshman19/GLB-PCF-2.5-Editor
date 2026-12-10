import {circularBend} from './circular-bend.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
import {copyRouteNodes} from '../../editor/route-copy-on-write.js';
import {fittingRefs} from './legacy-fitting-ports.js';
const eps=1e-6,dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z),protectedItem=e=>e?.fixed||e?.locked||e?.payload?.fixed||e?.payload?.locked;
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite)&&p.elevationBasis!=='UNRESOLVED';
export function editBoundElbow(model,{id,routeId,radiusMm}){
 const route=(model.routes||[]).find(r=>r.id===routeId),component=(model.components||[]).find(c=>c.id===id),refs=component?.metadata?.portRefs||{};
 if(!route||component?.type!=='ELBOW'||protectedItem(component)||!['ep1','ep2','center'].every(k=>refs[k]?.routeId===routeId)||Object.keys(refs).length!==3)throw Error('Select a resolved bound elbow on one authored route');
 if(!(Number.isFinite(radiusMm)&&radiusMm>0))throw Error('Enter positive physical elbow radius');
 const d=routeDependencies(route),[a,b,c]=['ep1','ep2','center'].map(k=>routeNode(route,refs[k].nodeId,d));
 if(![a,b,c].every(finite)||new Set([a.id,b.id,c.id]).size!==3||[a,b].some(protectedItem))throw Error('Elbow ports unresolved or protected');
 if(![component.geometry?.ep1,component.geometry?.ep2,component.geometry?.cp].every(finite)||dist(a,component.geometry.ep1)>eps||dist(b,component.geometry.ep2)>eps||dist(c,component.geometry.cp)>eps)throw Error('Elbow geometry and authored port references differ');
 const adjacent=n=>{const ids=d.incident.get(n.id)||[];if(ids.length!==1)return null;const s=route.segments[d.segments.get(ids[0])];if(!s||s.kind&&s.kind!=='PIPE'||protectedItem(s))return null;return {s,far:routeNode(route,s.from===n.id?s.to:s.from,d)};};
 const left=adjacent(a),right=adjacent(b);if(!left||!right||!finite(left.far)||!finite(right.far)||left.s===right.s)throw Error('Elbow requires two distinct adjacent physical pipe spans');
 const moved=new Set([a.id,b.id]);
 if((d.incident.get(c.id)||[]).length||(route.engineering||[]).some(e=>Object.values(e.ports||{}).some(n=>moved.has(n)||n===c.id)||[left.s.id,right.s.id].includes(e.anchor?.segmentId))||(model.connections||[]).some(l=>[l.a,l.b].some(r=>r?.routeId===routeId&&(moved.has(r.nodeId)||r.nodeId===c.id)))||(model.components||[]).some(e=>e!==component&&(fittingRefs(e).some(r=>r.routeId===routeId&&(moved.has(r.nodeId)||r.nodeId===c.id))||(!fittingRefs(e).length&&(e.attributes?.ROUTE_ID===routeId||e.metadata?.source?.routeId===routeId)))))throw Error('Other attached, linked or unbound geometry must be reconciled explicitly; original elbow retained');
 const od=component.geometry.odMm,wall=component.geometry.wallThicknessMm;
 for(const s of [left.s,right.s]){const spec=effectivePipeSpecification(route,s);if(!(od>0&&wall>0&&wall<od/2&&spec.odMm>0&&spec.wallThicknessMm>0)||Math.abs(spec.odMm-od)>eps||Math.abs(spec.wallThicknessMm-wall)>eps)throw Error('Elbow and adjoining pipe OD/wall must be explicitly compatible');}
 const old=circularBend(left.far,c,right.far,{centerToEnd:dist(a,c),odMm:od});
 if(old.warning||dist(old.ep1,a)>eps||dist(old.ep2,b)>eps)throw Error('Existing elbow tangent geometry is inconsistent');
 const bend=circularBend(left.far,c,right.far,{radiusMm,expectedAngle:old.angle,odMm:od});if(bend.warning)throw Error(bend.warning+'; original elbow retained');
 const points=new Map([[a.id,bend.ep1],[b.id,bend.ep2]]),nextRoute=copyRouteNodes(route,points.keys(),n=>({...n,...points.get(n.id)}));
 const source={...component.metadata.source,ep1:bend.ep1,ep2:bend.ep2,cp:bend.cp,length:bend.centerToEnd,centerToEnd:bend.centerToEnd,radiusMm,arcLengthMm:bend.arcLengthMm,angle:bend.angle,provenance:'manual-radius-override',catalogueOverrides:{...component.metadata.source?.catalogueOverrides,radiusMm,centerToEnd:bend.centerToEnd}};
 delete source.weight;delete source.dryMassKg;delete source.matchKey;
 const attributes={...component.attributes,LENGTH:bend.centerToEnd,ANGLE:bend.angle,WEIGHT:'',MATCHKEY:'',PROVENANCE:source.provenance,'CATALOGUE-OVERRIDES':JSON.stringify(source.catalogueOverrides)};
 delete attributes['DRY-MASS-KG'];delete attributes['ENGINEERING-WARNING'];
 const geometry={...component.geometry,ep1:bend.ep1,ep2:bend.ep2,cp:bend.cp};delete geometry.dryMassKg;
 const next={...component,geometry,attributes,metadata:{...component.metadata,source,warnings:['Manual elbow radius override; previous catalogue mass is no longer authoritative.']}};
 return {routes:replaceFixedRecords(model.routes,[[model.routes.indexOf(route),nextRoute]]),components:replaceFixedRecords(model.components,[[model.components.indexOf(component),next]])};
}
