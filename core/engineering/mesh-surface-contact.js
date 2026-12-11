import {materialEnvelopeIntersection} from './contact-volume-bounds.js';
import {contactIntent,assessContact} from './contact-assessment.js';
import {contactConnectionPredicate} from './authored-port-index.js';
import {signedShellIntersectionVolume} from './signed-shell-intersection.js';
import {estimateNonconvexOverlap} from './nonconvex-overlap-estimate.js';
import {convexIntersectionVolume} from './convex-solid-intersection.js';
import {materialShells} from './material-shell-topology.js';
import {closedShellGroups,pointInClosedShell,containsBounds} from './closed-shell-containment.js';
import {triangleDistanceSquared,boundsDistanceSquared} from './mesh-clearance.js';
import {triangleContact} from './triangle-boundary-contact.js';
export {triangleContact} from './triangle-boundary-contact.js';
const axes=[0,1,2];
function empty(){return [Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];}
function extend(b,p){for(let i=0;i<3;i++){b[i]=Math.min(b[i],p[i]);b[i+3]=Math.max(b[i+3],p[i]);}return b;}
function merge(a,b){return extend(extend(a,b.slice(0,3)),b.slice(3));}
const overlap=(a,b,t)=>axes.every(i=>a[i]<=b[i+3]+t&&b[i]<=a[i+3]+t);
function transform(m,x,y,z){return [m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14]];}
function transformBounds(g,m){
 const b=empty(),p=g.bounds;
 for(const x of [p[0],p[3]])for(const y of [p[1],p[4]])for(const z of [p[2],p[5]])extend(b,transform(m,x,y,z));
 return b;
}
export function contactEntityBounds(e,geometries){const b=empty();for(const part of e.parts){const g=geometries[part.geometry];if(!g||!g.bounds?.every(Number.isFinite)||!part.matrix?.every(Number.isFinite))return null;merge(b,transformBounds(g,part.matrix));}return b.every(Number.isFinite)?b:null;}
function makeTree(items,leafSize=12){
 const b=empty();for(const item of items)merge(b,item.bounds);
 if(items.length<=leafSize)return {bounds:b,items};
 const axis=axes.reduce((best,i)=>b[i+3]-b[i]>b[best+3]-b[best]?i:best,0);
 items.sort((a,c)=>a.bounds[axis]+a.bounds[axis+3]-c.bounds[axis]-c.bounds[axis+3]);
 const mid=items.length>>1;return {bounds:b,left:makeTree(items.slice(0,mid),leafSize),right:makeTree(items.slice(mid),leafSize)};
}
function* query(node,b,tolerance){
 if(!overlap(node.bounds,b,tolerance))return;
 if(node.items){for(const item of node.items)if(overlap(item.bounds,b,tolerance))yield item;}
 else{yield* query(node.left,b,tolerance);yield* query(node.right,b,tolerance);}
}
export function triangles(entity,geometries){
 const out=[];
 for(const part of entity.parts){
  const g=geometries[part.geometry],p=g.positions,idx=g.indices,m=part.matrix;
  const count=idx?idx.length:p.length/3;
  const vertex=k=>{const i=(idx?idx[k]:k)*3;return transform(m,p[i],p[i+1],p[i+2]);};
  for(let k=0;k+2<count;k+=3){
   const points=[vertex(k),vertex(k+1),vertex(k+2)],bounds=empty();for(const p of points)extend(bounds,p);
   if(bounds.every(Number.isFinite))out.push({points,bounds});
  }
 }
 return out;
}
export async function analyzeMeshContacts(snapshot,{tolerance=1e-7,maxPairs=100000,maxTriangleTests=2000000,maxRows=2000,maxCachedTriangles=250000,maxVolumePairs=128,maxVolumeWork=1000000,maxEstimatePairs=8,maxEstimateWork=500000,maxSignedVolumeWork=500000,yieldControl=async()=>{},candidatePairs=null,preparedObjectCount=0,onPair=null,includePipePairs=false,clearance=0}={}){
 const connected=contactConnectionPredicate(snapshot.connectionPairs);
 const geometries=snapshot.geometries,entities=[],rows=[],counts={},invalid=[],unresolvedGeometry=[];
 if(!candidatePairs)for(const [i,e] of snapshot.entities.entries()){
  const bounds=contactEntityBounds(e,geometries);
  if(bounds){entities.push({...e,bounds,index:i});if(e.volumeEligible===false)unresolvedGeometry.push({id:e.id,reason:e.geometryBasis||'Physical material dimensions unresolved'});}else invalid.push({id:e.id,reason:'Invalid or absent physical mesh bounds'});
  if(i%1024===0)await yieldControl();
 }
 const tree=candidatePairs?null:makeTree(entities.slice(),16),cache=new Map();let cacheSize=0,pairs=0,triangleTests=0,partial=false,omittedRows=0,containmentUnchecked=0,volumeUnchecked=0,volumePairs=0;const volumeBudget={remaining:maxVolumeWork},estimateBudget={remaining:maxEstimateWork},signedBudget={remaining:maxSignedVolumeWork};let estimatePairs=0;
 function treeFor(e){
  if(cache.has(e)){const v=cache.get(e);cache.delete(e);cache.set(e,v);return v.tree;}
  const t=triangles(e,geometries);const value=makeTree(t.slice());value.triangles=t;
  if(t.length<=maxCachedTriangles){while(cache.size&&cacheSize+t.length>maxCachedTriangles){const key=cache.keys().next().value;cacheSize-=cache.get(key).count;cache.delete(key);}cache.set(e,{tree:value,count:t.length});cacheSize+=t.length;}
  return value;
 }
 async function consume(){if(++triangleTests>maxTriangleTests){partial=true;return false;}if(triangleTests%4096===0)await yieldControl();return true;}
 function topology(tree){
  if(Object.hasOwn(tree,'topology'))return tree.topology;
  const groups=closedShellGroups(tree.triangles,tolerance);if(!groups)return tree.topology=null;
  try{return tree.topology=materialShells(groups,{eps:tolerance,consume(n){triangleTests+=n;if(triangleTests>maxTriangleTests){partial=true;throw Error('Contact work budget exhausted');}}});}catch{return tree.topology=null;}
 }
 async function enclosed(outer,inner){
  // A disconnected inner assembly can overlap an exterior shell even
  // when its aggregate bounding box extends outside the other object.
  if(!overlap(outer.bounds,inner.bounds,tolerance))return null;
  const a=topology(outer),b=topology(inner);if(!a||!b){containmentUnchecked++;return null;}
  let inside=0,unknown=0;
  for(const shell of b.boundaries){
   if(!containsBounds(a.bounds,shell.bounds,tolerance))continue;
   const result=await pointInClosedShell(shell.rows[0].points[0],a.rows,{tolerance,consume});
   if(result===null){unknown++;containmentUnchecked++;}else if(result)inside++;
  }
  return inside?{all:inside===b.boundaries.length&&!unknown}:null;
 }
 async function contact(a,b){
  const pending=[[a,b]];
  while(pending.length){
   const [x,y]=pending.pop();if(!overlap(x.bounds,y.bounds,tolerance))continue;
   if(x.items&&y.items){
    for(const p of x.items)for(const q of y.items){
     if(!overlap(p.bounds,q.bounds,tolerance))continue;
     if(!await consume())return false;
     if(triangleContact(p.points,q.points,tolerance))return true;
    }
   }else if(x.items){pending.push([x,y.left],[x,y.right]);}
   else if(y.items){pending.push([x.left,y],[x.right,y]);}
   else{pending.push([x.left,y.left],[x.left,y.right],[x.right,y.left],[x.right,y.right]);}
  }
  return false;
 }
 async function nearest(a,b){
  let best=clearance*clearance,found=false;const stack=[[a,b]];
  while(stack.length){const [x,y]=stack.pop();if(boundsDistanceSquared(x.bounds,y.bounds)>best)continue;
   if(!await consume())return null;
   if(x.items&&y.items){for(const p of x.items)for(const q of y.items){if(boundsDistanceSquared(p.bounds,q.bounds)>best)continue;if(!await consume())return null;const d=triangleDistanceSquared(p.points,q.points);if(d<=best){best=d;found=true;}}}
   else if(x.items)stack.push([x,y.left],[x,y.right]);else if(y.items)stack.push([x.left,y],[x.right,y]);else stack.push([x.left,y.left],[x.left,y.right],[x.right,y.left],[x.right,y.right]);
  }return found?Math.sqrt(best):null;
 }
 function* candidates(){
  if(candidatePairs){yield* candidatePairs;return;}
  for(const a of entities){
   if(!includePipePairs&&a.type==='PIPE')continue;
   for(const b of query(tree,a.bounds,Math.max(tolerance,clearance))){
    if(a.index===b.index||((includePipePairs||b.type!=='PIPE')&&b.index<a.index)||(a.ownerId||a.id)===(b.ownerId||b.id))continue;
    yield [a,b];
   }
  }
 }
 outer:for(const [a,b] of candidates()){
   if(++pairs>maxPairs){partial=true;break outer;}
   const before={containmentUnchecked,volumeUnchecked,volumePairs},startRows=rows.length;
   if(pairs%256===0)await yieldControl();
   const ta=treeFor(a),tb=treeFor(b),surface=await contact(ta,tb);
   const intent=contactIntent(a,b,connected);let code=null,containedId=null,clearanceM=null;
   if(surface)code=intent!=='NO_EXPLICIT_CONNECTION'?'CONNECTED_SURFACE_CONTACT':'MESH_SURFACE_CONTACT';
   else if(!partial){const ab=await enclosed(ta,tb);if(ab){code=ab.all?'MESH_CONTAINMENT':'MESH_PARTIAL_CONTAINMENT';containedId=b.id;}else if(!partial){const ba=await enclosed(tb,ta);if(ba){code=ba.all?'MESH_CONTAINMENT':'MESH_PARTIAL_CONTAINMENT';containedId=a.id;}}}
   if(!code&&!partial&&clearance>0){clearanceM=await nearest(ta,tb);if(clearanceM!==null)code='MESH_CLEARANCE';}
   if(code){const physical=a.volumeEligible!==false&&b.volumeEligible!==false;if(!physical)code=clearanceM!==null?'SCHEMATIC_ENVELOPE_CLEARANCE':'SCHEMATIC_ENVELOPE_CONTACT';counts[code]=(counts[code]||0)+1;let intersectionVolumeM3=null,intersectionBasis=null;if(clearanceM===null&&physical&&volumePairs<maxVolumePairs&&volumeBudget.remaining>0){volumePairs++;intersectionVolumeM3=convexIntersectionVolume(ta.triangles,tb.triangles,{tolerance,budget:volumeBudget});if(intersectionVolumeM3!==null)intersectionBasis='convex tessellation clipping';else if(signedBudget.remaining>0){intersectionVolumeM3=await signedShellIntersectionVolume(ta.triangles,tb.triangles,{tolerance,budget:signedBudget,yieldControl});if(intersectionVolumeM3!==null)intersectionBasis='signed tetrahedral tessellation integration';}}const envelope=clearanceM===null&&physical?materialEnvelopeIntersection(ta.bounds,tb.bounds):null;if(intersectionVolumeM3===null&&envelope?.zero){intersectionVolumeM3=0;intersectionBasis='disjoint tessellated bounding interiors';}let intersectionEstimate=null;if(clearanceM===null&&physical&&intersectionVolumeM3===null&&estimatePairs<maxEstimatePairs&&estimateBudget.remaining>0){estimatePairs++;intersectionEstimate=await estimateNonconvexOverlap(ta.triangles,tb.triangles,{tolerance,budget:estimateBudget,yieldControl});}if(intersectionVolumeM3===null&&intersectionEstimate?.upperM3===0&&intersectionEstimate.lowerM3===0){intersectionVolumeM3=0;intersectionBasis='zero upper bound from closed-shell estimate';}if(clearanceM===null&&intersectionVolumeM3===null)volumeUnchecked++;if(rows.length<maxRows){const row={code,intent,geometryBasis:a.geometryBasis??null,otherGeometryBasis:b.geometryBasis??null,ownerId:a.ownerId??a.id,otherOwnerId:b.ownerId??b.id,routeId:a.routeId??null,otherRouteId:b.routeId??null,entityId:a.id,otherId:b.id,type:a.type,otherType:b.type,...(containedId?{containedId}:{}),intersectionVolumeM3,...(clearanceM!==null?{clearanceM}:{}),...(!physical?{volumeReason:'Physical material dimensions unresolved; display-envelope contact only'}:{}),...(intersectionBasis?{intersectionBasis}:{}),...(intersectionEstimate?{intersectionEstimate}:{}),...(clearanceM===null&&physical&&intersectionVolumeM3===null?{intersectionUncertaintyReason:intersectionEstimate?'Closed-shell estimate is bounded, not an exact intersection volume':'Exact intersection unavailable (closed-shell validity, numerical conditioning or work budget)',...(envelope&&!envelope.zero?{envelopeOverlapUpperM3:envelope.upperM3}:{})}:{})};rows.push({...row,assessment:assessContact(row)});}else omittedRows++;}
   if(!partial)onPair?.({a:a.id,b:b.id,row:rows.length>startRows?rows.at(-1):null,containmentUnchecked:containmentUnchecked-before.containmentUnchecked,volumeUnchecked:volumeUnchecked-before.volumeUnchecked,volumePairs:volumePairs-before.volumePairs});
   if(partial)break outer;
 }
 return {rows,counts,includePipePairs,clearanceSearchM:clearance,objects:candidatePairs?preparedObjectCount:entities.length,pairs:Math.min(pairs,maxPairs),triangleTests:Math.min(triangleTests,maxTriangleTests),partial,omittedRows,containmentUnchecked,volumeUnchecked,volumePairs,excluded:[...(snapshot.excluded||[]),...invalid],unresolvedGeometry};
}
