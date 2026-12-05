import {bulgeArc,adaptiveNativeSpline} from './native-curves.js';
import {affinePoint,affineVector,transformConic} from './affine3d.js';
const TAU=2*Math.PI,rad=Math.PI/180,wrap=t=>((t%TAU)+TAU)%TAU;
const p=(x,y,z=0)=>({x,y,z}),dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0));
const angleParam=(a,r)=>Math.atan2(Math.sin(a)/r,Math.cos(a));
function nativeConic(e){
 const ratio=e.type===2?1:e.ratio,U=e.type===2?p(e.radius,0):e.majorAxis,V=p(-U.y*ratio,U.x*ratio);
 if(!(ratio>0&&Math.hypot(U.x,U.y)>0))throw Error('Invalid HATCH conic');
 // DXF clockwise angles are complementary; preserve their original representation in the model.
 const a=(e.ccw?e.startAngle:360-e.endAngle)*rad,b=(e.ccw?e.endAngle:360-e.startAngle)*rad;
 const s=angleParam(a,ratio),t=angleParam(b,ratio),sweep=Math.abs(b-a)>=TAU-1e-10?TAU:wrap(t-s)||TAU;
 return {center:e.center,u:U,v:V,start:e.ccw?s:s+sweep,sweep:e.ccw?sweep:-sweep};
}
function edges(b){
 if(b.kind==='edges')return b.edges;
 const pts=b.points||[],out=[];
 for(let i=0;i<(b.closed===false?pts.length-1:pts.length);i++){
  const a=pts[i],z=pts[(i+1)%pts.length],arc=a.bulge?bulgeArc(a,z,a.bulge):null;
  if(!arc){out.push({type:1,start:a,end:z});continue;}
  const ccw=arc.sweep>0,s=arc.startAngle/rad,t=(arc.startAngle+arc.sweep)/rad;
  out.push({type:2,center:arc.center,radius:arc.radius,startAngle:ccw?s:360-s,endAngle:ccw?t:360-t,ccw});
 }
 return out;
}
export function hatchCurves(b){
 return edges(b).map(e=>{
  if(e.type===1)return {kind:'line',a:e.start,b:e.end};
  if(e.type===2||e.type===3)return {kind:'conic',...nativeConic(e)};
  return {kind:'spline',points:adaptiveNativeSpline(e)};
 });
}
const conicAt=(c,t)=>p(c.center.x+c.u.x*Math.cos(t)+c.v.x*Math.sin(t),c.center.y+c.u.y*Math.cos(t)+c.v.y*Math.sin(t),c.center.z??0);
export function sampleHatchBoundary(b,segments=128){
 const points=[];for(const c of hatchCurves(b)){
  const a=c.kind==='line'?[c.a,c.b]:c.kind==='spline'?c.points:Array.from({length:Math.max(4,Math.ceil(Math.abs(c.sweep)/TAU*segments))+1},(_,i)=>conicAt(c,c.start+c.sweep*i/Math.max(4,Math.ceil(Math.abs(c.sweep)/TAU*segments))));
  for(const q of a)if(!points.length||dist(points.at(-1),q)>1e-10)points.push(q);
 }
 return points;
}
function inside(q,pts){let hit=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const a=pts[i],b=pts[j];if((a.y>q.y)!==(b.y>q.y)&&q.x<(b.x-a.x)*(q.y-a.y)/(b.y-a.y)+a.x)hit=!hit;}return hit;}
function integrate(f,a,b,n=512){let s=f(a)+f(b);for(let i=1;i<n;i++)s+=(i%2?4:2)*f(a+(b-a)*i/n);return s*(b-a)/(3*n);}
export function measureHatch(g,attributes={},matrix=null){
 if(attributes.hatchPayloadError)return null;
 const loops=[];let approximate=false;
 const cross=(a,b)=>a.x*b.y-a.y*b.x,vector=q=>matrix?affineVector(q,matrix):q,point=q=>matrix?affinePoint(q,matrix):q;
 try{for(const b of g.boundaries||[]){
  if(b.closed===false)return null;
  const curves=hatchCurves(b),pts=sampleHatchBoundary(b),o=pts[0];if(!o||pts.length<3||dist(o,pts.at(-1))>1e-6*pts.reduce((m,q)=>Math.max(m,dist(o,q)),1))return null;
  let signed=0,length=0,previous=null;
  const local=q=>p(q.x-o.x,q.y-o.y);
  const append=(a,b)=>{if(previous&&dist(previous,a)>1e-6*Math.max(1,dist(o,a)))throw Error('Open hatch edge gap');previous=b;};
  const segment=(a,b)=>{signed+=cross(local(a),local(b))/2;length+=dist(point(a),point(b));};
  for(const c of curves){
   if(c.kind==='line'){append(c.a,c.b);segment(c.a,c.b);}
   else if(c.kind==='spline'){approximate=true;append(c.points[0],c.points.at(-1));for(let j=1;j<c.points.length;j++)segment(c.points[j-1],c.points[j]);}
   else{
    const a=conicAt(c,c.start),b=conicAt(c,c.start+c.sweep);append(a,b);
    signed+=(cross(local(c.center),p(b.x-a.x,b.y-a.y))+cross(c.u,c.v)*c.sweep)/2;
    const u=vector(c.u),v=vector(c.v);length+=Math.abs(integrate(t=>Math.hypot(-u.x*Math.sin(t)+v.x*Math.cos(t),-u.y*Math.sin(t)+v.y*Math.cos(t),-(u.z??0)*Math.sin(t)+(v.z??0)*Math.cos(t)),c.start,c.start+c.sweep));
   }
  }
  loops.push({pts,area:Math.abs(signed),length,flags:b.flags??0});
 }}catch{return null;}
 if(!loops.length)return null;
 const style=attributes.hatchStyle??0,active=style===2?loops.filter(l=>l.flags&1):style===1?loops.filter(l=>l.flags&17):loops;
 const selected=active.length?active:loops;
 let area=0,perimeter=0;for(const a of selected){const depth=selected.filter(b=>b!==a&&b.area>a.area&&inside(a.pts[0],b.pts)).length;area+=(depth%2?-1:1)*a.area;perimeter+=a.length;}
 const u=vector(p(1,0)),v=vector(p(0,1)),factor=Math.hypot(u.y*(v.z??0)-(u.z??0)*v.y,(u.z??0)*v.x-u.x*(v.z??0),u.x*v.y-u.y*v.x);
 return {area:Math.abs(area)*factor,perimeter,method:approximate?'native-hatch-spline-numerical':'native-hatch-conic-numerical',approximate:true};
}
/** Horizontal affine boundary transformation. Curved polylines become edge paths when needed.
 * Keep source angles in native DXF convention; detach associative references on independent geometry edits.
 */
