import {isPinnedCatalogueRow} from './catalogue-authoring.js';
import {plateDirections} from './physical-frame-transform.js';
export const VALVE_BODY_FIELDS=Object.freeze({valveBodyOdMm:'Body outside diameter',valveBoreMm:'Through bore',valveEndOdMm:'End outside diameter',valveBodyLengthMm:'Body axial length',valveEndLengthMm:'Each end axial length'});
export const SUPPORT_BODY_FIELDS=Object.freeze({supportPlateLengthMm:'Plate length',supportPlateWidthMm:'Plate width',supportPlateThicknessMm:'Plate thickness',supportPlateOffsetMm:'Signed offset along normal'});
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const known=v=>v!==null&&v!==undefined&&v!=='';
// Supplements missing source dimensions, never overwrites known catalogue values.
export function authorCatalogueBody(row,values={}){
 if(!['VALVE','SUPPORT'].includes(row?.component)||!isPinnedCatalogueRow(row,row.component))throw Error('Select a pinned valve or support record');
 const next={...row,fieldSources:{...row.fieldSources},catalogueOverrides:{...row.catalogueOverrides}},warnings=[];
 const put=(key,value,valid)=>{
  if(!known(value))return;
  if(known(row[key])){if(JSON.stringify(row[key])!==JSON.stringify(value))warnings.push(key+': existing dimension retained');return;}
  if(!valid(value)){warnings.push(key+': invalid designer dimension ignored');return;}
  next[key]=value;next.catalogueOverrides[key]=value;delete next.fieldSources[key];
 };
 if(row.component==='VALVE'){
  put('valveProfile',values.valveProfile,v=>v==='AXISYMMETRIC');
  for(const k of Object.keys(VALVE_BODY_FIELDS))put(k,values[k],positive);
  if(next.valveProfile==='AXISYMMETRIC'){
   const face=next.faceToFaceMm??next.length;
   const {valveBodyOdMm:b,valveBoreMm:i,valveEndOdMm:e,valveBodyLengthMm:l,valveEndLengthMm:s}=next;
   if(![face,b,i,e,l,s].every(positive)||!(b>=e&&e>i&&face>l+2*s))warnings.push('Incomplete or inconsistent axisymmetric section; physical body unavailable until resolved');
  }
 }else{
  put('supportProfile',values.supportProfile,v=>v==='RECTANGULAR_PLATE');
  for(const k of Object.keys(SUPPORT_BODY_FIELDS))put(k,values[k],k==='supportPlateOffsetMm'?finite:positive);
  for(const k of ['supportPlateNormal','supportPlateLengthDirection'])put(k,values[k],v=>v&&[v.x,v.y,v.z].every(finite)&&Math.hypot(v.x,v.y,v.z)>0);
  if(next.supportProfile==='RECTANGULAR_PLATE'&&(![next.supportPlateLengthMm,next.supportPlateWidthMm,next.supportPlateThicknessMm].every(positive)||!finite(next.supportPlateOffsetMm)||!plateDirections(next)))warnings.push('Incomplete or incompatible plate dimensions/frame; retain support source position');
 }
 return {row:next,warnings};
}
