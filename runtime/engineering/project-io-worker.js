import {parseProject,serializeProject} from '../../core/engineering/project-format.js';
// Explicit file conversion never waits behind IndexedDB recovery transactions.
self.onmessage=async({data:m})=>{
 try{
  let result,transfer=[];
  if(m.type==='parse')result=parseProject(m.text);
  else if(m.type==='serialize')result=serializeProject(m.project,m.options);
  else if(m.type==='export'||m.type==='exportFile'){const {serializeEngineeringExport}=await import('../../formats/engineering/export-snapshot.js');result=serializeEngineeringExport(m.kind,m.snapshot);if(m.type==='exportFile'){const {text,...metadata}=result;const bytes=new TextEncoder().encode(text).buffer;result={...metadata,bytes};transfer=[bytes];}}
  else if(m.type==='embedGlb'){const {embedEngineeringProject}=await import('../../formats/gltf/engineering-glb-project.js');result=embedEngineeringProject(m.buffer,m.state,m.options);transfer=[result];}
  else if(m.type==='readGlb'){const {readEngineeringProject}=await import('../../formats/gltf/engineering-glb-project.js');result=readEngineeringProject(m.buffer);const bytes=result?.project?.model?.reference?.bytes;if(bytes instanceof ArrayBuffer)transfer=[bytes];}
  else throw Error('Unsupported engineering I/O operation');
  self.postMessage({id:m.id,result},transfer);
 }catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
};
