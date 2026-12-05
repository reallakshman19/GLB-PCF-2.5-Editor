import {DxfTokenStream} from '../parser/dxf-token-stream.js';
import {nativeTags} from '../parser/dxf-source-index.js';
import {DxfHandleRegistry,normalizeHandle} from '../model/dxf-handle-registry.js';
import {decodeEntity} from '../parser/entity-codecs/index.js';
import {conicBasis,conicPoint} from '../../../geometry/cad/affine3d.js';
import {adaptiveNativeSpline} from '../../../geometry/cad/native-curves.js';
import {encodeDxfText} from './dxf-encoding.js';
import {convertDxfFormat} from './dxf-format-conversion.js';
import {DXF_ACI_RGB} from '../render/dxf-style-resolver.js';
const S=x=>String(x??''),type=r=>S(r[0]?.value).trim().toUpperCase(),field=(r,c,d='')=>r.find(t=>t.code===c)?.value??d;
const tag=(code,value)=>({code,value:S(value)}),n=(r,c,d=0)=>Number(field(r,c,d)),point=(r,c)=>({x:n(r,c),y:n(r,c+10),z:n(r,c+20)});
const set=s=>new Set(s.split(' ').map(Number));
const common=set('0 5 8 6 62 67 39 210 220 230');
const fields={
 LINE:'10 20 30 11 21 31',POINT:'10 20 30 50',CIRCLE:'10 20 30 40',ARC:'10 20 30 40 50 51',
 TEXT:'1 7 10 20 30 11 21 31 40 41 50 51 71 72 73',
 ATTRIB:'1 2 7 10 20 30 11 21 31 40 41 50 51 70 71 72 73 74',
 ATTDEF:'1 2 3 7 10 20 30 11 21 31 40 41 50 51 70 71 72 73 74',
 INSERT:'2 10 20 30 41 42 43 44 45 50 66 70 71',
 POLYLINE:'10 20 30 40 41 66 70 71 72 73 74 75',
 VERTEX:'10 20 30 40 41 42 50 70 71 72 73 74',
 SEQEND:'',BLOCK:'1 2 3 10 20 30 70',ENDBLK:'',
 SOLID:'10 20 30 11 21 31 12 22 32 13 23 33',TRACE:'10 20 30 11 21 31 12 22 32 13 23 33',
 '3DFACE':'10 20 30 11 21 31 12 22 32 13 23 33 70',
 DIMENSION:'1 2 3 10 20 30 11 21 31 12 22 32 13 23 33 14 24 34 15 25 35 16 26 36 40 50 51 52 53 70',
};
const tableFields={LAYER:'2 6 62 70',LTYPE:'2 3 40 49 70 72 73',STYLE:'2 3 4 40 41 42 50 70 71',APPID:'2 70',DIMSTYLE:'2 3 4 5 6 7 40 41 42 43 44 45 46 47 48 70 71 72 73 74 75 76 77 78 140 141 142 143 144 145 146 147 170 171 172 173 174 175 176 177 178',UCS:'2 10 20 30 11 21 31 12 22 32 70',VIEW:'2 10 20 11 21 31 12 22 32 40 41 42 43 44 50 70 71',VPORT:'2 10 20 11 21 12 22 13 23 14 24 15 25 16 26 36 17 27 37 40 41 42 43 44 50 51 70 71 72 73 74 75 76 77 78'};
const headerAllow=new Set('$ANGBASE $ANGDIR $ATTMODE $AUNITS $AUPREC $BASE $BLIPMODE $CECOLOR $CELTYPE $CHAMFERA $CHAMFERB $CLAYER $COORDS $DIMSTYLE $ELEVATION $EXTMAX $EXTMIN $FILLMODE $GRIDMODE $HANDLING $INSBASE $LIMCHECK $LIMMAX $LIMMIN $LTSCALE $LUNITS $LUPREC $MIRRTEXT $ORTHOMODE $OSMODE $PDMODE $PDSIZE $PLINEGEN $PLINEWID $QTEXTMODE $REGENMODE $SNAPMODE $TEXTSIZE $TEXTSTYLE $THICKNESS $TILEMODE $UCSORG $UCSXDIR $UCSYDIR $UNITMODE $USERI1 $USERI2 $USERI3 $USERI4 $USERI5 $USERR1 $USERR2 $USERR3 $USERR4 $USERR5 $WORLDVIEW'.split(' '));
function sectionTokens(tokens){
 const sections=new Map();
 for(let i=0;i<tokens.length;i++)if(tokens[i].code===0&&S(tokens[i].value).trim().toUpperCase()==='SECTION'&&tokens[i+1]?.code===2){
  const name=S(tokens[++i].value).trim().toUpperCase(),body=[];
  while(++i<tokens.length&&!(tokens[i].code===0&&S(tokens[i].value).trim().toUpperCase()==='ENDSEC'))body.push(tokens[i]);
  if(!sections.has(name))sections.set(name,[]);sections.get(name).push(...body);
 }
 return sections;
}
function records(tokens){const out=[];let r;for(const t of tokens){if(t.code===0){r=[];out.push(r);}if(r)r.push(t);}return out;}
/** Explicit compatibility derivative. All omitted/approximated content is reported.
 * Native source records and committed handles are never changed. */
