import {sectionOccurrenceBoundaries} from './cad-section-occurrences.js';
import {reconstructContours,nativeContourCurve} from './cad-contours.js';
import {bulgeArc} from '../../geometry/cad/native-curves.js';
import {nativeMeasurementUnits} from '../../formats/dxf/native-units.js';
// Green theorem on native boundaries, normalized to avoid large-origin cancellation.
const TAU=2*Math.PI,mod=t=>((t%TAU)+TAU)%TAU;
const X=[.09501250983763744,.2816035507792589,.4580167776572274,.6178762444026438,.755404408355003,.8656312023878318,.94457502393864789,.9894009349916499];
const W=[.1894506104550685,.1826034150449236,.16915651939500254,.14959598881657673,.12462897125553387,.09515851168249278,.06225352393864789,.027152459411754095];
function quad(fn,a,b){const c=(a+b)/2,h=(b-a)/2;return h*X.reduce((s,x,j)=>s+W[j]*(fn(c-h*x)+fn(c+h*x)),0);}
function curve(s,o,k){
 const p={x:(s.p1.x-o.x)/k,y:(s.p1.y-o.y)/k},q={x:(s.p2.x-o.x)/k,y:(s.p2.y-o.y)/k};
 if(s.native){
  const f=nativeContourCurve(s);
  return {p,q,native:true,at:t=>{const v=f.at(t);return {x:(v.x-o.x)/k,y:(v.y-o.y)/k,dx:v.dx/k,dy:v.dy/k};},extrema:f.extrema,cuts:(n,h)=>f.cuts(n,h*k+n.x*o.x+n.y*o.y)};
 }
 if(!s.bulge)return {p,q,at:t=>({x:p.x+(q.x-p.x)*t,y:p.y+(q.y-p.y)*t,dx:q.x-p.x,dy:q.y-p.y})};
 const a=bulgeArc(p,q,s.bulge);
 return {...a,at:t=>{const v=a.startAngle+a.sweep*t;return {x:a.center.x+a.radius*Math.cos(v),y:a.center.y+a.radius*Math.sin(v),dx:-a.radius*a.sweep*Math.sin(v),dy:a.radius*a.sweep*Math.cos(v)};}};
}
function param(c,t){const u=mod((t-c.startAngle)*Math.sign(c.sweep))/Math.abs(c.sweep);return u>1e-13&&u<1-1e-13?u:null;}
const dot=(p,n)=>p.x*n.x+p.y*n.y;
function split(c,n,k){
 if(c.native)return c.cuts(n,k);
 if(!c.radius){const a=dot(c.p,n),b=dot(c.q,n),t=(k-a)/(b-a);return t>0&&t<1?[t]:[];}
 const d=(k-dot(c.center,n))/c.radius;if(Math.abs(d)>1)return [];
 const a=Math.atan2(n.y,n.x),v=Math.acos(d);return [param(c,a-v),param(c,a+v)].filter(t=>t!=null);
}
function integral(c,fn,extra=[]){
 const count=c.radius?Math.max(1,Math.ceil(Math.abs(c.sweep)/(Math.PI/4))):1;
 const cuts=[0,...extra,...Array.from({length:count-1},(_,j)=>(j+1)/count),1].sort((a,b)=>a-b);
 const f=t=>fn(c.at(t));
 function refine(a,b,whole,depth){const m=(a+b)/2,l=quad(f,a,m),r=quad(f,m,b),v=l+r;if(depth<=0||Math.abs(v-whole)<=1e-12*Math.max(b-a,Math.abs(v)))return v;return refine(a,m,l,depth-1)+refine(m,b,r,depth-1);}
 let v=0;for(let j=1;j<cuts.length;j++)if(cuts[j]>cuts[j-1]){const a=cuts[j-1],b=cuts[j],q=quad(f,a,b);v+=c.native?refine(a,b,q,12):q;}return v;
}
function range(curves,n){
 let min=Infinity,max=-Infinity;
 for(const c of curves){const ts=[0,1];if(c.native)ts.push(...c.extrema(n));if(c.radius){const a=Math.atan2(n.y,n.x);for(const t of [a,a+Math.PI]){const u=param(c,t);if(u!=null)ts.push(u);}}
 for(const t of ts){const v=dot(c.at(t),n);min=Math.min(min,v);max=Math.max(max,v);}}
 return {min,max};
}
const sum=(rings,fn)=>rings.reduce((s,r)=>s+r.sign*r.curves.reduce((v,c)=>v+integral(c,fn),0),0);
function plastic(rings,n,A,b){
 // Area below cut = integral min(u-cut,0) dv; plastic modulus = integral (u-cut)|u-cut|/2 dv.
 const evalCut=(k,m)=>rings.reduce((s,r)=>s+r.sign*r.curves.reduce((v,c)=>v+integral(c,p=>{const u=dot(p,n)-k,dv=-p.dx*n.y+p.dy*n.x;return (m ? .5*u*Math.abs(u):Math.min(u,0))*dv;},split(c,n,k)),0),0);
 let lo=b.min,hi=b.max;
 for(let j=0;j<50;j++){const mid=(lo+hi)/2;if(evalCut(mid,false)<A/2)lo=mid;else hi=mid;}
 const neutral=(lo+hi)/2;return {neutral,modulus:Math.max(0,evalCut(neutral,true))};
}
export function calculateSectionProperties(entities,{tolerance=1e-3}={}){
 const c=reconstructContours(entities,tolerance),issues=[...c.issues],base={method:c.loops.some(l=>l.segments.some(s=>s.native))?'native-parametric-green-integrals':'native-line-arc-green-integrals',sourceEntityIds:(entities||[]).filter(e=>e&&!e.state?.deleted).map(e=>e.id||e.handle||null),contourCount:c.loops.length,holeCount:c.loops.filter(l=>l.role==='hole').length,issues,perimeter:c.perimeterMm,properties:null};
 if(!c.loops.length){issues.push({code:'no-closed-section'});return base;}
 const z=c.loops[0].elevation;if(c.loops.some(l=>Math.abs(l.elevation-z)>tolerance))issues.push({code:'multiple-section-planes'});if(issues.length)return base;
 const o=c.loops[0].vertices[0];let k=0;
 for(const l of c.loops)for(const s of l.segments){for(const p of [s.p1,s.p2])k=Math.max(k,Math.abs(p.x-o.x),Math.abs(p.y-o.y));if(s.native){const f=nativeContourCurve(s);for(const n of [{x:1,y:0},{x:0,y:1}])for(const t of f.extrema(n)){const q=f.at(t);k=Math.max(k,Math.abs(q.x-o.x),Math.abs(q.y-o.y));}}else if(s.bulge){const a=bulgeArc(s.p1,s.p2,s.bulge);k=Math.max(k,Math.abs(a.center.x-o.x)+a.radius,Math.abs(a.center.y-o.y)+a.radius);}}
 if(!(k>0&&Number.isFinite(k))){issues.push({code:'degenerate-section'});return base;}
 const rings=c.loops.map(l=>{const curves=l.segments.map(s=>curve(s,o,k));if(l.segments.some(s=>s.native))for(let j=0;j<l.segments.length;j++){const a=l.segments[j].p2,b=l.segments[(j+1)%l.segments.length].p1;if(a.x!==b.x||a.y!==b.y)curves.push(curve({p1:a,p2:b,bulge:0},o,k));}const signed=curves.reduce((s,c)=>s+integral(c,p=>.5*(p.x*p.dy-p.y*p.dx)),0);return {curves,sign:(l.role==='hole'?-1:1)*Math.sign(signed)};});
 const A=sum(rings,p=>p.x*p.dy);if(!(A>0&&Number.isFinite(A))){issues.push({code:'zero-net-area'});return base;}
 const cx=sum(rings,p=>.5*p.x*p.x*p.dy)/A,cy=sum(rings,p=>-.5*p.y*p.y*p.dx)/A;
 // Direct centroidal moments. Ixy is positive integral(x*y dA).
 const Ixx=sum(rings,p=>-((p.y-cy)**3)*p.dx/3),Iyy=sum(rings,p=>((p.x-cx)**3)*p.dy/3),Ixy=sum(rings,p=>.5*(p.x-cx)**2*(p.y-cy)*p.dy);
 const mean=(Ixx+Iyy)/2,delta=Math.hypot((Ixx-Iyy)/2,Ixy),max=mean+delta,min=mean-delta;
 if(!(Ixx>0&&Iyy>0&&min>0)){issues.push({code:'degenerate-inertia'});return base;}
 const theta=delta<=mean*1e-12?0:.5*Math.atan2(-2*Ixy,Ixx-Iyy),all=rings.flatMap(r=>r.curves),x={x:1,y:0},y={x:0,y:1},u={x:Math.cos(theta),y:Math.sin(theta)},v={x:-u.y,y:u.x};
 function axis(n,I){const b=range(all,n),center=cx*n.x+cy*n.y,neg=center-b.min,pos=b.max-center,pl=plastic(rings,n,A,b);return {inertia:I*k**4,negativeExtreme:neg*k,positiveExtreme:pos*k,elasticNegative:I/neg*k**3,elasticPositive:I/pos*k**3,elasticMin:I/Math.max(neg,pos)*k**3,plasticModulus:pl.modulus*k**3,plasticNeutralAxisOffset:(pl.neutral-center)*k,radiusOfGyration:Math.sqrt(I/A)*k};}
 const bx=range(all,x),by=range(all,y);
 return {...base,properties:{area:A*k*k,perimeter:c.perimeterMm,centroid:{x:o.x+cx*k,y:o.y+cy*k,z},width:(bx.max-bx.min)*k,height:(by.max-by.min)*k,Ixx:Ixx*k**4,Iyy:Iyy*k**4,Ixy:Ixy*k**4,polarMoment:(Ixx+Iyy)*k**4,principalAngleDeg:theta*180/Math.PI,principalImax:max*k**4,principalImin:min*k**4,axes:{x:axis(y,Ixx),y:axis(x,Iyy),major:axis(v,max),minor:axis(u,min)}}};
}
const docHasInserts=(entities,doc)=>Boolean(doc&&(entities||[]).some(e=>e?.type==='INSERT'&&!e.state?.deleted));
const REF_LAYERS=/^(?:defpoints|ref|reference)$/i;
function isReferenceOrHidden(e,doc){
 const name=String(e?.layerId||'0'),l=doc?.getLayer?.(name);
 return REF_LAYERS.test(name)||Boolean(l&&(l.off||l.frozen||l.colorIndex<0));
}
function filterSectionEntities(entities,doc,options){
 const list=(entities||[]).filter(e=>e&&!e.state?.deleted);
 if(!doc||options.includeReferenceLayers)return {active:list,excludedRef:[]};
 const active=list.filter(e=>!isReferenceOrHidden(e,doc));
 if(!active.length)return {active:list,excludedRef:[]};
 return {active,excludedRef:list.filter(e=>isReferenceOrHidden(e,doc)).map(e=>e.id||e.handle||null)};
}
function filterBlockRefDoc(doc,options){
 if(!doc||options.includeReferenceLayers||!doc.blocks?.size)return doc;
 const view=Object.create(doc),blocks=new Map();
 for(const [k,b] of doc.blocks)blocks.set(k,{...b,entities:(b.entities||[]).filter(e=>!isReferenceOrHidden(e,doc))});
 view.blocks=blocks;return view;
}
export function sectionPropertyReport(entities,document,options={}){
 const {active,excludedRef}=filterSectionEntities(entities,document,options);
 const docView=filterBlockRefDoc(document,options);
 const placed=docHasInserts(active,docView)?sectionOccurrenceBoundaries(active,docView):null;
 const raw=calculateSectionProperties(placed?.boundaries??active,options);
 if(placed){raw.sourceEntityIds=active.map(e=>e.id||e.handle||null);raw.occurrenceLineage=placed.lineage;raw.excludedAnnotationOccurrences=placed.excluded;if(placed.issues.length){raw.issues.push(...placed.issues);raw.properties=null;}}
 if(excludedRef.length)raw.excludedReferenceEntityIds=excludedRef;
 const basis=document?nativeMeasurementUnits(document):{unit:'drawing units',mmPerUnit:null},factor=options.mmPerUnit==null?basis.mmPerUnit:Number(options.mmPerUnit),mmPerUnit=Number.isFinite(factor)&&factor>0?factor:null,d=options.densityKgM3==null?null:Number(options.densityKgM3),densityKgM3=Number.isFinite(d)&&d>0?d:null,p=raw.properties;
 let physical=null;if(p&&mmPerUnit!=null){
 const m=mmPerUnit,axis=a=>({inertia:a.inertia*m**4,negativeExtreme:a.negativeExtreme*m,positiveExtreme:a.positiveExtreme*m,elasticNegative:a.elasticNegative*m**3,elasticPositive:a.elasticPositive*m**3,elasticMin:a.elasticMin*m**3,plasticModulus:a.plasticModulus*m**3,plasticNeutralAxisOffset:a.plasticNeutralAxisOffset*m,radiusOfGyration:a.radiusOfGyration*m});
 physical={areaMm2:p.area*m*m,perimeterMm:p.perimeter*m,centroidMm:{x:p.centroid.x*m,y:p.centroid.y*m,z:p.centroid.z*m},widthMm:p.width*m,heightMm:p.height*m,IxxMm4:p.Ixx*m**4,IyyMm4:p.Iyy*m**4,IxyMm4:p.Ixy*m**4,polarMomentMm4:p.polarMoment*m**4,principalImaxMm4:p.principalImax*m**4,principalIminMm4:p.principalImin*m**4,principalAngleDeg:p.principalAngleDeg,axes:Object.fromEntries(Object.entries(p.axes).map(([k,a])=>[k,axis(a)])),massKgPerM:densityKgM3==null?null:p.area*m*m*1e-6*densityKgM3};}
 return {...raw,unit:basis.unit,mmPerUnit,unitBasis:options.mmPerUnit!=null?'explicit-override':'drawing-insunits',densityKgM3,physical};
}
