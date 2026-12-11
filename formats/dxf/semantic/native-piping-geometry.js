import {sourceVertices} from '../../../core/geometry/cad-source-plane.js';
const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z??0);
const xyz=p=>({x:p.x,y:p.y,z:p.z??0});
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export function nativePipingGeometry(entity){
 const g=entity?.geometry||{},type=String(entity?.type||'').toUpperCase(),notes=[];
 if(entity?.state?.deleted)return null;
 if(type==='LINE'){if(!finite(g.start)||!finite(g.end))return null;const vertices=[xyz(g.start),xyz(g.end)];return {kind:'centreline',vertices,length:dist(...vertices),closed:false,notes};}
 if(type==='POLYLINE'||type==='LWPOLYLINE'){
  if(!Array.isArray(g.vertices)||g.vertices.length<2||g.vertices.some(v=>!finite(v)))return null;
  if(g.extrusion&&(g.extrusion.x||g.extrusion.y||g.extrusion.z!==1)||(entity.attributes?.flags&64)||(entity.attributes?.flags&16))return {kind:'unsupported',notes:['Non-horizontal OCS or mesh polyline; no centreline inference']};
  const vertices=sourceVertices(entity),closed=Boolean(g.closed||(entity.attributes?.flags&1)),count=vertices.length-(closed?0:1),lengths=[];
  for(let i=0;i<count;i++){const a=vertices[i],b=vertices[(i+1)%vertices.length],chord=dist(a,b),bulge=Number(a.bulge??0);if(!Number.isFinite(bulge)||!(chord>0)||bulge!==0&&Math.abs(a.z-b.z)>1e-8)return {kind:'unsupported',notes:['Unresolved or degenerate polyline segment']};lengths.push(bulge===0?chord:chord*(1+bulge*bulge)/Math.abs(bulge)*Math.atan(Math.abs(bulge)));}
  const curved=vertices.slice(0,count).some(v=>Number(v.bulge??0)!==0);if(curved)notes.push('Bulged arcs retained as native curves; not inferred as straight pipe spans');
  return {kind:'centreline',vertices,length:lengths.reduce((a,b)=>a+b,0),closed,curved,lengths,notes};
 }
 if(type==='INSERT'){const p=g.insertionPoint??g.point;if(!finite(p))return null;return {kind:'occurrence',position:xyz(p),rotation:Number.isFinite(g.rotation)?g.rotation:0,blockName:entity.attributes?.blockName||g.blockName||'',notes:['Block definition and occurrence transform remain native; no inferred fitting ports or OD']};}
 return null;
}
export function validateNativeVertexEdit(entity,index,point){
 const g=entity.geometry,geometry=nativePipingGeometry(entity);if(geometry?.kind!=='centreline'||!Number.isInteger(index)||index<0||index>=geometry.vertices.length||!finite(point))throw Error('Enter a valid native vertex and finite coordinates');
 const old=geometry.vertices[index],planar=entity.type!=='LINE'&&!g.is3D&&!(entity.attributes?.flags&8);if(planar&&Math.abs((point.z??0)-old.z)>1e-8)throw Error('Planar vertex must retain its native elevation');
 const prev=index>0?geometry.vertices[index-1]:geometry.closed?geometry.vertices.at(-1):null,next=index+1<geometry.vertices.length?geometry.vertices[index+1]:geometry.closed?geometry.vertices[0]:null;
 if([prev,next].some(p=>p&&dist(p,xyz(point))<=1e-6))throw Error('Edit collapses an adjacent native segment');
 return xyz(point);
}
