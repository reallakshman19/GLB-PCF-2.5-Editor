import {PHYSICAL_DIMENSION_FIELDS} from './physical-dimensions.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
import {planReplacementFit} from './replacement-fit-plan.js';
import {closeFittingInlet} from './blind-closure.js';
import {uid} from '../../editor/route-engine-utils.js';
const types=new Set(['VALVE','FLANGE','TEE','REDUCER']);
const dimensional=new Set([...PHYSICAL_DIMENSION_FIELDS,'odMm','OD_MM','OUTSIDE-DIAMETER','length','branchLength','branchCenterToEnd','branchSize','reducerAxis','eccentricFacing','eccentricDirection','smallSchedule','catalogueFieldSources','fittingRadialReference','flangeBoltClockDeg','flangeMatingFace','valveProfile','valveSections','valveTrimSections','valveSectionClockDeg','dryMassKg','subtype','facing','endType','matchKey','provenance','catalogueRecordId','catalogueSource','datasetVersion','revision','rating','schedule','size','weight','angle','standard','centerToEnd','tangentLength','runCenterToEnd','runSize','radiusType','boreType','catalogueNominalNps','catalogueNominalDn','catalogueOverrides']);
const clear=o=>Object.fromEntries(Object.entries(o||{}).filter(([k])=>!dimensional.has(k)&&k!=='custom'));
const cleaned=o=>({...clear(o),...(o?.custom?{custom:clear(o.custom)}:{})});
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const xyz=p=>({x:p.x,y:p.y,z:p.z});
const validPoint=p=>p&&['x','y','z'].every(k=>Number.isFinite(p[k]));
// A replacement is a new authored fitting definition at existing physical
// ports, not a second insertion into already-cut pipe. Preserve occurrences,
// neighboring pipe and links, even when the new catalog size is incompatible.
export function replacePipeFitting(route,{id,component,fields={},retainDimensions=false,branchPoint,placementMode,protectedPorts,hasUnboundRouteComponents}){
 const index=routeDependencies(route),i=index.attachments.get(id),old=route.engineering?.[i];
 if(!old||!types.has(old.type)||!types.has(component))throw Error('Choose an existing valve, flange, tee or reducer and replacement type');
 const retain=retainDimensions===true&&old.type===component;
 const prior=retain?old.payload:cleaned(old.payload),properties=retain?old.properties:cleaned(old.properties);
 // Explicit replacement fields take precedence over any prior overrides.
 const payload={...prior,...fields,custom:{...prior?.custom,...fields.custom},component,id,routeId:route.id};
 const props={...properties,custom:{...properties?.custom}};
 for(const k of Object.keys(fields)){delete props[k];delete props.custom[k];}
 for(const k of Object.keys(fields.custom||{}))delete props.custom[k];
 const next={...old,type:component,payload,properties:props},warnings=[];
 if(payload.catalogueRecordId&&old.payload?.size&&payload.size&&String(old.payload.size)!==String(payload.size))warnings.push('Replacement nominal size differs from previous fitting; existing physical ports retained');delete next.warning;
 delete next.geometryStatus;delete next.placement;delete next.closure;
 if(placementMode==='close-inlet'&&component==='FLANGE'&&String(payload.subtype||'').toUpperCase()==='BLIND'){
  const closure=closeFittingInlet(route,old,next,index);if(closure.ok)return {route:{...route,engineering:replaceFixedRecords(route.engineering,[[i,closure.record]])},warnings:closure.warnings};warnings.push(closure.reason);
 }
 let nodes=route.nodes,engineering=route.engineering;
 const fit=placementMode&&placementMode!=='keep'?planReplacementFit(route,old,payload,{placementMode,protectedPorts,hasUnboundRouteComponents}):null;
 if(fit?.ok){nodes=fit.nodes;engineering=fit.engineering;warnings.push(...(fit.warnings||[]));}
 else if(fit)warnings.push(fit.reason+'; original physical ports retained');
 const fittedRoute=nodes===route.nodes?route:{...route,nodes};
 if(old.ports){
  next.ports={...old.ports};const a=routeNode(fittedRoute,old.ports.runIn,index),b=routeNode(fittedRoute,old.ports.runOut,index);
  if(a&&b){
   const measured=dist(a,b),nominal=Number(payload.length??payload.faceToFaceMm);
   next.lastPoint={x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2};
   next.placement={mode:fit?.selectedMode||placementMode||'keep',nominalLengthMm:Number.isFinite(nominal)&&nominal>0?nominal:null,installedLengthMm:measured};
   if(!(Number.isFinite(nominal)&&nominal>0))warnings.push('Replacement nominal face-to-face dimension missing; existing physical ports retained');
   else if(Math.abs(measured-nominal)>1e-4)warnings.push('Replacement nominal face-to-face '+nominal+' mm differs from existing '+measured.toFixed(3)+' mm; pipe geometry retained');
  }else warnings.push('Replacement run port unresolved; existing reference retained');
  if(component!=='TEE'&&next.ports.branch){
   warnings.push('Previous tee branch pipe and node retained as an open endpoint');delete next.ports.branch;delete next.branchDirection;
  }else if(component==='TEE'){
   const branch=routeNode(fittedRoute,next.ports.branch,index);
   if(!branch&&validPoint(branchPoint)&&a&&b&&dist(branchPoint,next.lastPoint)>1e-6){
    const node={id:uid('node'),...xyz(branchPoint)};nodes=nodes.concat(node);next.ports.branch=node.id;
    const l=dist(node,next.lastPoint);next.branchDirection={x:(node.x-next.lastPoint.x)/l,y:(node.y-next.lastPoint.y)/l,z:(node.z-next.lastPoint.z)/l};
   }else if(!branch)warnings.push('Replacement tee branch port unresolved; enter explicit branch XYZ before extending');
   else if(validPoint(branchPoint)&&dist(branch,branchPoint)>1e-6)warnings.push('Existing connected tee branch retained; move it using network editing');
   if(branch&&next.lastPoint){const branchNominal=Number(payload.branchLength??payload.branchCenterToEnd);if(Number.isFinite(branchNominal)&&branchNominal>0&&Math.abs(dist(branch,next.lastPoint)-branchNominal)>1e-4)warnings.push('Existing tee branch length differs from nominal; branch retained');}
  }
  if(component==='REDUCER')warnings.push('Verify replacement reducer outlet diameter and adjacent pipe specification; existing pipe properties retained');
  if(component==='FLANGE'&&String(payload.subtype||'').toUpperCase()==='BLIND')warnings.push('Blind flange replacement retains existing run ports; review open/closed connection intent');
 }else warnings.push('Original fitting has no resolved run ports; replacement retained at existing station without cutting pipe');
 next.geometryStatus=warnings.length||!next.placement?'UNRESOLVED':'SPAN_MATCHED';
 if(warnings.length)next.warning=warnings.join('; ');
 return {route:{...route,nodes,engineering:replaceFixedRecords(engineering,[[i,next]])},warnings};
}
