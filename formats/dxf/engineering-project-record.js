// Preserve the existing portable engineering model in a native DXF OBJECTS record.
// Ordinary CAD opening does not depend on this metadata.
import {applyOccurrenceTranslations} from './engineering-occurrence-blocks.js';
import {DxfDocumentParser} from './parser/dxf-document-parser.js';
import {drawingWitness as witness,witnessGeneratedDrawing,nativeDrawingWitness,readNativeProjectEnvelope} from './engineering-drawing-witness.js';
import {createProject,serializeProject,parseProject} from '../../core/engineering/project-format.js';
import {graphToGenericComponents} from '../../core/geometry/geometry-view.js';
const KEY='GLBPCF_ENGINEERING_PROJECT';
const SCHEMA='engineering-dxf-project/v1';
const START='0\nSECTION\n2\nOBJECTS\n';
const END='0\nENDSEC\n0\nEOF\n';
const PREFIX='0\nDICTIONARY\n5\nF0000000\n330\n0\n100\nAcDbDictionary\n280\n0\n281\n1\n3\n'+KEY+'\n350\nF0000001\n0\nXRECORD\n5\nF0000001\n330\nF0000000\n100\nAcDbXrecord\n280\n1\n';
const ascii=s=>s.replace(/[^\x20-\x7e]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
export function embedEngineeringDxfProject(dxf,snapshot,occurrences=[]){
 if(!dxf.endsWith('0\nEOF\n'))throw Error('Unexpected generated DXF footer');
 const drawing=dxf.slice(0,-6),model={...(snapshot.model||{})};
 if(!model.reference&&(snapshot.sourceGraph||snapshot.sourceComponents?.length)){
  const graph=snapshot.sourceGraph||null;
  const components=snapshot.sourceComponents?.length?snapshot.sourceComponents:graphToGenericComponents(graph);
  model.reference={kind:'dxf',name:'Engineering DXF source',components,graph};
 }
 const project=serializeProject(createProject({model},'Engineering DXF'),{compact:true});
 const envelope=ascii(JSON.stringify({schema:SCHEMA,drawing:witness(drawing),nativeGeometry:witnessGeneratedDrawing(drawing,occurrences),...(occurrences.length?{occurrences,occurrenceWitness:witness(JSON.stringify(occurrences))}:{}),payload:project,payloadWitness:witness(project)})),parts=[];
 // ASCII strings below the native DXF string length limit.
 for(let i=0;i<envelope.length;i+=240)parts.push('1\n'+envelope.slice(i,i+240)+'\n');
 return drawing+START+PREFIX+parts.join('')+END;
}
export function readEngineeringDxfProject(input){
 const text=String(input).replace(/\r\n/g,'\n');
 if(!text.includes(KEY))return {project:null,warnings:['No intelligent project metadata; open as ordinary DXF.']};
 try{
  const at=text.indexOf(START+PREFIX);
  let envelope=null,exact=false,doc=null;
  if(at>=0&&text.endsWith(END)){
   const drawing=text.slice(0,at),data=text.slice(at+START.length+PREFIX.length,-END.length),lines=data.split('\n'),chunks=[];
   if(lines.pop()!==''||lines.length%2)throw Error('Incomplete XRECORD data');
   for(let i=0;i<lines.length;i+=2){if(lines[i]!=='1'||lines[i+1].length>240)throw Error('Unexpected XRECORD tag');chunks.push(lines[i+1]);}
   envelope=JSON.parse(chunks.join(''));exact=envelope.drawing===witness(drawing);
  }
  if(!exact){
   doc=DxfDocumentParser.parse(text);
   envelope=readNativeProjectEnvelope(doc,KEY);
   if(!envelope.nativeGeometry||envelope.nativeGeometry!==nativeDrawingWitness(doc,envelope.occurrences||[]))throw Error('Drawing changed or native equivalence unavailable');
  }
  if(envelope.schema!==SCHEMA||typeof envelope.payload!=='string')throw Error('Unsupported engineering DXF schema');
  if(envelope.payloadWitness!==witness(envelope.payload))throw Error('Engineering payload changed');
  if(envelope.occurrences&&envelope.occurrenceWitness!==witness(JSON.stringify(envelope.occurrences)))throw Error('Occurrence mapping changed');
  const result=parseProject(envelope.payload);
  if(!exact&&envelope.occurrences?.length){result.project=applyOccurrenceTranslations(result.project,doc,envelope.occurrences);result.warnings.push(envelope.occurrences.some(r=>r[2]==='connected-network')?'Explicit rigid connected network translation / Z rotation applied.':'Explicit standalone occurrence translations applied; connected geometry unchanged.');}
  if(!exact)result.warnings.push('CAD rewrite: supported native geometry unchanged; restored engineering record. External styling and CAD resources remain in native drawing.');
  return result;
 }catch(e){return {project:null,warnings:[String(e.message)+'; ordinary CAD opening remains available.']};}
}
