import {validEquipmentJoint,validEquipmentJoints} from './equipment-joint-projection.js';
import {derivedMeshRecord} from './derived-solid.js';
export const PHYSICAL_DIMENSION_FIELDS=Object.freeze(['lineBlankOdMm','lineBlankBoreMm','lineBlankThicknessMm','lineBlankCentreMm','lineBlankWebWidthMm','lineBlankWebThicknessMm','oletHeightMm','oletOdMm','oletHoleMm','oletBoreMm','oletSocketDepthMm','oletSocketBoreMm','gasketOdMm','gasketBoreMm','gasketThicknessMm','flangeOdMm','flangeThicknessMm','flangeBoreMm','faceToFaceMm','branchOdMm','wallThicknessMm','branchWallThicknessMm','reducerSmallOdMm','reducerSmallWallThicknessMm','flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm','flangeBoltCircleMm','flangeBoltHoleMm','flangeBoltCount','valveBodyOdMm','valveBoreMm','valveEndOdMm','valveBodyLengthMm','valveEndLengthMm','valveOverallHeightMm','valveHandwheelDiaMm','valveBodyWidthMm','supportPlateLengthMm','supportPlateWidthMm','supportPlateThicknessMm','supportUnionMaxWork','supportUnionToleranceUm']);
const own=(o,k)=>Object.hasOwn(o||{},k);
const positive=v=>{const n=Number(v);return Number.isFinite(n)&&n>0?n:null;};
export function explicitOutsideDiameter(values={}){
 if(own(values,'odMm')&&values.odMm===null)return null;
 return positive(values.odMm??values.OD_MM??values['OUTSIDE-DIAMETER']??values.custom?.odMm??values.custom?.OD_MM??values.custom?.['OUTSIDE-DIAMETER']);
}
export function componentOutsideDiameter(component){
 const g=component.geometry||{},a=component.attributes||{};
 return explicitOutsideDiameter(g)??explicitOutsideDiameter(a);
}
export function physicalGeometryFields(values={}){
 const odMm=explicitOutsideDiameter(values),out={};
 if(odMm!==null)out.odMm=odMm;
 for(const key of PHYSICAL_DIMENSION_FIELDS){
  const value=positive(own(values,key)&&values[key]===null?null:values[key]??values.custom?.[key]);if(value!==null)out[key]=value;
 }
 if(['EP1','EP2'].includes(values.flangeMatingFace))out.flangeMatingFace=values.flangeMatingFace;
 const blankClock=values.lineBlankClockDeg??values.custom?.lineBlankClockDeg;if(blankClock!==null&&blankClock!==undefined&&blankClock!==''&&Number.isFinite(Number(blankClock)))out.lineBlankClockDeg=Number(blankClock);
 const clock=values.flangeBoltClockDeg??values.custom?.flangeBoltClockDeg;if(clock!==null&&clock!==undefined&&clock!==''&&Number.isFinite(Number(clock)))out.flangeBoltClockDeg=Number(clock);
 for(const k of ['supportPlateOffsetMm','supportPlateAzimuthDeg']){const v=own(values,k)?values[k]:values.custom?.[k];if(v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v)))out[k]=Number(v);}
 const supportProfile=own(values,'supportProfile')?values.supportProfile:values.custom?.supportProfile;
 if(['RECTANGULAR_PLATE','BOX_ASSEMBLY','POLYGON_PRISM','SOLID_ASSEMBLY'].includes(supportProfile))out.supportProfile=supportProfile;
 const assembly=own(values,'supportAssemblySections')?values.supportAssemblySections:values.custom?.supportAssemblySections;if(typeof assembly==='string'&&assembly.trim())out.supportAssemblySections=assembly;
 const prism=own(values,'supportPrismVertices')?values.supportPrismVertices:values.custom?.supportPrismVertices;if(typeof prism==='string'&&prism.trim())out.supportPrismVertices=prism;
 const holes=own(values,'supportPrismHoles')?values.supportPrismHoles:values.custom?.supportPrismHoles;if(typeof holes==='string'&&holes.trim())out.supportPrismHoles=holes;
 const solidParts=own(values,'supportSolidParts')?values.supportSolidParts:values.custom?.supportSolidParts;if(typeof solidParts==='string'&&solidParts.trim())out.supportSolidParts=solidParts;
 const profile=own(values,'valveProfile')?values.valveProfile:values.custom?.valveProfile;
 if(['AXISYMMETRIC','SECTIONED','ELLIPTICAL_SECTIONED'].includes(profile))out.valveProfile=profile;
 for(const key of ['valveSections','valveTrimSections']){const sections=own(values,key)?values[key]:values.custom?.[key];if(typeof sections==='string'&&sections.trim())out[key]=sections;}
 const valveClock=own(values,'valveSectionClockDeg')?values.valveSectionClockDeg:values.custom?.valveSectionClockDeg;if(valveClock!==null&&valveClock!==undefined&&valveClock!==''&&Number.isFinite(Number(valveClock)))out.valveSectionClockDeg=Number(valveClock);
 for(const key of ['reducerAxis','fittingRadialReference','supportPlateNormal','supportPlateLengthDirection']){const axis=own(values,key)?values[key]:values.custom?.[key];if(axis&&[axis.x,axis.y,axis.z].every(Number.isFinite)&&Math.hypot(axis.x,axis.y,axis.z)>0)out[key]={x:axis.x,y:axis.y,z:axis.z};}
 const joint=validEquipmentJoint(values.equipmentJoint),joints=validEquipmentJoints(values.equipmentJoints);if(joints?.length>1)out.equipmentJoints=joints;else if(joint||joints?.length===1)out.equipmentJoint=joint||joints[0];
 const solid=derivedMeshRecord(values.solidMesh);if(solid)out.solidMesh=solid;
 return out;
}

// Missing or inconsistent dimensions never invent a physical wall.
export function pipeInnerRatio(component){
 const od=componentOutsideDiameter(component),g=component.geometry||{},a=component.attributes||{},wall=positive(g.wallThicknessMm??a.wallThicknessMm??a.custom?.wallThicknessMm);
 return od!==null&&wall!==null&&wall<od/2?1-2*wall/od:null;
}
