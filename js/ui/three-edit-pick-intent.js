// Resolve the actual rendered hit against the current live publication.
export function resolveThreeEditPick(identity,hit,visible){
 if(!hit?.comp)return {kind:'empty',id:null};
 const c=hit.comp;
 for(const value of [c.id,c.sourceEntityId,c.compId]){
  if(!value)continue;
  const id=identity.resolve(value);
  if(id&&visible(id))return {kind:'hit',id};
 }
 return {kind:'unresolved',id:null,source:String(c.id||c.sourceEntityId||c.compId||'unknown')};
}
