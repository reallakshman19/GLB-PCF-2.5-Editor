import {partitionGlyphCandidates} from './graph-contours.js';
import {groupAndRecognizeGlyphClusters} from './text-stroke-ocr.js';
const sourceIds=(indices,segments)=>indices.flatMap(i=>segments[i].sourceIds);
export function classifyReviewStrokes(segments,adj,opts){
  const textMode = opts.textMode || 'review';
  const { glyphFlags, glyphCompSegments } = textMode === 'skip'
    ? { glyphFlags: new Uint8Array(segments.length), glyphCompSegments: [] }
    : partitionGlyphCandidates(segments, adj, opts);

  const textCandidates = textMode === 'skip'
    ? []
    : groupAndRecognizeGlyphClusters(segments, glyphCompSegments, opts);

  // Review candidates retain exact source records. Recognition never consumes
  // isolated/simple strokes, low-margin glyphs, or incompatible baselines.
  // The rest of the drawing is converted normally, without approval gates.
  const reservedFlags=new Uint8Array(segments.length),handledWords=[],reviewWords=[];
  for(const word of textCandidates){
    const meta={sourceIds:sourceIds(word.segIndices,segments)};
    word.sourceIds=meta.sourceIds;
    const accepted=false; // recognition suggestions never authorize replacement
    const group=textMode==='group-poly';
    const review=!accepted&&!group&&(word.legacyConfidence>=opts.textConfidenceMin||word.credible||(opts.selectedTextSet===true&&word.confidence>=opts.textConfidenceMin));
    if(!accepted&&!group&&!review){
      // A weak group average must not erase an individually reviewable glyph.
      // Retain that glyph only, not unrelated neighbors in the weak group.
      for(const glyph of word.glyphs){
        if(glyph.legacy.confidence<opts.textConfidenceMin)continue;
        const ids=glyph.segIndices,b=glyph.bounds,meta={sourceIds:sourceIds(ids,segments)};
        for(const idx of ids)reservedFlags[idx]=1;
        reviewWords.push({text:glyph.ch,confidence:glyph.confidence,legacyConfidence:glyph.legacy.confidence,glyphs:[glyph],reasons:['weak-group-individual-review'],credible:false,glyphCount:1,segIndices:ids,sourceIds:meta.sourceIds,bounds:b,position:{x:b.minX,y:b.maxY,z:segments[ids[0]].s.z??0},height:b.h,rectWidth:b.w,rotationDeg:0,accepted:false,status:'retained'});
      }
      continue;
    }
    for(const idx of word.segIndices)reservedFlags[idx]=1;
    word.accepted=accepted;word.status=accepted?'recognized':group?'grouped':'retained';
    if(review)reviewWords.push(word);else handledWords.push(word);
  }

  return {reservedFlags,handledWords,reviewWords};
}
// Preserve every source of a credible prior review candidate, even if
// that source no longer appears in the new topology's glyph components.
export function retainReviewLineage(prior,segments,flags,words){
 const represented=new Set(words.flatMap(w=>w.sourceIds));
 const byId=new Map();for(let i=0;i<segments.length;i++)for(const id of segments[i].sourceIds)byId.set(id,i);
 for(const word of prior){
  if(word.sourceIds.every(id=>represented.has(id)))continue;
  const indices=new Set();for(const id of word.sourceIds){const i=byId.get(id);if(i!=null){flags[i]=1;indices.add(i);}}
  // The entire coalesced segment remains original. Account for any extra
  // source IDs retained by this conservative lineage reservation.
  const ids=new Set(word.sourceIds);for(const i of indices)for(const id of segments[i].sourceIds)ids.add(id);
  for(const id of ids)represented.add(id);
  words.push({...word,segIndices:[...indices],glyphs:[],sourceIds:[...ids],reasons:[...word.reasons,'prior-topology-review-evidence'],accepted:false,status:'retained'});
 }
}
