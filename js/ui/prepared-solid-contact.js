import {routeModelToComponents} from '../../editor/route-engine-utils.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
import {SolidCaptureSession} from '../renderer/solid-capture-session.js';
const captureSessions=new WeakMap();
// Explicit action only. Use prepared authority records, not viewport ghosts.
export async function inspectPreparedSolidContacts(before,prepared,clearanceMm,{renderer,referenceRoot,signal,isCurrent}){
 if(!Number.isFinite(clearanceMm)||clearanceMm<0)throw Error('Enter a nonnegative clearance');
 const current=()=>!signal.aborted&&isCurrent(),check=()=>{if(!current())throw new DOMException('Draft changed or analysis cancelled','AbortError');};check();
 const changedRoutes=new Map((prepared.routes||[]).map(r=>[r.id,r])),changedInline=new Map((prepared.components||[]).map(c=>[c.id,c]));
 const candidate={...before,routes:before.routes.map(r=>changedRoutes.get(r.id)||r),components:(before.components||[]).map(c=>changedInline.get(c.id)||c),connections:prepared.connections||before.connections};
 for(const [id,c] of changedInline)if(!candidate.components.some(x=>x.id===id))candidate.components.push(c);
 const prior=new Map(routeModelToComponents(before.routes.filter(r=>changedRoutes.has(r.id)),(before.components||[]).filter(c=>changedInline.has(c.id))).map(c=>[c.id,c]));
 const changed=routeModelToComponents([...changedRoutes.values()],[...changedInline.values()]).filter(c=>!prior.has(c.id)||JSON.stringify(c.geometry)!==JSON.stringify(prior.get(c.id).geometry)||JSON.stringify(c.attributes)!==JSON.stringify(prior.get(c.id).attributes)).map(c=>c.id);
 if(!changed.length)return {rows:[],changedSolids:0,excluded:[],unresolvedGeometry:[],scope:'No changed solid geometry'};
 // Capture cache retains detached mesh arrays. Worker messages clone rather than transfer these retained buffers.
 const settings=renderer._engineeringSettings?.get(),policy=Object.fromEntries(Object.entries(RUNTIME_SETTINGS).map(([k,v])=>[k,settings?.[k]??v.initial]));
 const domain=renderer._lastDomain;if(!domain?.buildMesh)throw Error('Physical piping domain unavailable');
 let capture=captureSessions.get(renderer);if(!capture){capture=new SolidCaptureSession();captureSessions.set(renderer,capture);}
 const snapshot=await capture.capture(routeModelToComponents(candidate.routes,candidate.components,candidate.guides),domain,referenceRoot,{isCurrent:current,policy,engineeringModel:candidate});check();const captureStats=snapshot.captureStats;delete snapshot.captureStats;
 const warnings=[...(snapshot.warnings||[])];if(candidate.reference?.kind==='glb'&&!referenceRoot)warnings.push('GLB reference mesh not available for draft capture');
 return new Promise((resolve,reject)=>{
  let worker,timer,poll,settled=false;
  const finish=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);clearInterval(poll);signal.removeEventListener('abort',abort);worker?.terminate();error?reject(error):resolve({...result,warnings,captureStats});};
  const abort=()=>finish(new DOMException('Draft solid analysis cancelled','AbortError'));
  signal.addEventListener('abort',abort,{once:true});
  try{check();worker=new Worker(new URL('../../runtime/engineering/solid-contact-worker.js',import.meta.url),{type:'module'});
   worker.onmessage=({data:m})=>{if(m.id!==1)return;if(!current())return abort();finish(m.error?Error(m.error):null,m.result);};
   worker.onerror=e=>finish(Error(e.message||'Draft contact worker unavailable'));
   timer=setTimeout(()=>finish(Error('Draft solid analysis timed out; editable route retained')),policy.solidContactTimeoutMs);
   poll=setInterval(()=>{if(!current())abort();},100);
   worker.postMessage({id:1,kind:'draft-contact',snapshot,changedIds:changed,cellSize:policy.solidContactCellMm/1000,options:{clearance:clearanceMm/1000,tolerance:policy.solidContactToleranceTenthsMicrometre*1e-7,maxPairs:policy.solidContactMaxPairs,maxRows:policy.solidContactMaxRows,maxCachedTriangles:policy.solidContactCachedTriangles}});
  }catch(e){finish(e);}
 });
}
