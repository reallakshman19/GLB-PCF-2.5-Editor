import {SegmentSpatialIndex} from '../../core/engineering/segment-spatial-index.js';
const index=new SegmentSpatialIndex();
let revision=0;
// Client sends one request at a time. Complete the dedicated worker's
// atomic revision without timer-clamped per-256-record yields.
self.onmessage=({data:m})=>{
  try{
    if(m.type==='update'){
      if(m.baseRevision!==revision)throw Error('Spatial revision mismatch');
      for(const id of m.removed)index.removeRoute(id);
      for(const s of m.removedSegments)index.removeSegment(s.routeId,s.segmentId);
      for(const s of m.upserts)index.upsertSegment(s);
      revision=m.revision;
      self.postMessage({id:m.id,revision});
    }else if(m.type==='query'){
      if(m.revision!==revision)throw Error('Spatial query revision mismatch');
      self.postMessage({id:m.id,revision,result:index.query(m.point,m.options)});
    }else throw Error('Unknown spatial request');
  }catch(error){self.postMessage({id:m.id,revision,error:String(error.message||error)});}
};
