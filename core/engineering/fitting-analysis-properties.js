// Analysis classifications describe the component, not its catalogue identity.
export const FITTING_ANALYSIS_FIELDS=Object.freeze([
 ['teeType','TEE-TYPE','Tee analysis classification','text'],
 ['padThicknessMm','PAD-THICKNESS-MM','Reinforcement pad thickness (mm)','number'],
 ['reducerAngleDeg','REDUCER-ANGLE-DEG','Reducer cone half-angle (deg)','number']
]);
export const FITTING_ANALYSIS_ATTRIBUTES=Object.freeze(Object.fromEntries(FITTING_ANALYSIS_FIELDS.map(([k,a])=>[k,a])));
export const FITTING_ANALYSIS_KEYS=Object.freeze(FITTING_ANALYSIS_FIELDS.map(([k])=>k));
export const fittingAnalysisFields=type=>['TEE','EQUAL-TEE','REDUCING-TEE','OLET','WELDOLET','SOCKOLET'].includes(type)?FITTING_ANALYSIS_FIELDS.slice(0,2):String(type).includes('REDUCER')?FITTING_ANALYSIS_FIELDS.slice(2):[];
