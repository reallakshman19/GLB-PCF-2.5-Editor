import {projectBlockInstance,occurrenceWorldMatrix} from '../../../../formats/dxf/render/dxf-block-renderer.js';
import {DXF_ACI_RGB} from '../../../../formats/dxf/render/dxf-style-resolver.js';
import {affinePoint,affineVector,ocsAffine,multiplyAffine,cross3,inverseOcsPoint,transformConic,affineMetrics} from '../../../../geometry/cad/affine3d.js';
import {cloneNativeValue} from '../change-set.js';
const norm=p=>Math.hypot(p.x,p.y,p.z??0);
const unit=p=>{const n=norm(p);if(!(n>0))throw Error('Degenerate source plane');return {x:p.x/n,y:p.y/n,z:p.z/n};};
function sourceClosure(e){
 if(e.attributes?.attribs?.length||e.attributes?.subEntities?.length||e.source?.rawTags?.some(t=>[102,1005,340,350,360].includes(t.code)))throw Error('Unsupported block child reference closure');
}
export function materializeOccurrence(entity,m){
 const g=cloneNativeValue(entity.geometry||{}),type=entity.type,world=p=>affinePoint(p,m);
 if(['CIRCLE','ARC','ELLIPSE'].includes(type))return transformConic(entity,m);
 if(type==='LINE')return {type,geometry:{...g,start:world(g.start),end:world(g.end)}};
 if(type==='POINT')return {type,geometry:{...g,point:world(g.point)}};
 if(type==='LWPOLYLINE'){
  const plane=multiplyAffine(m,ocsAffine(g.extrusion)),x=affineVector({x:1,y:0,z:0},plane),y=affineVector({x:0,y:1,z:0},plane);
  const n=unit(cross3(x,y)),target=ocsAffine(n),s=affineMetrics(plane);
  const curved=(g.vertices||[]).some(v=>v.bulge||v.startWidth||v.endWidth)||g.constantWidth;
  if(curved&&!s.similarity)throw Error('Nonuniform curved/width polyline requires native segment conversion');
  const convert=v=>inverseOcsPoint(affinePoint({x:v.x,y:v.y,z:g.elevation??v.z??0},plane),target);
  const vertices=(g.vertices||[]).map(v=>{const q=convert(v);return {...v,x:q.x,y:q.y,...(v.z!=null?{z:q.z}:{}),...(v.startWidth!=null?{startWidth:v.startWidth*s.x}:{}),...(v.endWidth!=null?{endWidth:v.endWidth*s.x}:{})};});
  return {type,geometry:{...g,vertices,elevation:convert({x:0,y:0}).z,extrusion:n,...(g.constantWidth!=null?{constantWidth:g.constantWidth*s.x}:{})}};
 }
 throw Error('Unsupported block child Explode: '+type);
}
function nearestAci(color){
 let best=7,d=Infinity;
 for(let i=1;i<256;i++){const c=DXF_ACI_RGB[i],v=[16,8,0].reduce((s,k)=>s+(((c>>k)&255)-((color>>k)&255))**2,0);if(v<d){d=v;best=i;}}
 return best;
}
export function planInsertExplosion(root,document){
 const rows=[],issues=[];
 projectBlockInstance(root,document,{onUnresolved:(_e,reason)=>issues.push(reason)},(child,style,t,ctx,ancestors)=>{
  for(const {entity} of ancestors)sourceClosure(entity);
  sourceClosure(child);
  const native=materializeOccurrence(child,occurrenceWorldMatrix(t,ctx.basePoint));
  const version=Number(String(document.source?.acadVersion||'').replace('AC',''));
  if(native.type==='ELLIPSE'&&version>0&&version<1012)throw Error('Legacy DXF requires version conversion for elliptical geometry');
  const childStyle=cloneNativeValue(child.style||{});
  if(childStyle.colorMode==='BYBLOCK'||childStyle.colorIndex===0){
   childStyle.colorIndex=nearestAci(style.color);childStyle.trueColor=version>=1018?style.color:null;
   childStyle.colorMode=childStyle.trueColor==null?'INDEX':'TRUECOLOR';
  }
  if(childStyle.lineType==='BYBLOCK'){childStyle.lineType=style.lineType;childStyle.lineTypeMode='EXPLICIT';}
  if(childStyle.lineWeight===-2){childStyle.lineWeight=Math.round(style.lineWeight*100);childStyle.lineWeightMode='EXPLICIT';}
  rows.push({child,layerId:style.layerName,style:childStyle,...native});
 });
 if(issues.length||!rows.length)throw Error('Unresolved or empty INSERT: '+(issues.join(', ')||root.attributes?.blockName));
 return rows;
}
