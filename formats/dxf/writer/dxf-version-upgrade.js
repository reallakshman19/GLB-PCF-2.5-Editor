import {DxfTokenStream} from '../parser/dxf-token-stream.js';
import {convertDxfFormat} from './dxf-format-conversion.js';
/** Forward conversion in the modern DXF family, preserving the native tag graph.
 * This is a compatible-record upgrade, not an ACIS/proxy or application-schema converter.
 * UTF-8 targets avoid lossy codepage encoding. No arbitrary version downgrade.
 */
const VERSIONS=['AC1015','AC1018','AC1021','AC1024','AC1027','AC1032'];
export function upgradeDxfVersion(bytes,target,{format}={}){
 const stream=new DxfTokenStream(bytes),source=stream.acadVersion;
 const from=VERSIONS.indexOf(source),to=VERSIONS.indexOf(target);
 if(from<0||to<2||to<from)throw Error('Version export supports R2000 or later to R2007 or later, without downgrade');
 if(!['ascii','binary',undefined].includes(format))throw Error('Invalid export format');
 const outputFormat=format||(stream.binary?'binary':'ascii');
 if(source===target)return convertDxfFormat(bytes,outputFormat);
 const out=[];let header=false,sectionPending=false,variable='',versionCount=0;
 for(const token of stream.tokens){
  let value=token.value;
  if(token.code===0){
   const type=value.trim().toUpperCase();
   if(type==='SECTION'){sectionPending=true;header=false;}
   else if(type==='ENDSEC'){header=false;variable='';}
  }else if(sectionPending&&token.code===2){header=value.trim().toUpperCase()==='HEADER';sectionPending=false;}
  if(header&&token.code===9)variable=value.trim().toUpperCase();
  else if(header&&variable==='$ACADVER'&&token.code===1){value=target;versionCount++;}
  // $DWGCODEPAGE is a legacy declaration; Unicode DXF stores text as UTF-8.
  // Preserve declaration and other header fields, including opaque/custom ones.
  if(/[\r\n\0]/.test(value))throw Error('Embedded newline/NUL cannot be represented in textual DXF conversion');
  out.push(String(token.code),value);
 }
 if(versionCount!==1||stream.diagnostics.some(d=>d.severity==='error'))throw Error('Cannot convert malformed or ambiguous source DXF');
 const ascii=new TextEncoder().encode(out.join('\n')+'\n');
 return outputFormat==='binary'?convertDxfFormat(ascii,'binary'):ascii;
}
