// A single physical dimension contract; keep legacy aliases consistent.
// Explicit authored null means unknown, never a fallback to an older source.
const aliases={wallThicknessMm:'wallMm',flangeBoltCircleMm:'pcdMm',flangeBoltCount:'boltCount'};
const own=(o,k)=>Object.hasOwn(o||{},k);
export function canonicalCatalogueDimensions(dimensions={},authored={}){
 const result={...dimensions,...authored};
 for(const [canonical,legacy] of Object.entries(aliases)){
  const key=own(authored,canonical)?canonical:own(authored,legacy)?legacy:null;
  if(key)result[canonical]=authored[key];
  else if(own(dimensions,canonical))result[canonical]=dimensions[canonical];
  else if(own(dimensions,legacy))result[canonical]=dimensions[legacy];
  if(own(result,canonical))result[legacy]=result[canonical];
 }
 return result;
}
export function hasCatalogueDimension(dimensions,authored,canonical,legacy=canonical){
 return own(dimensions,canonical)||own(dimensions,legacy)||own(authored,canonical)||own(authored,legacy);
}
