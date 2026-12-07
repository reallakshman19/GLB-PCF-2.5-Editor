import {analyzeMeshContacts} from '../../core/engineering/mesh-surface-contact.js';
self.onmessage=async({data:m})=>{
 try{const result=await analyzeMeshContacts(m.snapshot,{yieldControl:()=>new Promise(r=>setTimeout(r,0))});self.postMessage({id:m.id,result});}
 catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
};
