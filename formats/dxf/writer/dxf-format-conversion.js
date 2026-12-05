import {DxfTokenStream} from '../parser/dxf-token-stream.js';
import {BINARY_DXF_SIGNATURE,binaryGroupType,binaryGroupCode,encodeBinaryValue,joinByteChunks} from '../dxf-binary-tags.js';
import { dxfVersionNumber } from '../native-units.js';
/** Explicit same-version representation conversion of every lexical group, including unknown records.
 * Text value bytes are reused in the original codepage. Native Save is separate and byte-preserving.
 */
export function convertDxfFormat(bytes,format){
 if(!['ascii','binary'].includes(format))throw Error('Use ascii or binary DXF format');
 const stream=new DxfTokenStream(bytes);
 if(stream.diagnostics.some(d=>d.severity==='error'))throw Error('Cannot transcode malformed DXF groups');
 if(stream.binary===(format==='binary'))return stream.originalBytes;
 const ascii=s=>Uint8Array.from(String(s),c=>c.charCodeAt(0)),lf=Uint8Array.of(10),nul=Uint8Array.of(0);
 const ver=dxfVersionNumber(stream.acadVersion),width=ver!==null&&ver<1012?1:2;
 const chunks=format==='binary'?[ascii(BINARY_DXF_SIGNATURE)]:[];
 for(const t of stream.tokens){
  const type=binaryGroupType(t.code),value=t.value,raw=stream.byteSlice(t.valueStart,t.valueEnd);
  if(format==='binary'){
   chunks.push(binaryGroupCode(t.code,width));
   if(type==='string'){if(raw.includes(0))throw Error('NUL in source text group '+t.code);chunks.push(raw,nul);}
   else chunks.push(encodeBinaryValue(t.code,value,()=>{throw Error('Unexpected string encoder');}));
  }else{
   chunks.push(ascii(t.code),lf);
   if(type==='string'){
    if(raw.includes(10)||raw.includes(13))throw Error('Binary string contains literal newline at group '+t.code);
    chunks.push(raw);
   }else chunks.push(ascii(value));
   chunks.push(lf);
  }
 }
 return joinByteChunks(chunks);
}
