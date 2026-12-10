import {networkMapping} from './connected-network-occurrence.js';
import {zero} from './engineering-occurrence-blocks.js';
import {DxfDocumentParser} from './parser/dxf-document-parser.js';
// Accidental-change witness, not authentication. Stable across exact
// numerical reserialization and entity order; no rounding of coordinates.
export function drawingWitness(s){
 let a=2166136261,b=5381;
 for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b,33)^c;}
 return s.length+':'+(a>>>0).toString(16)+':'+(b>>>0).toString(16);
}
export function nativeDrawingWitness(doc,occurrences=[]){
 if(doc.diagnostics.some(d=>d.severity==='error')||doc.units.insunits!==4)return null;
 const hashes=[],mapped=new Set(occurrences.map(row=>row[1])),seen=new Set();
 if(mapped.size!==occurrences.length)return null;
 function entityHash(e){
  if(e.space!=='model'||!['LINE','MESH','ARC','CIRCLE','POINT','TEXT','POLYLINE','LWPOLYLINE'].includes(e.type))return null;
  const a=e.attributes||{},g=e.geometry;
  if(e.type==='MESH'&&(a.meshPayloadError||a.meshTail?.some(t=>t.code!==90||Number(t.value)!==0)))return null;
  // Non-default line thickness or invisible geometry must not be ignored.
  if(e.source.rawTags.some(t=>[39,60].includes(t.code)&&Number(t.value)!==0))return null;
  if(e.type==='POLYLINE'&&((a.flags&~9)!==0||g.vertices.some(v=>v.flags&~32||v.faceIndices)))return null;
  // TEXT codec does not represent arbitrary OCS; accept only standard normal.
  if(e.type==='TEXT'&&e.source.rawTags.some(t=>[210,220,230].includes(t.code)&&Number(t.value)!==(t.code===230?1:0)))return null;
  const attrs=e.type==='MESH'?[a.meshVersion,a.blendCrease,a.subdivisionLevel]:e.type==='TEXT'?a:['POLYLINE','LWPOLYLINE'].includes(e.type)?[a.flags]:[];
  // ezdxf writes absent crease weights as explicit zero per edge. These
  // are geometrically equivalent; preserve any nonzero crease exactly.
  let geometry=e.type==='MESH'&&g.creases.every(v=>v===0)?{...g,creases:[]}:g;
  if(e.type==='POLYLINE')geometry={...g,vertices:g.vertices.map(({handle,rawTags,sourceEntityId,...v})=>v)};
  // Default TEXT alignment is not used for baseline-left justification.
  if(e.type==='TEXT'&&!a.horizJust&&!a.vertJust)geometry={...g,alignmentPoint:null};
  return drawingWitness(JSON.stringify([e.type,e.layerId,e.style,geometry,attrs]));
 }
 for(const e of doc.entities){
  if(e.type==='INSERT'){
   const a=e.attributes,g=e.geometry,name=a.blockName,block=doc.getBlock(name),network=occurrences.length===1&&occurrences[0].length===3&&networkMapping.every((v,i)=>occurrences[0][i]===v)&&name===networkMapping[1];
   if(e.source.rawTags.some(t=>[39,60].includes(t.code)&&Number(t.value)!==0))return null;
   if(e.space!=='model'||!mapped.has(name)||seen.has(name)||!block||block.flags||block.basePoint.x||block.basePoint.y||block.basePoint.z||a.attribs?.length||a.rows!==1||a.columns!==1||a.rowSpacing||a.columnSpacing||!Number.isFinite(g.rotation)||(!network&&g.rotation)||g.scale.x!==1||g.scale.y!==1||g.scale.z!==1||g.extrusion.x||g.extrusion.y||g.extrusion.z!==1)return null;
   const body=block.entities.map(entityHash);if(!body.length||body.some(x=>!x))return null;seen.add(name);
   hashes.push(drawingWitness(JSON.stringify([e.type,name,e.layerId,e.style,{...g,insertionPoint:zero,...(network?{rotation:0}:{})},block.layerId,body.sort()])));
  }else{const h=entityHash(e);if(!h)return null;hashes.push(h);}
 }
 if(seen.size!==mapped.size)return null;
 // Only explicitly decoded supported geometry is included in this equivalence
 // policy; unknown or additional entities never disappear into a restore.
 if(!hashes.length)return null;
 return drawingWitness(JSON.stringify([doc.units.insunits,hashes.sort()]));
}
export function witnessGeneratedDrawing(drawing,occurrences=[]){
 return nativeDrawingWitness(DxfDocumentParser.parse(drawing+'0\nEOF\n'),occurrences);
}
export function readNativeProjectEnvelope(doc,key){
 const links=[];
 for(const obj of doc.objects.filter(o=>o.type==='DICTIONARY')){
  const tags=obj.rawTags;
  for(let i=0;i<tags.length-1;i++)if(tags[i].code===3&&tags[i].value===key&&[350,360].includes(tags[i+1].code))links.push({owner:obj.handle,handle:tags[i+1].value.trim().toUpperCase()});
 }
 if(links.length!==1)throw Error('Engineering dictionary entry missing or ambiguous');
 const link=links[0],rows=doc.objects.filter(o=>o.type==='XRECORD'&&o.handle===link.handle);
 if(rows.length!==1||rows[0].rawTags.find(t=>t.code===330)?.value.trim().toUpperCase()!==link.owner)throw Error('Engineering XRECORD ownership changed');
 const tags=rows[0].rawTags.filter(t=>t.code===1);
 if(!tags.length||tags.some(t=>t.value.length>240))throw Error('Invalid engineering XRECORD chunks');
 return JSON.parse(tags.map(t=>t.value).join(''));
}
