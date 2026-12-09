import {buildSolidGeometryPacket} from './solid-geometry-packet.js';
self.onmessage=({data:m})=>{
 try{if(!['solidGeometry','renderGeometry'].includes(m.type))throw Error('Unsupported geometry operation');const started=performance.now(),{records,transfers}=buildSolidGeometryPacket(m.components,m.policy,{render:m.type==='renderGeometry'});const done=performance.now();self.postMessage({id:m.id,result:records,timing:{workerMs:done-started,replyAt:performance.timeOrigin+done}},transfers);}
 catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
};
