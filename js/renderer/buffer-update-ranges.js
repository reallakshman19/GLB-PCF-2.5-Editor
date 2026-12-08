// Consecutive bulk writes should not enqueue one WebGL upload range per
// record. Adjacent/overlapping ranges merge; sparse edits stay sparse.
export function upload(attribute,start,count){
 if(!attribute||count<=0)return;
 if(attribute.addUpdateRange){
  const last=attribute.updateRanges?.at(-1);
  if(last&&start<=last.start+last.count&&start+count>=last.start){
   const end=Math.max(last.start+last.count,start+count);
   last.start=Math.min(last.start,start);last.count=end-last.start;
  }else attribute.addUpdateRange(start,count);
 }else if(attribute.updateRange){
  const r=attribute.updateRange,end=r.count<0?start+count:Math.max(r.offset+r.count,start+count);
  r.offset=r.count<0?start:Math.min(r.offset,start);r.count=end-r.offset;
 }
 attribute.needsUpdate=true;
}
