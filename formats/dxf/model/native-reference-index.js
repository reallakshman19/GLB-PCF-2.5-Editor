import {normalizeHandle} from './dxf-handle-registry.js';

// Inbound references can live outside the selectable entity set, including
// opaque OBJECTS, BLOCKS, HEADER, extension dictionaries and XDATA. Keep
// referenced records rather than remapping handles without semantic authority.
export function collectNativeInboundHandles(documentOrEntities){
 const handles=new Set(),seen=new Set();
 const add=value=>{const h=normalizeHandle(value);if(h!==null&&h!=='0')handles.add(h);};
 const scan=tags=>{
  if(!Array.isArray(tags)||seen.has(tags))return;seen.add(tags);
  for(const tag of tags){const c=Number(tag.code);
   if((c>=320&&c<=369)||(c>=390&&c<=399)||c===480||c===481||c===1005)add(tag.value);
  }
 };
 const doc=Array.isArray(documentOrEntities)?null:documentOrEntities;
 // Scan the authoritative byte-backed inventory once. Retain references in
 // original opaque records even if an edited semantic projection omits them.
 if(doc?.raw?.tokens?.length)scan(doc.raw.tokens);
 else for(const record of doc?.raw?.records||[])scan(record.rawTags);
 for(const record of doc?.objects||[])scan(record.rawTags||record.source?.rawTags);
 const visited=new Set();
 const visit=e=>{
  if(!e||e.state?.deleted||visited.has(e))return;visited.add(e);
  scan(e.source?.rawTags);scan(e.source?.seqendRawTags);
  if(e.ownerHandle)add(e.ownerHandle);
  // Live HATCH boundary edits may introduce associations not present in the
  // original byte stream. The native writer emits these source handles.
  if(e.type==='HATCH')for(const boundary of e.geometry?.boundaries||[])for(const h of boundary.sourceHandles||[])add(h);
  for(const child of e.attributes?.subEntities||[])visit(child);
  for(const child of e.attributes?.attribs||[])visit(child);
 };
 for(const e of (Array.isArray(documentOrEntities)?documentOrEntities:doc?.entities||[]))visit(e);
 for(const block of doc?.blocks?.values?.()||[])for(const e of block.entities||[])visit(e);
 return handles;
}
export function hasNativeInboundReference(entity,handles){
 return entity.ocrReferencedSource===true||handles.has(normalizeHandle(entity.handle));
}
