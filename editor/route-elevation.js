// Distinguish an unresolved engineering datum from a numeric rendering
// coordinate. Legacy records without a marker retain their authored XYZ.
import {normalizePoint} from './coordinate-normalizer.js';
const valid=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v));
export function routeInputPoint(raw={},prior=null){
 const value=Array.isArray(raw)?raw[2]:raw?.z;
 const unresolved=raw?.elevationBasis==='UNRESOLVED'||!valid(value);
 const p=normalizePoint(raw);
 if(unresolved){if(!valid(value))p.z=prior&&Number.isFinite(prior.z)?prior.z:p.z;p.elevationBasis='UNRESOLVED';}
 return p;
}
export const elevationUnresolved=p=>p?.elevationBasis==='UNRESOLVED';
export function routeNodeElevation(node,point){
 const next={...node,...point};
 if(!elevationUnresolved(point))delete next.elevationBasis;
 return next;
}
export function elevationSummary(a,b){
 return elevationUnresolved(a)||elevationUnresolved(b)?'Unresolved engineering datum — displayed XYZ is provisional':null;
}

// New geometry derived from provisional source anchors is not a new datum.
export function inheritElevation(point,...sources){return sources.some(elevationUnresolved)?{...point,elevationBasis:'UNRESOLVED'}:point;}
