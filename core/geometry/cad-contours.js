import {bulgeArc} from '../../geometry/cad/native-curves.js';
import {pointDistance,findEntityIntersections,normalizeAngle} from './cad-intersections.js';
import {computePolygonAreaAndPerimeter} from './cad-area-math.js';
const TAU=2*Math.PI;
const p=(x,y,z=0)=>({x,y,z});
const valid=q=>q&&Number.isFinite(q.x)&&Number.isFinite(q.y)&&Number.isFinite(q.z??0);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0));
const mod=t=>((t%TAU)+TAU)%TAU;
function arcPoint(c,r,t){return p(c.x+r*Math.cos(t),c.y+r*Math.sin(t),c.z??0);}
export function contourSegments(entity){
 const g=entity.geometry||{},out=[];
 if(entity.state?.deleted)return out;
 const n=g.extrusion;
 if(n&&(Math.abs(n.x??0)>1e-10||Math.abs(n.y??0)>1e-10||Math.abs((n.z??1)-1)>1e-10))return out;
 const add=(a,b,bulge=0)=>{if(valid(a)&&valid(b)&&Number.isFinite(bulge)&&dist(a,b)>1e-12)out.push({entity,p1:{...a},p2:{...b},bulge});};
 if(entity.type==='LINE')add(g.start,g.end);
 else if(['ARC','CIRCLE'].includes(entity.type)&&valid(g.center)&&g.radius>0){
  const start=entity.type==='CIRCLE'?0:(g.startAngle??0)*Math.PI/180;
  const sweep=entity.type==='CIRCLE'?TAU:mod(((g.endAngle??360)-(g.startAngle??0))*Math.PI/180)||TAU;
  // Split full turns into two finite bulges, retain ordinary arcs intact.
  const count=sweep>=TAU-1e-10?2:1;
  for(let j=0;j<count;j++)add(arcPoint(g.center,g.radius,start+sweep*j/count),arcPoint(g.center,g.radius,start+sweep*(j+1)/count),Math.tan(sweep/count/4));
 }else if(['LWPOLYLINE','POLYLINE'].includes(entity.type)&&!(entity.attributes?.flags&(8|16|64))&&!g.is3D){
  const v=(g.vertices||[]).map(q=>({...q,z:g.elevation??q.z??0}));
  for(let j=0;j<(g.closed?v.length:v.length-1);j++)add(v[j],v[(j+1)%v.length],Number(v[j].bulge)||0);
 }
 return out;
}
function reverse(s){return {...s,p1:s.p2,p2:s.p1,bulge:-s.bulge};}
/** Deterministic, tolerance-bounded spatial hashing; does not chain-snap distant endpoints. */
export function assembleContours(segments,tolerance=1e-3){
 if(!(tolerance>0&&Number.isFinite(tolerance)))throw Error('Positive finite contour tolerance required');
 const nodes=[],bins=new Map(),edges=[],issues=[],chains=[];
 const key=(x,y,z)=>x+','+y+','+z;
 function node(q){
  const a=Math.floor(q.x/tolerance),b=Math.floor(q.y/tolerance),c=Math.floor((q.z??0)/tolerance);
  let best=-1,d=tolerance;
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++)for(const id of bins.get(key(a+x,b+y,c+z))||[]){
   const candidate=nodes[id];if(candidate.points.every(v=>dist(v,q)<=tolerance)){const v=dist(candidate.point,q);if(v<=d&&(best<0||v<d||id<best)){best=id;d=v;}}
  }
  if(best>=0){nodes[best].points.push(q);return best;}
  const id=nodes.length,k=key(a,b,c);nodes.push({point:q,points:[q],edges:[]});if(!bins.has(k))bins.set(k,[]);bins.get(k).push(id);return id;
 }
 for(const s of segments){
  const a=node(s.p1),b=node(s.p2),id=edges.length;
  if(a===b){issues.push({code:'collapsed-edge',entityId:s.entity.id});continue;}
  edges.push({a,b,s});nodes[a].edges.push(id);nodes[b].edges.push(id);
 }
 const visited=new Set(),used=new Set();
 for(let seed=0;seed<nodes.length;seed++){
  if(visited.has(seed)||!nodes[seed].edges.length)continue;
  const stack=[seed],component=[];visited.add(seed);
  while(stack.length){const n=stack.pop();component.push(n);for(const id of nodes[n].edges){const e=edges[id],other=e.a===n?e.b:e.a;if(!visited.has(other)){visited.add(other);stack.push(other);}}}
  const branch=component.some(n=>nodes[n].edges.length>2);
  if(branch){issues.push({code:'branching-contour',entityIds:[...new Set(component.flatMap(n=>nodes[n].edges.map(id=>edges[id].s.entity.id)))]});continue;}
  const ends=component.filter(n=>nodes[n].edges.length===1);
  let current=ends.length?Math.min(...ends):Math.min(...component),first=current;
  const chain=[];
  while(true){
   const id=nodes[current].edges.find(i=>!used.has(i));if(id==null)break;
   used.add(id);const e=edges[id],forward=e.a===current,s=forward?e.s:reverse(e.s),next=forward?e.b:e.a;
   chain.push({...s,p1:{...nodes[current].point},p2:{...nodes[next].point}});current=next;
  }
  if(!chain.length)continue;
  const closed=current===first,vertices=chain.map(s=>({...s.p1,bulge:s.bulge}));
  if(!closed)vertices.push({...chain.at(-1).p2,bulge:0});
  chains.push({segments:chain,vertices,closed,entities:[...new Set(chain.map(s=>s.entity))]});
 }
 return {chains,issues};
}
function asEntity(s){
 if(!s.bulge)return {type:'LINE',geometry:{start:s.p1,end:s.p2}};
 const a=bulgeArc(s.p1,s.p2,s.bulge),u=a.startAngle,v=u+a.sweep;
 return {type:'ARC',geometry:{center:a.center,radius:a.radius,startAngle:(a.sweep>0?u:v)*180/Math.PI,endAngle:(a.sweep>0?v:u)*180/Math.PI}};
}
function onArc(q,a,tol){
 return Math.abs(pointDistance(q,a.center)-a.radius)<=tol && mod((Math.atan2(q.y-a.center.y,q.x-a.center.x)-a.startAngle)*Math.sign(a.sweep))<=Math.abs(a.sweep)+tol/a.radius;
}
function overlap(a,b,tol){
 if(!a.bulge&&!b.bulge){
  const dx=a.p2.x-a.p1.x,dy=a.p2.y-a.p1.y,L=Math.hypot(dx,dy);
  const perpendicular=q=>Math.abs(dx*(q.y-a.p1.y)-dy*(q.x-a.p1.x))/L;
  if(perpendicular(b.p1)>tol||perpendicular(b.p2)>tol)return false;
  const t=q=>((q.x-a.p1.x)*dx+(q.y-a.p1.y)*dy)/L;
  const x=t(b.p1),y=t(b.p2);return Math.min(L,Math.max(x,y))-Math.max(0,Math.min(x,y))>tol;
 }
 if(a.bulge&&b.bulge){
  const A=bulgeArc(a.p1,a.p2,a.bulge),B=bulgeArc(b.p1,b.p2,b.bulge);
  if(pointDistance(A.center,B.center)>tol||Math.abs(A.radius-B.radius)>tol)return false;
  const interior=(q,c)=>onArc(q,c,tol)&&pointDistance(q,arcPoint(c.center,c.radius,c.startAngle))>tol&&pointDistance(q,arcPoint(c.center,c.radius,c.startAngle+c.sweep))>tol;
  return [a.p1,a.p2,arcPoint(A.center,A.radius,A.startAngle+A.sweep/2)].some(q=>interior(q,B))||[b.p1,b.p2,arcPoint(B.center,B.radius,B.startAngle+B.sweep/2)].some(q=>interior(q,A));
 }
 return false;
}
// Exact ray parity for circular edges: split into y-monotone pieces at extrema.
export function pointInContour(q,chain){
 let crossings=0;
 for(const s of chain.segments){
  if(!s.bulge){const a=s.p1,b=s.p2;if((a.y>q.y)!==(b.y>q.y)&&q.x<a.x+(b.x-a.x)*(q.y-a.y)/(b.y-a.y))crossings++;continue;}
  const a=bulgeArc(s.p1,s.p2,s.bulge);if(!a)continue;
  const lo=a.startAngle,hi=lo+a.sweep,ts=[0,1];
  for(let k=Math.floor((Math.min(lo,hi)-Math.PI/2)/Math.PI);k<=Math.ceil((Math.max(lo,hi)-Math.PI/2)/Math.PI);k++){const t=(Math.PI/2+k*Math.PI-lo)/a.sweep;if(t>1e-12&&t<1-1e-12)ts.push(t);}
  ts.sort((a,b)=>a-b);
  for(let i=1;i<ts.length;i++){
   let l=ts[i-1],h=ts[i];
   const pos=t=>t===0?s.p1:t===1?s.p2:arcPoint(a.center,a.radius,lo+a.sweep*t);
   const eps=Number.EPSILON*32*Math.max(1,Math.abs(q.y),Math.abs(a.center.y),a.radius);
   const ordinate=t=>{const y=pos(t).y-q.y;return Math.abs(y)<=eps?0:y;};
   const yl=ordinate(l),yh=ordinate(h);
   if((yl>0)===(yh>0))continue;
   let x;
   if(yl===0)x=pos(l).x;
   else if(yh===0)x=pos(h).x;
   else{const sign=yl>0;for(let j=0;j<52;j++){const m=(l+h)/2;if((ordinate(m)>0)===sign)l=m;else h=m;}x=pos((l+h)/2).x;}
   if(x>q.x)crossings++;
  }
 }
 return Boolean(crossings%2);
}
export function reconstructContours(entities,tolerance=1e-3){
 const segments=[],unsupported=[];
 for(const e of entities||[]){if(!e||e.state?.deleted)continue;const s=contourSegments(e);if(!s.length)unsupported.push(e.id||e.handle||e.type);else segments.push(...s);}
 const result=assembleContours(segments,tolerance),issues=[...result.issues,...unsupported.map(entityId=>({code:'unsupported-boundary',entityId}))];
 const loops=result.chains.filter(c=>c.closed),open=result.chains.filter(c=>!c.closed);
 for(const c of open)issues.push({code:'open-contour',entityIds:c.entities.map(e=>e.id)});
 for(const c of loops){const z=c.vertices[0].z??0;if(c.vertices.some(v=>Math.abs((v.z??0)-z)>tolerance))issues.push({code:'nonplanar-contour'});c.elevation=z;}
 // Distinct elevations are independent planes, not nested holes.
 const bad=new Set();
 for(let i=0;i<loops.length;i++)for(let j=i;j<loops.length;j++){
  const a=loops[i],b=loops[j];if(Math.abs(a.elevation-b.elevation)>tolerance)continue;
  let conflict=false;
  for(let m=0;m<a.segments.length&&!conflict;m++)for(let n=i===j?m+1:0;n<b.segments.length&&!conflict;n++){
   const A=a.segments[m],B=b.segments[n],adj=i===j&&(n===m+1||(m===0&&n===a.segments.length-1));
   if(overlap(A,B,tolerance)){conflict=true;break;}
   const hits=findEntityIntersections(asEntity(A),asEntity(B),{asSegments:true});
   if(hits.some(h=>!adj||!([A.p1,A.p2].some(p=>pointDistance(p,h)<=tolerance)&&[B.p1,B.p2].some(p=>pointDistance(p,h)<=tolerance))))conflict=true;
  }
  if(conflict){bad.add(i);bad.add(j);issues.push({code:'intersecting-or-overlapping-contours',loops:[i,j]});}
 }
 let area=0,perimeter=0;
 for(let i=0;i<loops.length;i++){
  const c=loops[i],origin=c.vertices[0],local=c.vertices.map(v=>({...v,x:v.x-origin.x,y:v.y-origin.y})),m=computePolygonAreaAndPerimeter(local,true);
  c.area=m.areaMm2;c.perimeter=m.perimeterMm;perimeter+=c.perimeter;
  if(bad.has(i)){c.role='ambiguous';continue;}
  c.depth=loops.reduce((n,b,j)=>n+(j!==i&&!bad.has(j)&&Math.abs(c.elevation-b.elevation)<=tolerance&&pointInContour(c.vertices[0],b)?1:0),0);
  c.role=c.depth%2?'hole':'outer';area+=(c.depth%2?-1:1)*c.area;
 }
 const complete=issues.length===0;
 return {...result,loops,open,issues,areaMm2:complete?area:null,perimeterMm:perimeter,partialArea:area,complete};
}
export function contourMeasurement(entities,tolerance=1e-3){
 const c=reconstructContours(entities,tolerance);
 return {...c,entityType:'CONTOURS',areaM2:c.areaMm2==null?null:c.areaMm2/1e6,method:'native-line-arc-contours'};
}
