// Only translation is normalized. Relative XYZ, axes, dimensions, subtype,
// and tessellation settings remain exact. No rounding or geometry inference.
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const pointKeys=['ep1','ep2','cp','bp'];
function stable(value){
 if(value===undefined)return ['undefined'];
 if(typeof value==='number'&&!Number.isFinite(value))return ['nonfinite',String(value)];
 if(value===null||typeof value!=='object')return value;
 if(Array.isArray(value))return value.map(stable);
 return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]));
}
export function translatedFittingShape(component,policy){
 if(['SUPPORT','NOZZLE','EQUIPMENT-SHELL','OLET'].includes(component.type)||component.geometry?.equipmentJoint||component.geometry?.equipmentJoints)return null; // worker packet carries its authored local-origin transform
 const g=component.geometry||{},origin=g.ep1;if(!finite(origin)||!finite(g.ep2))return null;
 const geometry={...g};delete geometry.origin;
 for(const k of pointKeys){const p=g[k];if(p==null)continue;if(!finite(p))return null;geometry[k]={x:p.x-origin.x,y:p.y-origin.y,z:p.z-origin.z};}
 // These are the only attribute fallbacks used by the shared wall kernels.
 const a=component.attributes||{},attributes={};for(const k of ['odMm','OD_MM','OUTSIDE-DIAMETER','wallThicknessMm','custom','SUBTYPE','LINE-BLANK-MODE'])if(Object.hasOwn(a,k))attributes[k]=a[k];
 const settings=Object.fromEntries(['bendRadialSegments','bendLongitudinalSegments','reducerRadialSegments','teeRadialSegments','valveRadialSegments','flangeRadialSegments'].map(k=>[k,policy[k]]));
 const key=JSON.stringify(stable({type:component.type,geometry,attributes,settings}));
 return {key,origin:{x:origin.y*.001,y:origin.z*.001,z:origin.x*.001},component:{id:component.id,type:component.type,geometry,attributes}};
}
