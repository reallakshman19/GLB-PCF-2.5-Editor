import {EngineeringEntityStore} from '../../core/engineering/entity-store.js';
const store=new EngineeringEntityStore();
let session=null;
self.onmessage=({data:m})=>{
  try{
    if(session===null)session=m.session;
    if(session!==m.session)throw Error('Engineering session mismatch');
    let result;
    switch(m.type){
      case 'commit':result=store.commit(m.changes,m.expected);break;
      case 'undo':result=store.undo();break;
      case 'redo':result=store.redo();break;
      case 'get':result={value:store.get(m.entityId),version:store.version(m.entityId)};break;
      case 'dependents':result=store.dependents(m.ids);break;
      default:throw Error('Unknown engineering command');
    }
    self.postMessage({id:m.id,session,revision:store.revision,result});
  }catch(e){self.postMessage({id:m.id,session,revision:store.revision,error:String(e.message||e)});}
};
