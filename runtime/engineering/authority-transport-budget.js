// Estimates structured-clone traffic, not browser heap or encoded wire size.
// A single indivisible record may exceed the budget and is sent alone.
export function estimateTransportBytes(value,stopAt=Infinity){
 const pending=[value],seen=new WeakSet();let bytes=0;
 while(pending.length&&bytes<stopAt){
  const v=pending.pop();
  if(v===null||v===undefined){bytes+=4;continue;}
  if(typeof v==='string'){bytes+=8+v.length*2;continue;}
  if(typeof v!=='object'){bytes+=8;continue;}
  if(seen.has(v)){bytes+=8;continue;}seen.add(v);
  bytes+=24;
  if(ArrayBuffer.isView(v)){bytes+=v.byteLength;continue;}
  if(v instanceof ArrayBuffer){bytes+=v.byteLength;continue;}
  if(typeof Blob!=='undefined'&&v instanceof Blob){bytes+=v.size;continue;}
  if(v instanceof Map){for(const [k,x] of v){pending.push(k,x);}continue;}
  if(v instanceof Set){for(const x of v)pending.push(x);continue;}
  for(const k of Object.keys(v)){bytes+=Array.isArray(v)?4:8+k.length*2;pending.push(v[k]);}
 }
 return bytes;
}
export function* transportArrayChunks(rows,limit,maxBytes=Infinity){
 let start=0,bytes=0;
 for(let i=0;i<rows.length;i++){
  const size=Number.isFinite(maxBytes)?estimateTransportBytes(rows[i]):0;
  if(i>start&&(i-start>=limit||bytes+size>maxBytes)){yield {offset:start,records:rows.slice(start,i)};start=i;bytes=0;}
  bytes+=size;
 }
 if(start<rows.length)yield {offset:start,records:rows.slice(start)};
}
export class AuthorityTransportWindow{
 constructor(maxBytes){this.maxBytes=maxBytes;this.pending=new Map();this.bytes=0;this.peak=0;this.oversized=0;}
 canSend(bytes){return this.pending.size===0||this.bytes+bytes<=this.maxBytes;}
 sent(sequence,bytes){
  this.pending.set(sequence,bytes);this.bytes+=bytes;this.peak=Math.max(this.peak,this.bytes);
  if(bytes>this.maxBytes)this.oversized++;
 }
 ack(sequence){const bytes=this.pending.get(sequence);if(bytes===undefined)throw Error('Unknown transport acknowledgement');this.pending.delete(sequence);this.bytes-=bytes;}
}
