// Source records carrying meaning that a generated primitive cannot reproduce
// are retained as-is. Only a compact boolean crosses the worker boundary.
const plainTags=new Set([0,5,8,6,10,20,30,11,21,31,62,67,100,210,220,230,330,370,410,420,440,999]);
export function preserveNativeSource(e){
 if(e.ocrPreserveSource===true||e.ocrReferencedSource===true)return true;
 const g=e.geometry||{},ex=g.extrusion;
 if(ex&&(ex.x!==0||ex.y!==0||ex.z!==1))return true;
 if(g.thickness||Object.keys(e.attributes||{}).length)return true;
 let owners=0;
 for(const tag of e.source?.rawTags||[]){
  const c=Number(tag.code);
  if(c===330&&++owners>1)return true;
  if(c===39&&Number(tag.value)===0)continue;
  if(c===48&&Number(tag.value)===1)continue;
  if(c===60&&Number(tag.value)===0)continue;
  if(!plainTags.has(c))return true;
 }
 return false;
}
