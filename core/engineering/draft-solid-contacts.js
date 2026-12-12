import {SolidContactGrid} from './solid-contact-index.js';
import {analyzeMeshContacts,contactEntityBounds} from './mesh-surface-contact.js';
// Exact prepared geometry. Never analyze unrelated pairs against one another.
export async function analyzeDraftContacts(snapshot,changedIds,cellSize,options={}){
 const changed=new Set(changedIds),grid=new SolidContactGrid(cellSize),entities=new Map(),invalid=[],unresolved=[];
 for(const [i,e] of snapshot.entities.entries()){
  if(entities.has(e.id))throw Error('Ambiguous solid occurrence identity '+e.id);
  const bounds=contactEntityBounds(e,snapshot.geometries);
  if(!bounds){invalid.push({id:e.id,reason:'Missing valid solid bounds'});continue;}
  entities.set(e.id,{...e,bounds});grid.upsert(e.id,bounds);
  if(e.volumeEligible===false)unresolved.push({id:e.id,reason:e.geometryBasis});
  if(i%1024===0)await options.yieldControl?.();
 }
 const touched=e=>changed.has(e.ownerId||e.id),padding=Math.max(options.tolerance??0,options.clearance??0);
 function* pairs(){
  for(const a of entities.values()){if(!touched(a))continue;
   for(const id of grid.query(a.bounds,padding)){
    const b=entities.get(id);if(a.id===id||(a.ownerId||a.id)===(b.ownerId||b.id)||touched(b)&&id<a.id)continue;
    yield [a,b];
   }
  }
 }
 const report=await analyzeMeshContacts(snapshot,{...options,includePipePairs:true,candidatePairs:pairs(),preparedObjectCount:entities.size});
 return {...report,changedSolids:[...entities.values()].filter(touched).length,excluded:[...report.excluded,...invalid],unresolvedGeometry:unresolved,scope:'changed draft solids against prepared candidate and existing model'};
}
