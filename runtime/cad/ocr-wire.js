// Value transport for the OCR record/plan rows. The numeric column retains
// Float64 bits, including signed zero; schemas preserve own key order and
// undefined fields. Only plain data is compressed; other payloads use the
// existing structured clone route. Transferred buffers are newly allocated,
// never the controller's captured source records (needed for direct fallback).
const CHUNK=32768, MIN_ROWS=1024, MAX_INDEX=0x1fffffff;
class Column {
 constructor(Type){this.Type=Type;this.chunks=[];this.length=0;}
 push(v){const i=this.length++,off=i%CHUNK;if(!off)this.chunks.push(new this.Type(CHUNK));this.chunks[this.chunks.length-1][off]=v;}
 packet(){const a=this.chunks.slice();if(a.length&&this.length%CHUNK)a[a.length-1]=a.at(-1).subarray(0,this.length%CHUNK);return a;}
}
function reader(chunks){let i=0,j=0;return ()=>{if(i>=chunks.length)throw Error('Incomplete OCR wire column');const value=chunks[i][j++];if(j===chunks[i].length){i++;j=0;}return value;};}
export function encodeOcrRows(rows){
 if(!Array.isArray(rows)||rows.length<MIN_ROWS)return null;
 const tokens=new Column(Uint32Array),numbers=new Column(Float64Array),strings=[],schemas=[],stringMap=new Map(),schemaMap=new Map();
 const intern=(v,map,list,key=v)=>{let i=map.get(key);if(i===undefined){i=list.length;if(i>MAX_INDEX)throw Error('OCR wire dictionary overflow');list.push(v);map.set(key,i);}return i;};
 const tag=(type,index=0)=>{if(index>MAX_INDEX)throw Error('OCR wire row overflow');tokens.push(index*8+type);};
 function encode(v,depth){
  if(depth>64)throw Error('Non-tree OCR data');
  if(v===undefined)return tag(0);if(v===null)return tag(1);if(v===false)return tag(2);if(v===true)return tag(3);
  if(typeof v==='number'){tag(4);numbers.push(v);return;}
  if(typeof v==='string')return tag(5,intern(v,stringMap,strings));
  if(Array.isArray(v)){
   // Sparse or decorated arrays use ordinary structured clone instead.
   if(Object.keys(v).length!==v.length)throw Error('Non-dense OCR array');
   tag(6,v.length);for(let i=0;i<v.length;i++){if(!Object.hasOwn(v,i))throw Error('Sparse OCR array');encode(v[i],depth+1);}return;
  }
  if(!v||Object.getPrototypeOf(v)!==Object.prototype)throw Error('Non-plain OCR record');
  const keys=Object.keys(v),schema=intern(keys,schemaMap,schemas,JSON.stringify(keys));tag(7,schema);
  for(const key of keys)encode(v[key],depth+1);
 }
 try{encode(rows,0);return {format:'ocr-rows-v1',tokens:tokens.packet(),numbers:numbers.packet(),strings,schemas};}
 catch{return null;}
}
export function decodeOcrRows(packet){
 if(packet?.format!=='ocr-rows-v1')return packet;
 const token=reader(packet.tokens),num=reader(packet.numbers);
 function decode(){const t=token(),kind=t&7,i=t>>>3;switch(kind){
 case 0:return undefined;case 1:return null;case 2:return false;case 3:return true;case 4:return num();case 5:return packet.strings[i];
 case 6:{const a=new Array(i);for(let k=0;k<i;k++)a[k]=decode();return a;}
 case 7:{const o={};for(const key of packet.schemas[i]){const value=decode();if(key==='__proto__')Object.defineProperty(o,key,{value,enumerable:true,writable:true,configurable:true});else o[key]=value;}return o;}
 }}
 return decode();
}
const transfers=p=>p?[...p.tokens,...p.numbers].map(a=>a.buffer):[];
export function packOcrRequest(request){const p=encodeOcrRows(request.records);return {value:p?{...request,records:p}:request,transfer:transfers(p)};}
export function unpackOcrRequest(request){const records=decodeOcrRows(request.records);return records===request.records?request:{...request,records};}
export function packOcrResult(result){const p=encodeOcrRows(result.plan.createdSpecs);return {value:p?{...result,plan:{...result.plan,createdSpecs:p}}:result,transfer:transfers(p)};}
export function unpackOcrResult(result){const specs=decodeOcrRows(result.plan.createdSpecs);return specs===result.plan.createdSpecs?result:{...result,plan:{...result.plan,createdSpecs:specs}};}
