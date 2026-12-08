import {buildSolidGeometryPacket} from './solid-geometry-packet.js';
self.onmessage=({data:m})=>{
 try{if(!['solidGeometry','renderGeometry'].includes(m.type))throw Error('Unsupported geometry operation');const {records,transfers}=buildSolidGeometryPacket(m.components,m.policy,{render:m.type==='renderGeometry'});self.postMessage({id:m.id,result:records},transfers);}
 catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}
};
