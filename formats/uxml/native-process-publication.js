import {PROCESS_ATTRIBUTES,PROCESS_FIELDS} from '../../core/engineering/process-properties.js';
// LFEA accepts legacy aliases before the canonical key. Source attributes
// must not be able to overwrite the live value or resurrect a cleared one.
const aliases=Object.freeze({
 'TEMPERATURE-1':['LFEA-T1-C','T1','TEMPERATURE','DESIGN-TEMPERATURE','OPERATING-TEMPERATURE'],
 'TEMPERATURE-2':['LFEA-T2-C','T2'],
 'TEMPERATURE-3':['LFEA-T3-C','T3'],
 'PRESSURE-1':['LFEA-P1-KPA','P1','PRESSURE','DESIGN-PRESSURE','OPERATING-PRESSURE'],
 'CORROSION-ALLOWANCE':['LFEA-CORROSION-MM']
});
export const nativeProcessKeys=Object.freeze([...new Set([...Object.values(PROCESS_ATTRIBUTES),...PROCESS_FIELDS.map(f=>f[4]).filter(Boolean),...Object.values(aliases).flat()])]);
export function removeObsoleteNativeProcess(raw,current){
 const out={...raw};
 for(const [canonical,list] of Object.entries(aliases))if(Object.hasOwn(current,canonical))for(const key of list)delete out[key];
 return out;
}
export function liveNativeProcessAttributes(raw,current){
 const out=removeObsoleteNativeProcess(raw,current);
 // Canonical engineering attributes are authoritative over the adapter envelope.
 for(const [key,value] of Object.entries(current||{}))if(nativeProcessKeys.includes(key))out[key]=value;
 return out;
}
