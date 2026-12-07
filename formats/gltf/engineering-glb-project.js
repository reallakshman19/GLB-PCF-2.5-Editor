import {createProject,validateProject} from '../../core/engineering/project-format.js';
const MAGIC=0x46546c67,JSON_CHUNK=0x4e4f534a;
const decoder=new TextDecoder(),encoder=new TextEncoder();
function read(buffer){
 const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(bytes.length<20||view.getUint32(0,true)!==MAGIC||view.getUint32(4,true)!==2||view.getUint32(8,true)!==bytes.length)throw Error('Invalid GLB header');
 const size=view.getUint32(12,true),end=20+size;
 if(view.getUint32(16,true)!==JSON_CHUNK||size%4||end>bytes.length)throw Error('Invalid GLB JSON chunk');
 return {bytes,end,json:JSON.parse(decoder.decode(bytes.subarray(20,end)))};
}
export function embedEngineeringProject(buffer,state){
 const {bytes,end,json}=read(buffer),project=createProject(state);
 // Export authored project only; external reference meshes remain visible
 // in the GLB geometry but are not part of the editable project.
 json.asset||={version:'2.0'};json.asset.extras={...json.asset.extras,engineeringProject:project};
 const raw=encoder.encode(JSON.stringify(json)),size=Math.ceil(raw.length/4)*4;
 const out=new Uint8Array(20+size+bytes.length-end),view=new DataView(out.buffer);
 view.setUint32(0,MAGIC,true);view.setUint32(4,2,true);view.setUint32(8,out.length,true);view.setUint32(12,size,true);view.setUint32(16,JSON_CHUNK,true);
 out.fill(32,20,20+size);out.set(raw,20);out.set(bytes.subarray(end),20+size);
 return out.buffer;
}
export function readEngineeringProject(buffer){
 const {json}=read(buffer),project=json.asset?.extras?.engineeringProject;
 return project?validateProject(project):null;
}
