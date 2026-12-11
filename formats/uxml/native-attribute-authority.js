// Native legacy producers need not emit an editor-specific Derived envelope.
const record=v=>v&&typeof v==='object'&&!Array.isArray(v);
const safe=k=>!['__proto__','prototype','constructor','pipeAdapter'].includes(k);
export function nativeEditableAttributes(normalized,raw,engineering){
 const usable=v=>v===null||['string','number','boolean'].includes(typeof v);
 const entries=(x,scalarOnly=false)=>Object.entries(record(x)?x:{}).filter(([k,v])=>safe(k)&&(!scalarOnly||usable(v)));
 // The explicit current editor envelope owns fields, including absence.
 // Only legacy raw-only documents use raw attributes as editable authority.
 return {...Object.fromEntries(entries(normalized)),...Object.fromEntries(entries(record(engineering)?engineering:raw,!record(engineering)))};
}