export function transformHatch(entity,m){
 const g=entity.geometry,a=entity.attributes||{},point=q=>affinePoint(q,m),vector=q=>affineVector(q,m),det=m[0]*m[5]-m[1]*m[4];
 if(a.hatchPayloadError)return false;
 const angle=(x,y)=>Math.atan2(y,x)/rad;
 for(const b of g.boundaries||[]){
  // Straight paths remain polylines. Curved paths use the native affine conic kernel.
  if(b.kind!=='edges'&&!(b.points||[]).some(q=>q.bulge))b.points=(b.points||[]).map(q=>({...q,...point(q)}));
  else{
   const old=edges(b);b.kind='edges';b.flags=(b.flags??0)&~2;delete b.points;delete b.hasBulge;
   b.edges=old.map(e=>{
    if(e.type===1)return {...e,start:point(e.start),end:point(e.end)};
    if(e.type===4)return {...e,controlPoints:e.controlPoints.map(point),...(e.fitPoints?{fitPoints:e.fitPoints.map(point)}:{}),...(e.startTangent?{startTangent:vector(e.startTangent)}:{}),...(e.endTangent?{endTangent:vector(e.endTangent)}:{})};
    const c=nativeConic(e),s=c.sweep>0?c.start:c.start+c.sweep,t=s+Math.abs(c.sweep),type=e.type===2?'ARC':'ELLIPSE';
    const q=transformConic({type,geometry:type==='ARC'?{center:c.center,radius:e.radius,startAngle:s/rad,endAngle:t/rad}:{center:c.center,majorAxis:e.majorAxis,ratio:e.ratio,startParam:s,endParam:t}},m);
    const h=q.geometry,ratio=q.type==='ELLIPSE'?h.ratio:1,ccw=e.ccw===(det>0);
    const start=q.type==='ELLIPSE'?h.startParam:h.startAngle*rad,end=q.type==='ELLIPSE'?h.endParam:h.endAngle*rad;
    const full=Math.abs(c.sweep)>=TAU-1e-10,as=angle(Math.cos(start),ratio*Math.sin(start)),ae=full?as+360:angle(Math.cos(end),ratio*Math.sin(end));
    return {type:q.type==='ELLIPSE'?3:2,center:h.center,...(q.type==='ELLIPSE'?{majorAxis:h.majorAxis,ratio:h.ratio}:{radius:h.radius}),startAngle:ccw?as:360-ae,endAngle:ccw?ae:360-as,ccw};
   });
  }
  b.sourceHandles=[];
 }
 g.elevation=point(p(0,0,g.elevation??0)).z;a.associative=false;
 // Pattern definition origins, offsets, dash distances and seed points transform with the geometry.
 const tail=a.hatchTail||[];let dashScale=1,seed=false;
 for(let j=0;j<tail.length;j++){
  const t=tail[j],n=Number(t.value);
  if(t.code===98)seed=true;
  if(t.code===53){const v=vector(p(Math.cos(n*rad),Math.sin(n*rad)));dashScale=Math.hypot(v.x,v.y);t.value=String(angle(v.x,v.y));}
  if(t.code===49)t.value=String(n*dashScale);
  const pairs=t.code===43?44:t.code===45?46:seed&&t.code===10?20:null;
  if(pairs&&tail[j+1]?.code===pairs){const q=(t.code===45?vector:point)(p(n,Number(tail[j+1].value)));t.value=String(q.x);tail[j+1].value=String(q.y);}
 }
 const v=vector(p(Math.cos((a.angle??0)*rad),Math.sin((a.angle??0)*rad)));a.angle=angle(v.x,v.y);a.scale=(a.scale??1)*Math.hypot(v.x,v.y);
 return true;
}

