// Read-only native endpoint authority, independent of conversion eligibility.
// No interior crossing, different owner/layout or elevation is inferred.
import {planarPartitionKey} from './source-partition.js';
import {nativeCurveEndpointIndex} from './native-curve-endpoints.js';
export const authoredPointKey=p=>JSON.stringify([p.x,p.y,p.z??0]);
const scope=e=>JSON.stringify([e.space??'model',e.layoutId??null,e.ownerHandle??null]);
const valid=p=>p&&[p.x,p.y,p.z??0].every(Number.isFinite);
function vertices(e){
 const g=e.geometry||{};
 if(e.type==='LINE')return [g.start,g.end].filter(valid);
 if(!['LWPOLYLINE','POLYLINE'].includes(e.type)||(e.attributes?.flags&80))return [];
 const ex=g.extrusion;if(ex&&(ex.x!==0||ex.y!==0||ex.z!==1))return [];
 const is3d=Boolean(e.attributes?.flags&8);
 return (g.vertices||[]).map(p=>({x:p.x,y:p.y,z:is3d?p.z??0:g.elevation??p.z??0})).filter(valid);
}
export function externalEndpointAnchors(eligible,context){
 const result=new Map(),groups=new Map();let firstGroup,uniform=true;
 for(const e of eligible){if(e.type!=='LINE')continue;const [a,b]=vertices(e);if(a&&b&&(a.z??0)===(b.z??0)){const k=planarPartitionKey(e,a.z??0);groups.set(e.id,k);if(firstGroup===undefined)firstGroup=k;else if(firstGroup!==k)uniform=false;}}
 if(context.length===groups.size&&uniform)return result;
 const curveEndpoint=nativeCurveEndpointIndex(context,scope),byPoint=new Map();
 for(const e of eligible){if(!groups.has(e.id))continue;for(const p of vertices(e)){
  const k=scope(e)+authoredPointKey(p);let entry=byPoint.get(k);
  if(!entry){entry={group:groups.get(e.id),ids:new Set(),point:p,external:false};byPoint.set(k,entry);}
  if(entry.group!==groups.get(e.id)||curveEndpoint(e,p))entry.external=true;entry.ids.add(e.id);
 }}
 for(const e of context){if(!e||e.state?.deleted)continue;for(const p of vertices(e)){
  const entry=byPoint.get(scope(e)+authoredPointKey(p));if(entry&&entry.group!==groups.get(e.id))entry.external=true;
 }}
 for(const entry of byPoint.values())if(entry.external)for(const id of entry.ids){let a=result.get(id);if(!a){a=[];result.set(id,a);}a.push(entry.point);}
 return result;
}
export function attachContextAnchors(eligible,context){
 const anchors=externalEndpointAnchors(eligible,context);
 return eligible.map(e=>anchors.has(e.id)?{...e,ocrContextAnchors:[...(e.ocrContextAnchors||[]),...anchors.get(e.id)]}:e);
}

// A proposed replacement group can erase a junction even within one original
// partition when another proposed group or retained entity shares its vertex.
// One pass suffices: every multi-group point is checked before rejection.
export function reconcileNativeIncidence(specs,context,recover=null){
 if(!specs.length)return {specs,retained:0,recovered:0};
 const owners=new Map(),byId=new Map(context.map(e=>[e.id,e]));
 specs.forEach((s,i)=>{for(const id of s.sourceIds||[])owners.set(id,i);});
 const curveEndpoint=nativeCurveEndpointIndex(context,scope),points=new Map();
 let hasBoundary=false;
 for(const [id,i] of owners){const e=byId.get(id);if(!e||e.type!=='LINE')continue;
  const anchors=e.ocrContextAnchors,contextKey=scope(e);
  for(const p of vertices(e)){
   const pk=authoredPointKey(p),key=contextKey+pk,prior=points.get(key);
   if((prior!==undefined&&prior!==i)||anchors?.some(a=>authoredPointKey(a)===pk)||curveEndpoint(e,p)){
    points.set(key,-1);hasBoundary=true;
   }else if(prior===undefined)points.set(key,i);
  }
 }
 // Owned LINE endpoints were fully accounted for above. Only external
 // records (including retained LINEs and native polylines) can add evidence.
 // Identity, not just ID, keeps the original behavior for repeated IDs.
 for(const e of context){if(!e||e.state?.deleted)continue;const owner=owners.get(e.id);
  if(e.type==='LINE'&&owner!==undefined&&byId.get(e.id)===e)continue;
  const v=vertices(e);if(!v.length)continue;const contextKey=scope(e);
  for(const p of v){const key=contextKey+authoredPointKey(p),prior=points.get(key);if(prior!==undefined&&prior!==owner){points.set(key,-1);hasBoundary=true;}}
 }
 // No required authored endpoints means every representable proposal has
 // the same incidence result; avoid rebuilding empty required sets.
 if(!hasBoundary)return {specs:specs.slice(),retained:0,recovered:0};
 let retained=0,recovered=0;const accepted=[];
 for(const s of specs){
  const required=new Set();
  for(const id of s.sourceIds||[]){const e=byId.get(id);if(!e||e.type!=='LINE')continue;
   const contextKey=scope(e);for(const p of vertices(e)){const pk=authoredPointKey(p);if(points.get(contextKey+pk)===-1)required.add(pk);}
  }
  const present=spec=>{const actual=new Set(vertices(spec).map(authoredPointKey));return [...required].every(k=>actual.has(k));};
  if(!required.size||present(s)){accepted.push(s);continue;}
  const next=recover?.(s,byId);if(next&&present(next)){accepted.push(next);recovered++;}else retained+=s.sourceIds.length;
 }
 return {specs:accepted,retained,recovered};
}
