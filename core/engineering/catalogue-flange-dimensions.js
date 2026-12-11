import {isPinnedCatalogueRow} from './catalogue-authoring.js';
export const FLANGE_MISSING_FIELDS=Object.freeze(['flangeBoreMm','flangeBoltHoleMm','flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm']);
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
// Explicit designer dimensions can supplement absent source data; they never
// replace a known catalogue value or acquire catalogue provenance.
export function authorMissingFlangeDimensions(row,values={}){
 if(!isPinnedCatalogueRow(row,'FLANGE'))throw Error('Select a pinned flange record');
 const next={...row,fieldSources:{...row.fieldSources},catalogueOverrides:{...row.catalogueOverrides}},warnings=[];
 for(const [k,v] of Object.entries(values||{})){
  if(!FLANGE_MISSING_FIELDS.includes(k)||v===null||v===undefined||v==='')continue;
  if(positive(row[k])){if(row[k]!==v)warnings.push(k+': known catalogue dimension retained');continue;}
  if(!positive(v)||row.subtype==='BLIND'&&k!=='flangeBoltHoleMm'){warnings.push(k+': invalid or inapplicable authored dimension ignored');continue;}
  next[k]=v;next.catalogueOverrides[k]=v;delete next.fieldSources[k];
 }
 return {row:next,warnings};
}
