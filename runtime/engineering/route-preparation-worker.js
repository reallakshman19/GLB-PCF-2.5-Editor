import {prepareAuxiliaryCommand} from '../../editor/auxiliary-engineering-command.js';
import {routeDependencies} from '../../core/engineering/route-dependencies.js';
import {prepareRouteCommand} from '../../editor/scoped-route-command.js';
import {prepareNetworkTransaction} from '../../core/engineering/network-transaction.js';
import {RouteWorkingSetCache,routeRecordDelta} from '../../core/engineering/route-record-delta.js';
const cache=new RouteWorkingSetCache();
self.onmessage=({data:m})=>{
 try{
  const capture={...m.capture};
  if(m.prime){const route=capture.original;if(!route)throw Error('Missing warm route');const cacheToken=cache.put(route,m.id);if(cacheToken!=null)routeDependencies(route);self.postMessage({id:m.id,cacheToken});return;}
  if(capture.kind==='auxiliary'){const result=prepareAuxiliaryCommand(capture);for(const id of [...(result.collections.routes?.removed||[]),...(result.collections.routes?.upserts||[]).map(v=>v.id)])cache.remove(id);self.postMessage({id:m.id,result});return;}
  if(capture.kind==='network'){
   const result=prepareNetworkTransaction(capture);
   // Network results may have changed any cached route. Exact client object
   // tokens still protect correctness; discard changed working sets here.
   for(const route of result.routes||[])cache.remove(route.id);
   self.postMessage({id:m.id,result});return;
  }
  if(m.reuseToken!=null){
   capture.original=cache.get(capture.id,m.reuseToken);
   if(!capture.original){self.postMessage({id:m.id,error:'Preparation cache miss'});return;}
  }
  const result=prepareRouteCommand(capture),cacheToken=cache.put(result.route,m.id);
  if(capture.original)self.postMessage({id:m.id,result:{id:result.id,warnings:result.warnings,routeDelta:routeRecordDelta(capture.original,result.route)},cacheToken});
  else self.postMessage({id:m.id,result,cacheToken});
 }catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
};
