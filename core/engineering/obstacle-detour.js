// Local obstacle-derived WCS doglegs. Engineering dimensions are explicit:
// host OD, known obstacle OD, requested clearance, selected fitting takeout,
// maximum offset and minimum residual straight. No invented pipe/fitting size.
import {pipeRadius,rerouteObstacleIndex,screenRerouteClearance,compareRerouteOrders} from './reroute-clearance.js';
import {catalogueRouteTakeouts,compatibleElbow} from './catalogue-route-plan.js';
import {physicalGeometryFields} from './physical-dimensions.js';
const axes=['x','y','z'],dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z),same=(a,b)=>dist(a,b)<=1e-6;
export function generateObstacleDetours(model,context,{clearanceMm,maxOffsetMm,minStraightMm,elbows={}}){
 if(![clearanceMm,maxOffsetMm,minStraightMm].every(Number.isFinite)||clearanceMm<0||maxOffsetMm<=0||minStraightMm<0)throw Error('Enter clearance, positive maximum offset and minimum residual straight in mm');
 const {route,segment,nodes:[a,b]}=context,radius=pipeRadius(route,segment),delta=axes.filter(k=>Math.abs(b[k]-a[k])>1e-6),warnings=[];
 const v={...route.spec,...segment.properties,custom:{...route.spec?.custom,...segment.properties?.custom}},spec={...physicalGeometryFields(v),size:String(v.size??'').replace(/^DN\s*/i,'')};
 const elbow=compatibleElbow(spec,elbows[90],90)?elbows[90]:null,t=elbow?.centerToEnd??0;
 if(!elbow)warnings.push('No compatible selected 90° catalogue elbow; generated bends remain unresolved.');
 if(radius===null)return {candidates:[],warnings:[...warnings,'Host physical outside diameter is unresolved; manual editing remains available.']};
 const {index,meta,maxRadius,unknown}=rerouteObstacleIndex(model),direct=screenRerouteClearance(model,context,[],clearanceMm,elbows),candidates=[],seen=new Set();
 function admit(label,points){
  const chain=[a,...points,b];if(chain.some((p,i)=>i&&same(p,chain[i-1])))return;
  const key=JSON.stringify(points.map(p=>axes.map(k=>p[k])));if(seen.has(key))return;seen.add(key);
  const screen=screenRerouteClearance(model,context,points,clearanceMm,elbows),takeouts=catalogueRouteTakeouts(spec,chain,elbows);
  const short=takeouts.spans.filter(s=>s.available<minStraightMm-1e-6||s.available<=1e-6).map(s=>s.index);
  candidates.push({label,points,...screen,shortSpans:short,knownPipeScreenClear:!screen.hits.length&&!short.length&&!screen.unknownPipe});
 }
 if(delta.length!==1){
  warnings.push('Non-axis-aligned original span: six WCS axis-order alternatives only; no obstacle-derived dogleg for this geometry.');
  for(const result of compareRerouteOrders(model,context,[],clearanceMm,elbows)){if(result.points.some(p=>dist(p,a)>dist(a,b)+maxOffsetMm))continue;admit(result.order,result.points);}
  warnings.push('Maximum offset bounds doglegs on axis-aligned spans only; review non-axis alternatives manually.');
 }else{
  const k=delta[0],sign=Math.sign(b[k]-a[k]),length=Math.abs(b[k]-a[k]),station=p=>sign*(p[k]-a[k]);
  const conflicts=new Set(direct.hits.filter(x=>x.routeId).map(x=>index.key(x.routeId,x.segmentId)));
  if(!conflicts.size)warnings.push('No known straight-pipe obstacle crosses the direct span at the requested clearance. No automatic detour is needed by this screen.');
  const obstacles=index.envelopeCandidates(a,b,radius+maxRadius+clearanceMm).filter(o=>conflicts.has(index.key(o.routeId,o.segmentId)));
  if(obstacles.length){
   let enter=Infinity,leave=-Infinity;
   for(const o of obstacles){const r=meta.get(index.key(o.routeId,o.segmentId)).radius,pad=r+radius+clearanceMm+t;enter=Math.min(enter,Math.min(station(o.a),station(o.b))-pad);leave=Math.max(leave,Math.max(station(o.a),station(o.b))+pad);}
   // Preserve both terminal tangents. If the obstacle consumes the available
   // approach length, no physically credible dogleg in this corridor is claimed.
   if(enter<t+minStraightMm||length-leave<t+minStraightMm||leave-enter<2*t+minStraightMm)warnings.push('Obstacle envelope leaves insufficient approach, departure or intermediate straight length for the selected fittings.');
   else for(const side of axes.filter(x=>x!==k))for(const direction of [-1,1]){
    let offset=2*t+minStraightMm;
    for(const o of obstacles){const r=meta.get(index.key(o.routeId,o.segmentId)).radius,pad=r+radius+clearanceMm+t;offset=Math.max(offset,Math.max(direction*(o.a[side]-a[side]),direction*(o.b[side]-a[side]))+pad);}
    if(!(offset>0)||offset>maxOffsetMm+1e-6)continue;
    const at=(s,d=0)=>({...a,[k]:a[k]+sign*s,[side]:a[side]+direction*d}),xyz=p=>Object.fromEntries(axes.map(k=>[k,p[k]]));
    admit(side.toUpperCase()+(direction>0?'+':'−')+' '+offset.toFixed(1)+' mm',[at(enter),at(enter,offset),at(leave,offset),at(leave)].map(xyz));
   }
  }
 }
 if(unknown)warnings.push(unknown+' pipe envelopes have unknown dimensions and are not cleared.');
 if(!candidates.length&&direct.hits.length)warnings.push('No generated alternative within the entered constraints. Increase the search offset, revise the corridor or draw a manual route.');
 candidates.sort((x,y)=>Number(y.knownPipeScreenClear)-Number(x.knownPipeScreenClear)||x.hits.length-y.hits.length||x.shortSpans.length-y.shortSpans.length||x.unresolvedCorners-y.unresolvedCorners||x.length-y.length||x.label.localeCompare(y.label));
 return {candidates,warnings};
}
