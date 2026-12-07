import {openProjectDb,persistProjectDelta,listProjects,loadProject} from './project-db.js';
import {parseProject,validateProject} from '../../core/engineering/project-format.js';
let database=null,tail=Promise.resolve();
const db=()=>database||(database=openProjectDb().catch(e=>{database=null;throw e;}));
self.onmessage=({data:m})=>{
 const run=async()=>{
  try{
   let result;
   if(m.type==='persist')result=await persistProjectDelta(await db(),m);
   else if(m.type==='list')result=await listProjects(await db());
   else if(m.type==='load')result=await loadProject(await db(),m.projectId);
   else if(m.type==='export'){const {serializeEngineeringExport}=await import('../../formats/engineering/export-snapshot.js');result=serializeEngineeringExport(m.kind,m.snapshot);}
   else if(m.type==='parse')result=parseProject(m.text);
   else if(m.type==='serialize'){validateProject(m.project);result=JSON.stringify(m.project);}
   else throw Error('Unknown project task');
   self.postMessage({id:m.id,result});
  }catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
 };
 tail=tail.then(run,run);
};
