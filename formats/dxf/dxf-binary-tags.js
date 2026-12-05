/** Binary DXF group value representation shared by tokenizer and native writer.
 * R12 uses one-byte codes (255 + uint16 escape), R13+ uint16 codes.
 * Numeric values little endian. Strings NUL-terminated, chunks length-prefixed.
 */
export const BINARY_DXF_SIGNATURE='AutoCAD Binary DXF\r\n\x1a\0';
const inRange=(n,a,b)=>n>=a&&n<=b;
export function binaryGroupType(n){
 if(inRange(n,310,319)||n===1004)return 'chunk';
 if(inRange(n,10,59)||inRange(n,110,149)||inRange(n,210,239)||inRange(n,460,469)||inRange(n,1010,1059))return 'double';
 if(inRange(n,60,79)||inRange(n,170,179)||inRange(n,270,289)||inRange(n,370,389)||inRange(n,400,409)||inRange(n,1060,1070))return 'int16';
 if(inRange(n,90,99)||inRange(n,420,429)||inRange(n,440,459)||n===1071)return 'int32';
 if(inRange(n,160,169))return 'int64';
 if(inRange(n,290,299))return 'byte';
 return 'string';
}
export function binaryGroupCode(code,width){
 if(!Number.isInteger(code)||code<0||code>1071)throw Error('Invalid binary DXF group code '+code);
 if(width===1)return code<255?Uint8Array.of(code):Uint8Array.of(255,code&255,code>>8);
 if(width===2)return Uint8Array.of(code&255,code>>8);
 throw Error('Unknown binary group code width');
}
export function binaryValue(bytes,start,type){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const need=n=>{if(start+n>bytes.length)throw Error('Truncated binary group value');};
 if(type==='string'){
  const end=bytes.indexOf(0,start);if(end<0)throw Error('Unterminated binary string');
  return {value:null,valueEnd:end,end:end+1};
 }
 if(type==='chunk'){
  need(1);const n=bytes[start];need(1+n);
  return {value:Array.from(bytes.subarray(start+1,start+1+n),b=>b.toString(16).padStart(2,'0').toUpperCase()).join(''),valueEnd:start+1+n,end:start+1+n};
 }
 const size={double:8,int16:2,int32:4,int64:8,byte:1}[type];need(size);
 const v=type==='double'?view.getFloat64(start,true):type==='int16'?view.getInt16(start,true):type==='int32'?view.getInt32(start,true):type==='int64'?view.getBigInt64(start,true):view.getUint8(start);
 if(type==='double'&&!Number.isFinite(v))throw Error('Nonfinite binary DXF real');
 return {value:String(v),valueEnd:start+size,end:start+size};
}
export function encodeBinaryValue(code,value,encodeText){
 const type=binaryGroupType(code),s=String(value);
 if(type==='string'){if(s.includes('\0'))throw Error('NUL in binary DXF string');return encodeText(s);}
 if(type==='chunk'){
  if(!/^(?:[0-9a-fA-F]{2})*$/.test(s)||s.length>510)throw Error('Invalid binary DXF chunk');
  const a=new Uint8Array(s.length/2+1);a[0]=a.length-1;for(let j=1;j<a.length;j++)a[j]=parseInt(s.slice((j-1)*2,j*2),16);return a;
 }
 const size={double:8,int16:2,int32:4,int64:8,byte:1}[type],a=new Uint8Array(size),v=new DataView(a.buffer);
 if(type==='double'){const n=Number(s);if(!Number.isFinite(n)||!s.trim())throw Error('Invalid binary DXF real');v.setFloat64(0,n,true);}
 else{
  if(!/^[+-]?\d+$/.test(s.trim()))throw Error('Invalid binary DXF integer');
  const n=BigInt(s),lo=type==='byte'?0n:-(1n<<BigInt(size*8-1)),hi=type==='byte'?255n:(1n<<BigInt(size*8-1))-1n;
  if(n<lo||n>hi)throw Error('Binary DXF integer overflow: '+code);
  if(type==='int64')v.setBigInt64(0,n,true);else if(type==='int32')v.setInt32(0,Number(n),true);else if(type==='int16')v.setInt16(0,Number(n),true);else v.setUint8(0,Number(n));
 }
 return a;
}
export function joinByteChunks(chunks){const a=new Uint8Array(chunks.reduce((s,b)=>s+b.length,0));let p=0;for(const b of chunks){a.set(b,p);p+=b.length;}return a;}
