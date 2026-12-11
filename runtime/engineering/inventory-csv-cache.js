import {encodeOccurrenceCsv,inventoryCsvLines,OCCURRENCE_COLUMNS} from '../../formats/engineering/export-mto-csv.js';
// Bounded encoded contributions, never a second editable model. Identity
// is the worker's immutable route/inline projection reference. Transferred
// buffers are copies only for retained entries; cache buffers never detach.
export class OccurrenceCsvCache{
 constructor(){this.entries=new Map();this.bytes=0;this.limit=0;}
 remove(key){const old=this.entries.get(key);if(old){this.bytes-=old.csvBytes;this.entries.delete(key);}}
 configure(sources,limit){if(!Number.isSafeInteger(limit)||limit<0)throw Error('Invalid occurrence cache budget');this.limit=limit;const current=new Map(sources.map(s=>[s.key,s.identity]));for(const [key,e] of this.entries)if(!limit||current.get(key)!==e.identity)this.remove(key);while(this.bytes>limit)this.remove(this.entries.keys().next().value);}
 async encode(sources,{chunkRows,limit,yieldControl=()=>Promise.resolve(),signal}){
  this.configure(sources,limit);const header=new TextEncoder().encode(inventoryCsvLines([],OCCURRENCE_COLUMNS).next().value).buffer,csvChunks=[header];let csvBytes=header.byteLength,occurrenceCount=0,hits=0,misses=0,recomputedRows=0;
  for(const source of sources){
   if(signal?.aborted)throw new DOMException('Inventory export cancelled','AbortError');
   let e=this.entries.get(source.key),retained=Boolean(e);
   if(e){hits++;this.entries.delete(source.key);this.entries.set(source.key,e);}
   else{misses++;const encoded=await encodeOccurrenceCsv(source.rows(),{chunkRows,yieldControl,signal,includeHeader:false});recomputedRows+=encoded.occurrenceCount;e={...encoded,identity:source.identity};if(limit&&e.csvBytes<=limit){while(this.bytes+e.csvBytes>limit)this.remove(this.entries.keys().next().value);this.entries.set(source.key,e);this.bytes+=e.csvBytes;retained=true;}}
   for(const chunk of e.csvChunks)csvChunks.push(retained?chunk.slice(0):chunk);
   csvBytes+=e.csvBytes;occurrenceCount+=e.occurrenceCount;
   await yieldControl();
  }
  if(signal?.aborted)throw new DOMException('Inventory export cancelled','AbortError');
  return {csvChunks,csvBytes,occurrenceCount,cache:{hits,misses,recomputedRows,retainedBytes:this.bytes,entries:this.entries.size}};
 }
}
