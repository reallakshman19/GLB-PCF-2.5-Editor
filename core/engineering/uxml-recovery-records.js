// Immutable source provenance is stored once in existing recovery records.
// Native occurrence chunks bound transport and prevent full graph replication
// in every subsequent edit. Unknown source fields remain in the manifest.
export const UXML_SOURCE_KIND='uxml-source';
const chunkRows=256;
const groups=[['components',true,true],['anchors',true,true],['topologyLinks',true,false],['projectionIds',false,false],['managedLinks',false,false]];
function split(source){
 const graph=source?.graph;if(!graph||typeof graph!=='object')return null;
 const header={...source,graph:{...graph}},sections=[];
 for(const [key,inGraph,map] of groups){
  const owner=inGraph?graph:source,value=owner[key];
  if(map?(!value||typeof value!=='object'||Array.isArray(value)):!Array.isArray(value))continue;
  const rows=map?Object.entries(value):value;
  delete (inGraph?header.graph:header)[key];
  sections.push({key,inGraph,map,rows});
 }
 return {header,sections};
}
function keys(source){
 if(!source)return [];
 const plan=split(source);if(!plan)return ['manifest'];
 return ['manifest',...plan.sections.flatMap(s=>Array.from({length:Math.ceil(s.rows.length/chunkRows)},(_,i)=>s.key+':'+i))];
}
export function uxmlSourceChanges(previous,next){
 if(previous===next)return [];
 const rows=[],ids=new Set(),add=(id,value)=>{ids.add(id);rows.push({kind:UXML_SOURCE_KIND,id,value});};
 if(next){
  const plan=split(next);
  if(!plan)add('manifest',{version:1,header:next,sections:[]});
  else{
   add('manifest',{version:1,header:plan.header,sections:plan.sections.map(({key,inGraph,map,rows})=>({key,inGraph,map,length:rows.length}))});
   for(const s of plan.sections)for(let i=0;i<s.rows.length;i+=chunkRows)add(s.key+':'+i/chunkRows,{rows:s.rows.slice(i,i+chunkRows)});
  }
 }
 for(const id of keys(previous))if(!ids.has(id))rows.push({kind:UXML_SOURCE_KIND,id,value:null});
 return rows;
}
export function restoreUxmlSource(records){
 const stored=new Map(records.filter(r=>r.kind===UXML_SOURCE_KIND&&r.value!==null).map(r=>[r.id,r.value])),manifest=stored.get('manifest');
 if(!manifest){if(stored.size)throw Error('Missing UXML recovery source manifest');return undefined;}
 if(manifest.version!==1||!Array.isArray(manifest.sections)||!manifest.header)throw Error('Unsupported UXML recovery source manifest');
 const out={...manifest.header,...(manifest.header.graph?{graph:{...manifest.header.graph}}:{})};
 for(const {key,inGraph,map,length} of manifest.sections){
  if(!groups.some(g=>g[0]===key&&g[1]===inGraph&&g[2]===map)||!Number.isSafeInteger(length)||length<0)throw Error('Invalid UXML recovery section');
  const rows=[];
  for(let i=0;i<length;i+=chunkRows){const part=stored.get(key+':'+i/chunkRows)?.rows;if(!Array.isArray(part)||part.length!==Math.min(chunkRows,length-i))throw Error('Incomplete UXML recovery source '+key);for(const row of part)rows.push(row);}
  (inGraph?out.graph:out)[key]=map?Object.fromEntries(rows):rows;
 }
 return out;
}
