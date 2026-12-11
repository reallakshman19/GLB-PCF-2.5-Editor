// Native bounded transport over the public PipeComponentData schema and writer.
// Derive section names AND publication order from the package's empty graph.
// No dependency on private package paths, no second engineering schema.
import {createAdapterGraph,namespaceImportedIds,fromUxmlXml,toUxmlXml} from '../../vendor/pipe-component-data/src/index.js';
const sample=createAdapterGraph(),keys=new Map(Object.entries(sample).filter(([,v])=>Array.isArray(v)).map(([k])=>[k.toLowerCase(),k]));
const sections=[...toUxmlXml(sample).matchAll(/^  <([\w:.-]+)>\n  <\/\1>$/gm)].map(([,tag])=>[keys.get(tag.toLowerCase()),tag]).filter(([key])=>key);
const ARRAY_SECTION_KEYS=sections.map(([key])=>key),SECTION_TAGS=Object.fromEntries(sections),fields=new Map(sections.map(([key,tag])=>[tag.toLowerCase(),key]));
// XML attribute encoding/decoding (single pass avoids intermediate copies
// of large JSON rows and preserves literal entity text).
const encoded=Object.freeze({'&':'&amp;','"':'&quot;',"'":'&apos;','<':'&lt;','>':'&gt;'});
const decoded=Object.freeze({amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'});
const escapeXml=value=>String(value??'').replace(/[&"'<>]/g,c=>encoded[c]);
const unescapeXml=value=>String(value??'').replace(/&(amp|quot|apos|lt|gt);/g,(_,key)=>decoded[key]);
const objectTags=new Map([['header','header'],['units','units'],['adapter','adapter']]);
const data=value=>escapeXml(JSON.stringify(value));
function* rows(graph){
 yield '<UXML schemaVersion="'+escapeXml(graph.schemaVersion||'uxml-topology-v1')+'" profile="'+escapeXml(graph.profile||'UXML-TOPOLOGY-FULL')+'">';
 for(const [tag,key] of [['Header','header'],['Units','units'],['Adapter','adapter']])yield '  <'+tag+' data="'+data(graph[key]||{})+'"/>';
 for(const key of ARRAY_SECTION_KEYS){
  const tag=SECTION_TAGS[key];yield '  <'+tag+'>';
  for(const value of graph[key]||[])yield '    <Item data="'+data(value)+'"/>';
  yield '  </'+tag+'>';
 }
 yield '</UXML>';
}
// Bound transport chunks, not engineering limits or user-configurable model values.
// A single exceptionally large row is emitted as its own chunk.
export function* nativeXmlChunks(graph,chunkSize=1024*1024){
 let batch=[],size=0,first=true;
 for(const row of rows(graph)){
  const part=(first?'':'\n')+row;first=false;
  if(size+part.length>chunkSize&&batch.length){yield batch.join('');batch=[];size=0;}
  if(part.length>chunkSize){yield part;continue;}
  batch.push(part);size+=part.length;
 }
 if(batch.length)yield batch.join('');
}
export function nativeXmlBlob(graph){
 const parts=[];for(const chunk of nativeXmlChunks(graph))parts.push(new Blob([chunk]));
 return new Blob(parts,{type:'application/xml'});
}
function attrs(token){
 const values=Object.create(null);
 for(const m of token.matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))values[m[1]]=unescapeXml(m[2]??m[3]);
 return values;
}
const content=a=>Object.hasOwn(a,'data')?JSON.parse(a.data):Object.fromEntries(Object.entries(a));
function reader(options){
 let root=null,section=null,ended=false,headers={},sections=Object.fromEntries(ARRAY_SECTION_KEYS.map(k=>[k,[]])),legacy=[];
 return {
  accept(token){
   if(/^<\?xml\b/i.test(token)||/^<!--/.test(token))return;
   const m=/^<(\/?)([\w:.-]+)/.exec(token);if(!m)throw Error('Unsupported UXML markup');
   const [,close,raw]=m,tag=raw.toLowerCase(),self=/\/\s*>$/.test(token);
   if(!root){if(tag!=='uxml'||close)throw Error('UXML root element not found');root=attrs(token);return;}
   if(ended)throw Error('Unexpected content after UXML root');
   if(close){if(tag==='uxml'&&!section){ended=true;return;}if(section===tag){section=null;return;}throw Error('Unexpected UXML closing element '+raw);}
   if(section){
    if(tag==='item'&&self&&fields.has(section)){
     // Native writer emits this exact attribute layout. Fall back to the
     // generic attribute scanner for valid alternate quoting/spacing.
     const prefix='<Item data="',suffix='"/>';
     if(token.startsWith(prefix)&&token.endsWith(suffix)&&!token.slice(prefix.length,-suffix.length).includes('"'))sections[fields.get(section)].push(JSON.parse(unescapeXml(token.slice(prefix.length,-suffix.length))));
     else{const a=attrs(token);if(Object.hasOwn(a,'data'))sections[fields.get(section)].push(JSON.parse(a.data));}
     return;
    }
    if(tag==='component'&&self&&section==='components'){legacy.push(...fromUxmlXml('<UXML>'+token+'</UXML>').components);return;}
    throw Error('Unsupported UXML section markup '+raw);
   }
   if(objectTags.has(tag)&&self){const a=attrs(token),value=content(a);headers[objectTags.get(tag)]=tag==='header'&&!Object.hasOwn(a,'data')?{projectId:'',modelId:'',createdBy:'piping-adapter',createdAt:options.now||'1970-01-01T00:00:00.000Z',purpose:'cross-repo-piping-exchange',notes:'',...value}:value;return;}
   if(fields.has(tag)){if(!self)section=tag;return;}
   if(tag==='component'&&self){legacy.push(...fromUxmlXml('<UXML>'+token+'</UXML>').components);return;}
   throw Error('Unsupported UXML element '+raw);
  },
  finish(){
   if(!ended||section)throw Error('Incomplete UXML document');
   if(!sections.components.length)sections.components=legacy;
   const header=headers.header??{projectId:'',modelId:'',createdBy:'piping-adapter',createdAt:options.now||'1970-01-01T00:00:00.000Z',purpose:'cross-repo-piping-exchange',notes:''};
   return namespaceImportedIds(createAdapterGraph({now:options.now,schemaVersion:root.schemaVersion||'uxml-topology-v1',profile:root.profile||'UXML-TOPOLOGY-FULL',header,units:headers.units,adapter:headers.adapter,...sections}),options.idNamespace||'');
  }
 };
}
// UTF-8 streaming decoder preserves split multibyte codepoints. Only the
// current XML token crosses a chunk boundary, never the complete document.
function nativeTokenizer(options){
 const parser=reader(options);let pending='';
 function feed(text,final=false){
  pending+=text;let pos=0;
  while(pos<pending.length){
   while(pos<pending.length&&/\s/.test(pending[pos]))pos++;
   if(pos===pending.length)break;
   if(pending[pos]!=='<')throw Error('Unexpected native UXML text');
   // Native Item data escapes angle brackets. Comments and declarations
   // may span chunks; wait for the complete delimiter.
   const comment=pending.startsWith('<!--',pos),decl=pending.startsWith('<?',pos);
   const marker=comment?'-->':decl?'?>':'>',end=pending.indexOf(marker,pos+1);
   if(end<0)break;
   const next=end+marker.length;parser.accept(pending.slice(pos,next));pos=next;
  }
  pending=pending.slice(pos);
  if(final&&pending.trim())throw Error('Incomplete UXML token');
 }
 return {feed,finish:()=>parser.finish()};
}
export function readNativeXmlText(text,options={}){const parser=nativeTokenizer(options);parser.feed(text,true);return parser.finish();}
export async function readNativeXmlStream(blob,options={}){
 const parser=nativeTokenizer(options),stream=blob.stream().getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 try{for(;;){const {done,value}=await stream.read();if(done)break;parser.feed(decoder.decode(value,{stream:true}));}parser.feed(decoder.decode(),true);return parser.finish();}
 catch(error){await stream.cancel().catch(()=>{});throw error;}
 finally{stream.releaseLock();}
}
