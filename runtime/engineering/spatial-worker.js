import {SegmentSpatialIndex} from '../../core/engineering/segment-spatial-index.js';
const index=new SegmentSpatialIndex();
let revision=0;
// Chunk route replacement so a large import does not monopolize this worker.
const yieldTask=()=>new Promise(resolve=>setTimeout(resolve,0));
self.onmessage=async({data:m})=>{
  try{
    if(m.type==='update'){
      if(m.baseRevision!==revision)throw Error('Spatial revision mismatch');
      let count=0;
      for(const id of m.removed){index.removeRoute(id);if(++count%16===0)await yieldTask();}
      for(const s of m.removedSegments){index.removeSegment(s.routeId,s.segmentId);if(++count%256===0)await yieldTask();}
      for(const s of m.upserts){index.upsertSegment(s);if(++count%256===0)await yieldTask();}
      revision=m.revision;
      self.postMessage({id:m.id,revision});
    }else if(m.type==='query'){
      if(m.revision!==revision)throw Error('Spatial query revision mismatch');
      self.postMessage({id:m.id,revision,result:index.query(m.point,m.options)});
    }else throw Error('Unknown spatial request');
  }catch(error){self.postMessage({id:m.id,revision,error:String(error.message||error)});}
};