export function planR12Export(tokens,{curveTolerance=1e-4,maxCurveSegments=4096}={}){
 const sections=sectionTokens(tokens),registry=new DxfHandleRegistry(),report={target:'AC1009',retained:0,converted:0,omitted:0,issues:[],names:[]};
 for(const t of tokens)if([5,105].includes(t.code))registry.register(t.value);
 const issue=(code,r,detail)=>report.issues.push({code,type:type(r),handle:field(r,5,field(r,105,null)),detail});
 const nameMaps=new Map(),nameUsed=new Map();
 function name(kind,value){
  const original=S(value).trim(),key=original.toUpperCase();if(!original)return '';
  if(!nameMaps.has(kind)){nameMaps.set(kind,new Map());nameUsed.set(kind,new Set());}
  const map=nameMaps.get(kind),used=nameUsed.get(kind);if(map.has(key))return map.get(key);
  const prefix=kind==='BLOCK'&&key.startsWith('*')?'*':'',stem=(prefix+key.slice(prefix.length).replace(/[^A-Z0-9_$-]/g,'_')).slice(0,31)||'UNNAMED';
  let output=stem,i=1;while(used.has(output)){const suffix='_'+i++;output=stem.slice(0,31-suffix.length)+suffix;}
  map.set(key,output);used.add(output);if(output!==key)report.names.push({kind,source:original,target:output});return output;
 }
 const mapValue=(r,t,resource=false)=>{
  const T=type(r),c=t.code,v=t.value;
  if(c===8)return name('LAYER',v);if(c===6&&T!=='DIMSTYLE')return name('LTYPE',v);if(c===7&&T!=='DIMSTYLE')return name('STYLE',v);
  if(c===1001)return name('APPID',v);
  if(resource&&c===2)return name(T,v);
  if(c===2&&['INSERT','DIMENSION','BLOCK'].includes(T)||c===3&&T==='BLOCK')return name('BLOCK',v);
  if(c===3&&T==='DIMENSION')return name('DIMSTYLE',v);
  return v;
 };
 const colors=r=>{
  const val=field(nativeTags(r),420,null);if(val===null)return null;
  const rgb=Number(val),rr=(rgb>>16)&255,gg=(rgb>>8)&255,bb=rgb&255;let best=7,err=Infinity;
  for(let i=1;i<256;i++){const c=DXF_ACI_RGB[i],d=((c>>16&255)-rr)**2+((c>>8&255)-gg)**2+((c&255)-bb)**2;if(d<err){err=d;best=i;}}
  issue('TRUECOLOR_TO_ACI',r,'TrueColor approximated by nearest ACI');return n(r,62,256)<0?-best:best;
 };
 function clean(r,allow,resource=false){
  const native=nativeTags(r),color=colors(r),result=[];
  for(const t of native){
   if([100,102,330,360,420,430,440,370,390,410].includes(t.code))continue;
   if(t.code===62&&color!==null)continue;
   if(allow.has(t.code)||(!resource&&common.has(t.code)))result.push(tag(t.code,mapValue(r,t,resource)));
  }
  if(color!==null)result.push(tag(62,color));
  if(r.some(t=>t.code===102))issue('APPLICATION_GROUP_OMITTED',r,'Modern application ownership/control group not representable in R12');
  const extra=native.filter(t=>!allow.has(t.code)&&!(resource?false:common.has(t.code))&&![0,100,102,330,360,420,430,440,370,390,410].includes(t.code));
  if(extra.length)issue('UNMAPPED_NATIVE_FIELDS',r,[...new Set(extra.map(t=>t.code))].join(','));
  const styles=native.filter(t=>[370,440,430,390].includes(t.code));if(styles.length)issue('MODERN_STYLE_OMITTED',r,[...new Set(styles.map(t=>t.code))].join(','));
  for(const t of r)if(t.code>=1000)result.push(tag(t.code,mapValue(r,t)));
  return result;
 }
 function polyline(r,vertices,{closed=false,spatial=false,elevation=0,constantWidth=0,normal=null,approximate=false}={}){
  const handle=normalizeHandle(field(r,5))||registry.allocate(),layer=name('LAYER',field(r,8,'0')),style=clean(r,set('0 5 8 6 62 67 39 210 220 230')).filter(t=>[6,62,67,39].includes(t.code)),xdata=r.filter(t=>t.code>=1000).map(t=>tag(t.code,mapValue(r,t)));
  const out=[tag(0,'POLYLINE'),tag(5,handle),tag(8,layer),...style,tag(66,1),tag(10,0),tag(20,0),tag(30,elevation),tag(70,(closed?1:0)|(spatial?8:0)|(n(r,70)&128))];
  if(constantWidth){out.push(tag(40,constantWidth),tag(41,constantWidth));}
  if(normal&&!spatial)out.push(tag(210,normal.x),tag(220,normal.y),tag(230,normal.z));
  out.push(...xdata);
  for(const v of vertices){out.push(tag(0,'VERTEX'),tag(5,registry.allocate()),tag(8,layer),tag(10,v.x),tag(20,v.y),tag(30,spatial?(v.z??0):0),tag(70,spatial?32:0));if(!spatial)for(const [k,c] of [['startWidth',40],['endWidth',41],['bulge',42]])if(v[k]!=null&&(v[k]!==0||k!=='bulge'))out.push(tag(c,v[k]));}
  out.push(tag(0,'SEQEND'),tag(5,registry.allocate()),tag(8,layer));report.converted++;
  if(approximate)issue('CURVE_TESSELLATED',r,'Native curve converted to sampled 3D POLYLINE');
  return out;
 }
 function entity(r){
  const T=type(r),native=nativeTags(r);
  if(Object.hasOwn(fields,T)){report.retained++;return clean(r,set(fields[T]||'0'));}
  if(T==='LWPOLYLINE'){
   const v=[];let cur=null;for(const t of native){if(t.code===10){cur={x:Number(t.value),y:0};v.push(cur);}else if(cur&&[20,40,41,42].includes(t.code))cur[{20:'y',40:'startWidth',41:'endWidth',42:'bulge'}[t.code]]=Number(t.value);}
   if(v.length<2){report.omitted++;issue('ENTITY_OMITTED',r,'Malformed LWPOLYLINE');return [];}
   const variable=v.some(q=>q.startWidth!=null||q.endWidth!=null);
   return polyline(r,v,{closed:Boolean(n(native,70)&1),elevation:n(native,38),constantWidth:variable?0:n(native,43),normal:{x:n(native,210),y:n(native,220),z:n(native,230,1)}});
  }
  if(['ELLIPSE','SPLINE'].includes(T)){
   try{
    const e=decodeEntity(T,r,0);let pts,closed=false;
    if(T==='ELLIPSE'){
     const b=conicBasis(e),radius=Math.max(Math.hypot(b.u.x,b.u.y,b.u.z),Math.hypot(b.v.x,b.v.y,b.v.z));
     const step=2*Math.acos(Math.max(-1,Math.min(1,1-curveTolerance/Math.max(radius,curveTolerance))));
     const count=Math.max(8,Math.min(maxCurveSegments,Math.ceil(Math.abs(b.sweep)/Math.max(step,1e-8))));closed=Math.abs(b.sweep)>=2*Math.PI-1e-10;
     pts=Array.from({length:count+(closed?0:1)},(_,i)=>conicPoint(b,b.start+b.sweep*i/count));
    }else{
     const g=e.geometry,hull=g.controlPoints.reduce((a,p,i)=>i?a+Math.hypot(p.x-g.controlPoints[i-1].x,p.y-g.controlPoints[i-1].y,(p.z??0)-(g.controlPoints[i-1].z??0)):0,0);
     pts=adaptiveNativeSpline(g,curveTolerance/Math.max(hull,curveTolerance),Math.max(3,Math.floor(Math.log2(maxCurveSegments))));
     closed=Boolean(e.attributes.flags&1);if(closed&&pts.length>2&&Math.hypot(pts[0].x-pts.at(-1).x,pts[0].y-pts.at(-1).y,(pts[0].z??0)-(pts.at(-1).z??0))<=curveTolerance)pts.pop();
    }
    if(pts.length<2||pts.some(p=>![p.x,p.y,p.z??0].every(Number.isFinite)))throw Error('Invalid curve');
    return polyline(r,pts,{spatial:true,closed,approximate:true});
   }catch(err){issue('CURVE_CONVERSION_FAILED',r,err.message);}
  }
  report.omitted++;issue('ENTITY_OMITTED',r,'No supported R12 representation in this exporter');return [];
 }
 const tables=[],tableRecords=records(sections.get('TABLES')||[]);
 for(let i=0;i<tableRecords.length;i++){
  const r=tableRecords[i];if(type(r)!=='TABLE')continue;const T=S(field(r,2)).trim().toUpperCase(),items=[];
  while(++i<tableRecords.length&&type(tableRecords[i])!=='ENDTAB')items.push(tableRecords[i]);
  if(!Object.hasOwn(tableFields,T)){report.omitted+=items.length;issue('TABLE_OMITTED',r,T+' modern or unknown resource table');continue;}
  const output=[];
  for(const row of items){
   if(type(row)!==T){report.omitted++;issue('RESOURCE_OMITTED',row,'Unexpected resource in '+T);continue;}
   const allowed=set(tableFields[T]);allowed.add(0);allowed.add(T==='DIMSTYLE'?105:5);
   const cleaned=clean(row,allowed,true);
   if(T==='LTYPE'){
    if(row.some(t=>[74,75,340,46,50,44,45,9].includes(t.code)&&t.code!==74||t.code===74&&Number(t.value)!==0))issue('COMPLEX_LINETYPE_SIMPLIFIED',row,'Shape/text pattern converted to simple dash lengths');
    const count=cleaned.filter(t=>t.code===49).length,group=cleaned.find(t=>t.code===73);if(group)group.value=S(count);else cleaned.push(tag(73,count));
   }
   output.push(...cleaned);report.retained++;
  }
  tables.push(tag(0,'TABLE'),tag(2,T),...(field(r,5)?[tag(5,field(r,5))]:[]),tag(70,items.filter(x=>type(x)===T).length),...output,tag(0,'ENDTAB'));
 }
 const blocks=records(sections.get('BLOCKS')||[]).flatMap(entity),entities=records(sections.get('ENTITIES')||[]).flatMap(entity);
 for(const [section,body] of sections)if(!['HEADER','TABLES','BLOCKS','ENTITIES'].includes(section)){report.omitted+=records(body).length;report.issues.push({code:'SECTION_OMITTED',section,detail:'No R12 representation for this section'});}
 const hdr=[],header=sections.get('HEADER')||[];
 for(let i=0;i<header.length;i++){
  if(header[i].code!==9)continue;const key=S(header[i].value).trim().toUpperCase(),values=[];
  while(i+1<header.length&&header[i+1].code!==9)values.push(header[++i]);
  if(['$ACADVER','$HANDSEED','$DWGCODEPAGE'].includes(key))continue;
  if(!headerAllow.has(key)&&!key.startsWith('$DIM')){report.issues.push({code:'HEADER_VARIABLE_OMITTED',variable:key});continue;}
  const kind={$CLAYER:'LAYER',$CELTYPE:'LTYPE',$TEXTSTYLE:'STYLE',$DIMSTYLE:'DIMSTYLE'}[key];
  if(values.some(t=>t.code>=100)){report.issues.push({code:'HEADER_VARIABLE_OMITTED',variable:key});continue;}
  hdr.push(tag(9,key),...values.map(t=>tag(t.code,kind?name(kind,t.value):t.value)));
 }
 const wrap=(section,body)=>[tag(0,'SECTION'),tag(2,section),...body,tag(0,'ENDSEC')];
 let out=[...wrap('HEADER',[tag(9,'$ACADVER'),tag(1,'AC1009'),tag(9,'$DWGCODEPAGE'),tag(3,'ANSI_1252'),tag(9,'$HANDSEED'),tag(5,registry.handseed),...hdr]),...wrap('TABLES',tables),...wrap('BLOCKS',blocks),...wrap('ENTITIES',entities),tag(0,'EOF')];
 const handles=new Set(out.filter(t=>[5,105].includes(t.code)).map(t=>normalizeHandle(t.value)));
 out=out.filter(t=>{if(t.code===1005&&!handles.has(normalizeHandle(t.value))){report.issues.push({code:'DANGLING_XDATA_HANDLE_OMITTED',handle:t.value});return false;}return true;});
 return {tags:out,report};
}
export function exportDxfR12(bytes,{format='ascii',curveTolerance=1e-4,maxCurveSegments=4096}={}){
 if(!['ascii','binary'].includes(format)||!(curveTolerance>0&&Number.isFinite(curveTolerance))||!Number.isInteger(maxCurveSegments)||maxCurveSegments<8||maxCurveSegments>65536)throw Error('Invalid R12 export parameters');
 const stream=new DxfTokenStream(bytes);if(stream.diagnostics.some(d=>d.severity==='error'))throw Error('Malformed source DXF');
 const {tags,report}=planR12Export(stream.tokens,{curveTolerance,maxCurveSegments});
 const chunks=[];
 for(const t of tags){let value=t.value;try{if(/[\r\n\0]/.test(value))throw Error('Invalid legacy string');encodeDxfText(value,'windows-1252');}catch{
   const original=value;value=[...value].map(ch=>{try{if(/[\r\n\0]/.test(ch))return ' ';encodeDxfText(ch,'windows-1252');return ch;}catch{return '?';}}).join('');
   report.issues.push({code:'TEXT_ENCODING_SUBSTITUTION',group:t.code,original,replacement:value});
  }chunks.push(encodeDxfText(t.code+'\n'+value+'\n','windows-1252'));
 }
 const total=chunks.reduce((s,b)=>s+b.length,0),out=new Uint8Array(total);let off=0;for(const b of chunks){out.set(b,off);off+=b.length;}
 if(stream.diagnostics.some(d=>d.severity==='error'))throw Error('Source codepage decoding failed');
 report.format=format;report.curveTolerance=curveTolerance;
 return {bytes:format==='binary'?convertDxfFormat(out,'binary'):out,report};
}
