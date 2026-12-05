import {encodeDxfText} from './dxf-encoding.js';
import {binaryGroupType,binaryGroupCode,encodeBinaryValue,joinByteChunks} from '../dxf-binary-tags.js';
export function encodeNativeValue(code,value,stream){
 if(stream.binary)return encodeBinaryValue(code,value,s=>encodeDxfText(s,stream.encoding));
 return encodeDxfText(String(value),stream.encoding);
}
/** Accept existing writer's complete textual group pairs; convert only newly generated tags.
 * Never transcode opaque original source byte slices.
 */
export function encodeNativeTagBlock(text,stream){
 if(!stream.binary)return encodeDxfText(text,stream.encoding);
 const lines=String(text).split(/\r\n|\r|\n/);if(lines.at(-1)==='')lines.pop();
 if(lines.length%2)throw Error('Incomplete generated DXF group pair');
 const chunks=[];
 for(let i=0;i<lines.length;i+=2){
  if(!/^\d+$/.test(lines[i].trim()))throw Error('Invalid generated DXF group code');
  const code=Number(lines[i].trim());
  chunks.push(binaryGroupCode(code,stream.binaryCodeWidth),encodeNativeValue(code,lines[i+1],stream));
  if(binaryGroupType(code)==='string')chunks.push(Uint8Array.of(0));
 }
 return joinByteChunks(chunks);
}
