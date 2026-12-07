import {prepareRouteCommand} from '../../editor/scoped-route-command.js';
self.onmessage=({data:m})=>{
  try{self.postMessage({id:m.id,result:prepareRouteCommand(m.capture)});}
  catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
};
