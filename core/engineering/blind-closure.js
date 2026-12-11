import {routeNode,routeSegment} from './route-dependencies.js';
// A blind has one connected fluid port and a non-connectable physical back face.
// Existing downstream pipe and all its identities remain untouched.
export function closeFittingInlet(route,old,next,index){
 const fail=reason=>({ok:false,reason}),a=routeNode(route,old.ports?.runIn,index),b=routeNode(route,old.ports?.runOut,index),thickness=Number(next.payload.flangeThicknessMm);
 if(!a||!b||old.ports.branch||!['VALVE','FLANGE'].includes(old.type))return fail('Closure requires an existing two-port valve or flange without branch');
 const length=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);
 if(!(Number.isFinite(thickness)&&thickness>0&&thickness<=length))return fail('Blind plate thickness missing or exceeds original gap');
 if(old.payload?.size&&next.payload.size&&String(old.payload.size)!==String(next.payload.size))return fail('Blind nominal size differs from existing inlet');
 const incident=index.incident.get(a.id)||[],s=incident.length===1&&routeSegment(route,incident[0],index),other=s&&routeNode(route,s.from===a.id?s.to:s.from,index);
 if(!other)return fail('Blind inlet requires one adjacent pipe');
 const axis={x:(b.x-a.x)/length,y:(b.y-a.y)/length,z:(b.z-a.z)/length},v=[a.x-other.x,a.y-other.y,a.z-other.z],l=Math.hypot(...v);
 if(!(l>0&&Math.abs((v[0]*axis.x+v[1]*axis.y+v[2]*axis.z)/l-1)<1e-8))return fail('Blind inlet pipe direction differs from fitting axis');
 const record={...next,ports:{runIn:a.id},lastPoint:{x:a.x,y:a.y,z:a.z},closure:{kind:'BLIND_INLET',thicknessMm:thickness},geometryStatus:'CLOSED_END',placement:{mode:'close-inlet',nominalLengthMm:thickness,installedLengthMm:thickness}};
 record.payload={...record.payload,length:thickness};delete record.warning;delete record.branchDirection;
 return {ok:true,record,warnings:['Blind closes inlet only; former outlet pipe remains a separate open endpoint']};
}
