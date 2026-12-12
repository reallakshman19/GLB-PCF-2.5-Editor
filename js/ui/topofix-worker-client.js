// Revision-scoped worker. Only changed immutable records cross the boundary
// after the initial seed; worker route projection cache retains unchanged rows.
export function createTopoFixWorker(){
 let worker=null,previous=null,revision=0,id=0,pending=null;
 function cancel(){worker?.terminate();worker=null;previous=null;revision=0;if(pending){pending.reject(new DOMException('TopoFix analysis cancelled','AbortError'));pending=null;}}
 function ensure(){if(worker)return;worker=new Worker(new URL('../../runtime/engineering/topofix-worker.js',import.meta.url),{type:'module'});worker.onmessage=({data:m})=>{if(!pending||m.id!==pending.id)return;const p=pending;pending=null;if(m.error||m.revision!==revision){cancel();p.reject(Error(m.error||'TopoFix worker revision mismatch'));}else p.resolve(m.result);};worker.onerror=e=>{const p=pending;pending=null;cancel();p?.reject(Error(e.message||'TopoFix worker unavailable'));};}
 function delta(old,next){const map=new Map(old.map(r=>[r.id,r])),ids=new Set(next.map(r=>r.id));return {removed:old.filter(r=>!ids.has(r.id)).map(r=>r.id),changed:next.filter(r=>map.get(r.id)!==r),order:next.map(r=>r.id)};}
 function scan(model,limit,shortLimit=null,includeEnvelopes=false){if(pending)cancel();ensure();const next={routes:model.routes,components:model.components||[],connections:model.connections||[],guides:model.guides||[],uxmlSource:model.uxmlSource},message={id:++id,limit,shortLimit,includeEnvelopes,revision:revision+1};if(!previous)message.seed=next;else{message.base=revision;message.delta={routes:delta(previous.routes,next.routes),components:delta(previous.components,next.components),values:Object.fromEntries(['connections','guides','uxmlSource'].filter(k=>previous[k]!==next[k]).map(k=>[k,next[k]]))};}previous=next;revision++;return new Promise((resolve,reject)=>{pending={id:message.id,resolve,reject};try{worker.postMessage(message);}catch(e){pending=null;cancel();reject(e);}});}
 return {scan,cancel,dispose:cancel};
}
