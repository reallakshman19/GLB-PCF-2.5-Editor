import {RecoveryTransfer} from './recovery-transfer.js';
import {openProjectDb,persistProjectDelta,listProjects,loadProject} from './project-db.js';
import {parseProject,serializeProject} from '../../core/engineering/project-format.js';
let database=null,tail=Promise.resolve(),staged=null;
const db=()=>database||(database=openProjectDb().catch(e=>{database=null;throw e;}));
self.onmessage=({data:m})=>{
 const run=async()=>{
  try{
   let result;
   if(m.type==='persist')result=await persistProjectDelta(await db(),m);
   else if(m.type==='persistBegin'){staged={id:m.transferId,transfer:new RecoveryTransfer(m.header)};result={accepted:true};}
   else if(m.type==='persistCancel'){if(staged?.id===m.transferId)staged=null;result={cancelled:true};}
   else if(m.type==='persistPacket'||m.type==='persistCommit'){
    if(!staged||staged.id!==m.transferId)throw Error('Recovery transfer identity changed');
    if(m.type==='persistPacket'){staged.transfer.accept(m.packet);result={accepted:true};}
    else{const transfer=staged.transfer;staged=null;result=await persistProjectDelta(await db(),transfer.finish());}
   }
   else if(m.type==='list')result=await listProjects(await db());
   else if(m.type==='load')result=await loadProject(await db(),m.projectId);
   else if(m.type==='export'){const {serializeEngineeringExport}=await import('../../formats/engineering/export-snapshot.js');result=serializeEngineeringExport(m.kind,m.snapshot);}
   else if(m.type==='parse')result=parseProject(m.text);
   else if(m.type==='serialize')result=serializeProject(m.project,m.options);
   else throw Error('Unknown project task');
   self.postMessage({id:m.id,result});
  }catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
 };
 tail=tail.then(run,run);
};