/** Native boundary entities for shared horizontal contour analysis. */
export function hatchBoundaryEntities(entity){
 const g=entity.geometry||{},a=entity.attributes||{},n=g.extrusion||a.extrusion;
 if(a.hatchPayloadError||n&&(Math.abs(n.x??0)>1e-10||Math.abs(n.y??0)>1e-10||Math.abs((n.z??1)-1)>1e-10))return [];
 const loops=g.boundaries||[],style=a.hatchStyle??0;
 const active=style===2?loops.filter(l=>l.flags&1):style===1?loops.filter(l=>l.flags&17):loops;
 const z=g.elevation??0,at=q=>({...q,z:typeof z==='number'?z:(z.z??0)}),out=[];
 for(const loop of active.length?active:loops){
  if(loop.closed===false)return [];
  for(const e of edges(loop)){
   if(e.type===1)out.push({type:'LINE',geometry:{start:at(e.start),end:at(e.end)}});
   else if(e.type===2||e.type===3){
    const b=nativeConic(e),start=b.sweep>0?b.start:b.start+b.sweep,span=Math.abs(b.sweep),end=start+span;
    if(e.type===2)out.push({type:span>=TAU-1e-10?'CIRCLE':'ARC',geometry:{center:at(e.center),radius:e.radius,startAngle:start/rad,endAngle:end/rad}});
    else out.push({type:'ELLIPSE',geometry:{center:at(e.center),majorAxis:{...e.majorAxis,z:0},ratio:e.ratio,startParam:wrap(start),endParam:span>=TAU-1e-10?wrap(start)+TAU:wrap(end)}});
   }else if(e.type===4)out.push({type:'SPLINE',geometry:{...e,controlPoints:(e.controlPoints||[]).map(at)}});
   else return [];
  }
 }
 return out.map((p,i)=>({...p,id:(entity.id||'hatch')+':boundary:'+i}));
}
