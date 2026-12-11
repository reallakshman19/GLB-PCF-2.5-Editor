// Source version is an engineering-data revision, not a guessed design default.
export const PCD_REPOSITORY='reallakshman19/PipeComponentData';
export const PCD_REVISION='85e2c1ae0c49703ebbe3e23ae42942852d24ba7d';
export const PCD_FAMILIES=Object.freeze(['PIPE','VALVE','FLANGE','FITTING','GASKET','LINE_BLANK','SUPPORT','REDUCER','OLET']);
export function familyForComponent(type){
 const t=String(type??'').toUpperCase();
 return ['ELBOW','BEND','TEE','CAP','COUPLING','CROSS'].includes(t)?'FITTING':PCD_FAMILIES.includes(t)?t:null;
}
