import {parseProject,serializeProject} from '../../core/engineering/project-format.js';
// Explicit file conversion never waits behind IndexedDB recovery transactions.
self.onmessage=async({data:m})=>{
 try{
  const started=performance.now();let result,transfer=[];
  if(m.type==='parse')result=parseProject(m.text);
  else if(m.type==='serialize')result=serializeProject(m.project,m.options);
  else if(m.type==='export'||m.type==='exportFile'){if(m.kind==='pcf'){const {serializeEngineeringPcf,serializeEngineeringPcfFile}=await import('../../formats/engineering/export-pcf.js');result=m.type==='exportFile'?serializeEngineeringPcfFile(m.snapshot,m.chunkBlocks,{parts:m.parts===true}):serializeEngineeringPcf(m.snapshot);}else if(m.kind==='dxf'){const {serializeEngineeringDxf}=await import('../../formats/engineering/export-dxf.js');result=serializeEngineeringDxf(m.snapshot);}else if(m.kind==='uxml'){const {serializeEngineeringUxml,serializeEngineeringUxmlFile}=await import('./generated-uxml-export.js');result=m.type==='exportFile'?serializeEngineeringUxmlFile(m.snapshot):serializeEngineeringUxml(m.snapshot);}else throw Error('Unsupported engineering export');result={...result,transport:'worker'};if(m.type==='exportFile'&&!result.blob){if(Array.isArray(result.fileParts))transfer=result.fileParts;else if(result.bytes instanceof ArrayBuffer)transfer=[result.bytes];else{const {text,...metadata}=result;const bytes=new TextEncoder().encode(text).buffer;result={...metadata,bytes};transfer=[bytes];}}}
  else if(m.type==='embedGlb'){const {embedEngineeringProject}=await import('../../formats/gltf/engineering-glb-project.js');result=embedEngineeringProject(m.buffer,m.state,m.options);transfer=[result];}
  else if(m.type==='readGlb'){const {readEngineeringProject}=await import('../../formats/gltf/engineering-glb-project.js');result=readEngineeringProject(m.buffer);const bytes=result?.project?.model?.reference?.bytes;if(bytes instanceof ArrayBuffer)transfer=[bytes];}
  else throw Error('Unsupported engineering I/O operation');
  self.postMessage({id:m.id,result,timing:{workerMs:performance.now()-started,replyAt:performance.timeOrigin+performance.now()}},transfer);
 }catch(e){self.postMessage({id:m.id,error:(e.name||'Error')+': '+String(e.message||e)});}
};
