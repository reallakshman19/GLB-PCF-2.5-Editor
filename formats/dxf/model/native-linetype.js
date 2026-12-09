// Shared native linetype inheritance. Null means missing authority, not solid.
const name=value=>String(value??'').trim().toUpperCase();
export function resolveInheritedLineType(raw,layer,parent){
 const value=name(raw)||'BYLAYER';
 return value==='BYLAYER'?name(layer)||null:value==='BYBLOCK'?name(parent)||null:value;
}

// Locus equivalence is insufficient for patterned strokes: merging or changing
// entity type can change phase, end treatment or complex symbol placement.
// Only resolved CONTINUOUS is currently proven portable. Context-less array
// analysis may propose BYLAYER candidates; native commit always rechecks.
export function retainNativeStrokeAppearance(entity,document){
 if(entity.ocrAppearanceRetained===true)return true;
 if(entity.type!=='LINE'&&entity.type!=='POINT')return false;
 const raw=name(entity.style?.lineType)||'BYLAYER';
 if(raw==='BYLAYER'&&!document?.getLayer)return false;
 const resolved=resolveInheritedLineType(raw,document?.getLayer?.(entity.layerId??'0')?.lineType);
 return resolved!=='CONTINUOUS';
}
