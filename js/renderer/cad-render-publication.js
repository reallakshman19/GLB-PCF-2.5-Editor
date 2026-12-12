// The authority updates its render-model object and primitive array in place.
// Keep a renderer-owned publication snapshot, not another geometry authority.
export function captureCadRenderPublication(model){
 if(!model)return null;
 return {...model,sourceDocument:model.sourceDocument?{...model.sourceDocument}:undefined,primitives:(model.primitives||[]).slice()};
}
