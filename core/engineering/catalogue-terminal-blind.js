import {trimSegmentEndpoint} from './pipe-attachments.js';
import {createRouteNode} from '../../editor/route-contract.js';
import {inheritElevation} from '../../editor/route-elevation.js';
import {uid} from '../../editor/route-engine-utils.js';
export function insertTerminalBlind(route,payload,frame,layout,access){
 const endpoint=frame.b.id,idx=access.index,fail=warning=>({warnings:[warning+'; original host retained']});
 if(frame.b.fixed||frame.b.locked||payload.hasUnboundRouteComponents||(payload.protectedPorts||[]).includes(endpoint)||(idx.incident.get(endpoint)||[]).length!==1||(idx.byNode.get(endpoint)||[]).length)return fail('Blind closure requires an unconnected, unprotected outlet end');
 // Reuse the existing host trim/station remapping, retaining original span ID.
 const port=p=>inheritElevation(createRouteNode(uid('assembly-port'),p.x,p.y,p.z),frame.a,frame.b);
 const start=port(layout.parts[0].ep1),next=port(layout.parts[0].ep2),last=port(layout.parts[1].ep2);
 trimSegmentEndpoint(route,idx.segments.get(frame.segment.id),start,'to');
 route.nodes=route.nodes.filter(n=>n.id!==endpoint).concat(next,last);
 const ids=[start.id,next.id,last.id],records=layout.parts.map((p,i)=>({
  id:p.payload.id,type:p.payload.component,payload:{...p.payload,routeId:route.id},anchor:null,ports:i===2?{runIn:ids[i]}:{runIn:ids[i],runOut:ids[i+1]},
  lastPoint:i===2?p.ep1:{x:(p.ep1.x+p.ep2.x)/2,y:(p.ep1.y+p.ep2.y)/2,z:(p.ep1.z+p.ep2.z)/2},sourceSegmentId:frame.segment.id,geometryStatus:i===2?'CLOSED_END':'SPAN_MATCHED',placement:{mode:'terminal-assembly',nominalLengthMm:p.payload.length,installedLengthMm:p.payload.length},...(i===2?{closure:{kind:'ASSEMBLY_BLIND',thicknessMm:p.payload.length}}:{})
 }));
 route.engineering=(route.engineering||[]).concat(records);
 return {records,warnings:[...layout.warnings,'Blind has a single connectable inlet; physical back face is not a pipe port']};
}
