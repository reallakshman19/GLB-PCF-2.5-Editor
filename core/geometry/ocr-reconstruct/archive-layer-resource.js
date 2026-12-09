// Allocate a fresh transaction-owned layer. A same-named user resource is
// never reused or hidden. Native layer locks remain editable by the user.
export function resolveOcrArchiveName(document,requested){
 const version=Number(String(document.source?.acadVersion||'').replace('AC',''));
 const legacy=version>0&&version<1012,limit=legacy?31:255;
 const value=String(requested||'_OCR_RAW').trim();
 const stem=(legacy?value.toUpperCase().replace(/[^A-Z0-9_$-]/g,'_'):value.replace(/[<>/\\":;?*|=\x00-\x1f]/g,'_')).slice(0,limit)||'_OCR_RAW';
 let name=stem;for(let i=1;document.getLayer(name);i++){const suffix='_'+i;name=stem.slice(0,limit-suffix.length)+suffix;}
 return name;
}
