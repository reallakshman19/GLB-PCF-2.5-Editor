import {analyzeMeshContacts,triangles} from '../../core/engineering/mesh-surface-contact.js';
import {solidMeshBoolean,booleanMeshObj} from '../../core/engineering/solid-mesh-boolean.js';
let snapshot=null;
self.onmessage=async({data:m})=>{
 try{
  if(m.kind==='boolean'){
   const a=snapshot?.entities.find(e=>e.id===m.a),b=snapshot?.entities.find(e=>e.id===m.b);
   if(!a||!b||a.volumeEligible===false||b.volumeEligible===false)throw Error('Physical source pair unavailable; original model unchanged');
   const result=solidMeshBoolean(triangles(a,snapshot.geometries),triangles(b,snapshot.geometries),m.operation,m.options);
   if(!result.complete){self.postMessage({id:m.id,warning:result.warning});return;}
   self.postMessage({id:m.id,obj:booleanMeshObj(result,m.operation),volumeM3:result.volumeM3,triangles:result.indices.length/3});return;
  }
  snapshot=m.snapshot;
  const result=await analyzeMeshContacts(snapshot,{yieldControl:()=>new Promise(r=>setTimeout(r,0))});self.postMessage({id:m.id,result});
 }catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
};
