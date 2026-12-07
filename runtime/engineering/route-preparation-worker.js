import {prepareRouteCommand} from '../../editor/scoped-route-command.js';
import {prepareNetworkTransaction} from '../../core/engineering/network-transaction.js';
// Single cached route result, not a second mutation authority. The client
// supplies a token only if that exact returned object was published locally.
let cached=null;
self.onmessage=({data:m})=>{
  try{
    const capture={...m.capture};
    if(capture.kind==='network'){cached=null;self.postMessage({id:m.id,result:prepareNetworkTransaction(capture)});return;}
    if(m.reuseToken!=null){
      if(cached?.token!==m.reuseToken||cached.route.id!==capture.id)throw Error('Preparation cache miss');
      capture.original=cached.route;
    }
    const result=prepareRouteCommand(capture);
    cached={token:m.id,route:result.route};
    self.postMessage({id:m.id,result,cacheToken:m.id});
  }catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
};
