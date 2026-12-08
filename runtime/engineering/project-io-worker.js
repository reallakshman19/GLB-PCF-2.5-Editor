import {parseProject,serializeProject} from '../../core/engineering/project-format.js';
// Explicit file conversion never waits behind IndexedDB recovery transactions.
self.onmessage=async({data:m})=>{
 try{
  let result;
  if(m.type==='parse')result=parseProject(m.text);
  else if(m.type==='serialize')result=serializeProject(m.project,m.options);
  else if(m.type==='export'){const {serializeEngineeringExport}=await import('../../formats/engineering/export-snapshot.js');result=serializeEngineeringExport(m.kind,m.snapshot);}
  else throw Error('Unsupported engineering I/O operation');
  self.postMessage({id:m.id,result});
 }catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
};
