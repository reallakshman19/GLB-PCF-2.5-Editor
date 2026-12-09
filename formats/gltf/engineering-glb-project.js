import {binaryGlbReference,glbReferenceBytes} from '../../core/engineering/glb-reference.js';
import {packPortableProject,unpackPortableProject} from '../../core/engineering/portable-project-encoding.js';
import {createProject,validateProject,portableProjectHistory} from '../../core/engineering/project-format.js';
const MAGIC=0x46546c67,JSON_CHUNK=0x4e4f534a,REFERENCE_CHUNK=0x46455245; // EREF, optional GLB application chunk
const decoder=new TextDecoder(),encoder=new TextEncoder();
function read(buffer){
 const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(bytes.length<20||view.getUint32(0,true)!==MAGIC||view.getUint32(4,true)!==2||view.getUint32(8,true)!==bytes.length)throw Error('Invalid GLB header');
 const size=view.getUint32(12,true),end=20+size;
 if(view.getUint32(16,true)!==JSON_CHUNK||size%4||end>bytes.length)throw Error('Invalid GLB JSON chunk');
 const chunks=[];for(let i=end;i<bytes.length;){if(i+8>bytes.length)throw Error('Truncated GLB chunk');const length=view.getUint32(i,true),type=view.getUint32(i+4,true),stop=i+8+length;if(length%4||stop>bytes.length)throw Error('Invalid GLB chunk');chunks.push({type,raw:bytes.subarray(i,stop),data:bytes.subarray(i+8,stop)});i=stop;}
 return {bytes,end,chunks,json:JSON.parse(decoder.decode(bytes.subarray(20,end)))};
}
export function embedEngineeringProject(buffer,state,{compact=false}={}){
 const {chunks,json}=read(buffer);let project=createProject(state),asset=null;if(project.history)project={...project,history:portableProjectHistory(project.history)};
 if(project.model.reference?.kind==='glb'){const ref=project.model.reference;asset=glbReferenceBytes(ref);project={...project,model:{...project.model,reference:{kind:'glb',name:ref.name,chunk:'EREF',byteLength:asset.byteLength}}};}
 // Persist the authored project and its independent source reference record.
 json.asset||={version:'2.0'};json.asset.extras={...json.asset.extras,engineeringProject:compact?packPortableProject(project):project};
 const raw=encoder.encode(JSON.stringify(json)),size=Math.ceil(raw.length/4)*4;
 const retained=chunks.filter(c=>c.type!==REFERENCE_CHUNK),assetSize=asset?Math.ceil(asset.byteLength/4)*4:0;
 const out=new Uint8Array(20+size+retained.reduce((n,c)=>n+c.raw.length,0)+(asset?8+assetSize:0)),view=new DataView(out.buffer);
 view.setUint32(0,MAGIC,true);view.setUint32(4,2,true);view.setUint32(8,out.length,true);view.setUint32(12,size,true);view.setUint32(16,JSON_CHUNK,true);
 out.fill(32,20,20+size);out.set(raw,20);let offset=20+size;for(const c of retained){out.set(c.raw,offset);offset+=c.raw.length;}
 if(asset){view.setUint32(offset,assetSize,true);view.setUint32(offset+4,REFERENCE_CHUNK,true);out.set(asset,offset+8);}
 return out.buffer;
}
function validateEmbeddedProject(raw,referenceWarning=null){
 const decoded=unpackPortableProject(raw),result=validateProject(decoded.project);result.warnings.push(...decoded.warnings);if(referenceWarning)result.warnings.push(referenceWarning);return result;
}
export function readEngineeringProject(buffer){
 const {json,chunks}=read(buffer);let project=json.asset?.extras?.engineeringProject;if(!project)return null;
 const ref=project.model?.reference;if(ref?.chunk==='EREF'){const assets=chunks.filter(c=>c.type===REFERENCE_CHUNK);try{if(assets.length!==1||!Number.isSafeInteger(ref.byteLength)||ref.byteLength<20||ref.byteLength>assets[0].data.byteLength||assets[0].data.byteLength-ref.byteLength>3)throw Error('Missing binary GLB reference chunk');project={...project,model:{...project.model,reference:binaryGlbReference(ref.name,assets[0].data.subarray(0,ref.byteLength))}};}catch(e){const model={...project.model};delete model.reference;return validateEmbeddedProject({...project,model},'Reference unavailable: '+e.message);}}
 return validateEmbeddedProject(project);
}
