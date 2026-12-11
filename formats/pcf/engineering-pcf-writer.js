import {portablePortLinks,PCF_TYPE_ALIASES} from './engineering-port-links.js';
import {PCF_BLOCK_TYPES} from '../../js/vendor/splitPcfBlocks.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const number=v=>String(Number(v));
const point=p=>[p.x,p.y,p.z].map(number).join(' ');
const clean=v=>String(v).replace(/[\r\n]+/g,' ');
const keyOk=k=>/^(?:[A-Z][A-Z0-9_-]*|<[^>\r\n]+>)$/.test(k)&&!PCF_BLOCK_TYPES.has(k);
const reservedKeys=new Set(['END-POINT','CO-ORDS','CENTRE-POINT','BRANCH1-POINT','BORE','ENGINEERING-ID','ENGINEERING-GEOMETRY','ENGINEERING-ATTRIBUTES','ENGINEERING-ENDPOINT-ROLES','ENGINEERING-COMPONENT-TYPE','ENGINEERING-PORT-LINKS','UNITS-BORE','UNITS-CO-ORDS','UNITS-WEIGHT']);
const runTypes=new Set(['PIPE','TEE','VALVE','FLANGE','REDUCER','ELBOW','BEND']);
const roleSlot={EP1:'a',RUN_IN:'a',EP2:'b',RUN_OUT:'b',BRANCH_OUT:'branch',CP:'center',ORIGIN:'origin',SUPPORT_ORIGIN:'origin',ANNOTATION_ORIGIN:'origin'};
function bore(v){const n=Number(v);return Number.isFinite(n)&&n>0?n:null;}
export function* engineeringPcfBlocks(graph,warnings=[]){
 yield 'ISOGEN-FILES\nUNITS-BORE MM\nUNITS-CO-ORDS MM\nUNITS-WEIGHT KGS\n';
 const portLinks=portablePortLinks(graph,warnings);
 for(const c of Object.values(graph.components||{})){
  const attrs=c.attributes||{},originalType=String(c.type||'').toUpperCase(),type=attrs['ENGINEERING-CLOSURE']==='BLIND_INLET'?'BLIND-FLANGE':PCF_TYPE_ALIASES[originalType]||originalType;
  if(!PCF_BLOCK_TYPES.has(type)){warnings.push(c.id+': unsupported PCF component '+type);continue;}
  // First finite anchor in authored order wins, including role aliases.
  const points=Object.create(null);for(const id of c.anchorIds||[]){const anchor=graph.anchors[id],slot=anchor&&Object.hasOwn(roleSlot,anchor.role)?roleSlot[anchor.role]:null;if(slot&&!points[slot]&&finite(anchor.point))points[slot]=anchor.point;}
  const {a,b,branch,center,origin}=points;
  const runBore=bore(c.derived?.bore??attrs.BORE??attrs.SIZE),branchBore=bore(c.derived?.branchBore??attrs.BRANCH_BORE??attrs['BRANCH_SIZE']??attrs['BRANCH-SIZE']);
  const reducer=type.includes('REDUCER'),outletBore=reducer?(bore(c.derived?.outletBore)??branchBore):(bore(c.derived?.outletBore)??runBore);
  if(reducer&&!outletBore)warnings.push(c.id+': reducer outlet bore unavailable');
  if(!a&&!b&&!origin&&!center){warnings.push(c.id+': no exportable coordinate');continue;}
  if(!runBore&&runTypes.has(type))warnings.push(c.id+': bore unavailable');
  if(type==='TEE'&&(!branch||!branchBore))warnings.push(c.id+': branch geometry or bore unavailable');
  if(attrs['ENGINEERING-WARNING'])warnings.push(c.id+': '+attrs['ENGINEERING-WARNING']);
  if(['NOZZLE','EQUIPMENT-SHELL'].includes(originalType))warnings.push(c.id+': '+originalType+' carried as INSTRUMENT with application type, dimensions and portable port links; external readers may not reconstruct equipment semantics');
  if(originalType==='DERIVED-SOLID')warnings.push(c.id+': derived solid stored in application ENGINEERING-GEOMETRY extension; external PCF readers may not reconstruct mesh');
  const entry=[type],add=(k,v)=>{if(v!==null&&v!==undefined&&v!=='')entry.push('    '+k+' '+clean(v));};
  // Preserve actual coordinates and never synthesize an absent endpoint.
  if(a)add('END-POINT',point(a)+(runBore?' '+runBore:''));
  if(attrs['ENGINEERING-CLOSURE']==='BLIND_INLET'){if(b)add('ENGINEERING-BLIND-BACK-FACE',point(b));warnings.push(c.id+': single connected blind inlet; physical back face stored in application extension');}
  else if(b)add('END-POINT',point(b)+(outletBore?' '+outletBore:''));
  if(!a&&b)add('ENGINEERING-ENDPOINT-ROLES',JSON.stringify(['EP2']));
  if(center)add('CENTRE-POINT',point(center));
  if(branch)add('BRANCH1-POINT',point(branch)+(branchBore?' '+branchBore:''));
  if(origin&&!a&&!b)add('CO-ORDS',point(origin)+(runBore?' '+runBore:''));
  if(runBore)add('BORE',runBore);
  if(c.derived?.engineeringGeometry&&Object.keys(c.derived.engineeringGeometry).length)add('ENGINEERING-GEOMETRY',JSON.stringify(c.derived.engineeringGeometry));
  add('ENGINEERING-ID',c.id);
  if(type!==originalType)add('ENGINEERING-COMPONENT-TYPE',originalType);
  if(portLinks.has(c.id))add('ENGINEERING-PORT-LINKS',JSON.stringify(portLinks.get(c.id)));
  for(const [k,v] of Object.entries(attrs))if(!reservedKeys.has(k)&&keyOk(k)&&(typeof v==='string'||typeof v==='number'||typeof v==='boolean'))add(k,v);
  if(Object.keys(attrs).length)add('ENGINEERING-ATTRIBUTES',JSON.stringify(attrs));
  yield entry.join('\n')+'\n';
 }
}
export function writeEngineeringPcf(graph){const warnings=[],text=[...engineeringPcfBlocks(graph,warnings)].join('');return {text,warnings};}
// Byte file path never materializes the complete PCF text. Chunk size comes
// from the runtime setting and final contiguous buffer preserves file API.
export function writeEngineeringPcfChunks(graph,chunkBlocks){
 if(!Number.isSafeInteger(chunkBlocks)||chunkBlocks<1)throw Error('Valid native export chunk setting required');
 const warnings=[],encoder=new TextEncoder(),chunks=[];let block=[],length=0;
 const flush=()=>{if(!block.length)return;const bytes=encoder.encode(block.join(''));chunks.push(bytes.buffer);length+=bytes.byteLength;block=[];};
 for(const text of engineeringPcfBlocks(graph,warnings)){block.push(text);if(block.length>=chunkBlocks)flush();}flush();
 return {fileParts:chunks,byteLength:length,warnings};
}
export function writeEngineeringPcfBytes(graph,chunkBlocks){const {fileParts,byteLength,warnings}=writeEngineeringPcfChunks(graph,chunkBlocks),bytes=new Uint8Array(byteLength);let offset=0;for(const part of fileParts){bytes.set(new Uint8Array(part),offset);offset+=part.byteLength;}return {bytes:bytes.buffer,warnings};}
