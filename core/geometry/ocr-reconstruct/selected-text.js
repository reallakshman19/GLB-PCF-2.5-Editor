// Explicit selected-region transcription. Geometry-based scores suggest text;
// only the user's entered transcription replaces the original selected strokes.
import {snapAndFilterLines,coalesceOverlappingSegments} from './dedup-and-snap.js';
import {buildAdjacency,partitionGlyphCandidates} from './graph-contours.js';
import {groupAndRecognizeGlyphClusters} from './text-stroke-ocr.js';

function boundsOf(segments,ids){
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(const i of ids)for(const p of [segments[i].s,segments[i].e]){
  minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);
 }
 return {minX,minY,maxX,maxY,w:maxX-minX,h:maxY-minY};
}
// Selected-word mode alone may join disconnected stroke islands whose x
// projections overlap in the authored baseline frame. This is a hypothesis,
// not transcription authority. The normal whole-drawing review is unchanged.
function joinGlyphIslands(segments,components,opts){
 const ordered=[...components].sort((a,b)=>a.bounds.minX-b.bounds.minX||a.bounds.minY-b.bounds.minY);
 const result=[];
 for(const part of ordered){
  const tail=result.at(-1);
  if(tail&&tail.segIndices.length+part.segIndices.length<=45&&part.bounds.minX<=tail.bounds.maxX+opts.endpointGapTol){
   const ids=[...tail.segIndices,...part.segIndices],b=boundsOf(segments,ids);
   if(b.h<=opts.maxTextHeightMm*1.25&&b.w<=opts.maxTextHeightMm*1.8){
    tail.segIndices=ids;tail.bounds=b;continue;
   }
  }
  result.push({segIndices:[...part.segIndices],bounds:{...part.bounds}});
 }
 return result;
}
export function analyzeSelectedText(lines,opts){
 if(!lines.length)return {candidates:[],spec:null,reason:'No selected LINE strokes'};
 const degrees=Number(opts.textRotationDeg);
 if(!Number.isFinite(degrees))return {candidates:[],spec:null,reason:'Enter a finite text baseline angle'};
 const angle=degrees*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),origin=lines[0].geometry.start;
 const local=p=>({x:(p.x-origin.x)*c+(p.y-origin.y)*s,y:-(p.x-origin.x)*s+(p.y-origin.y)*c,z:p.z??0});
 const world=p=>({x:origin.x+p.x*c-p.y*s,y:origin.y+p.x*s+p.y*c,z:origin.z??0});
 const records=lines.map(e=>({...e,geometry:{start:local(e.geometry.start),end:local(e.geometry.end)}}));
 const raw=records.map(e=>({s:e.geometry.start,e:e.geometry.end}));
 const b=boundsOf(raw,raw.map((_,i)=>i));
 const corners=box=>[world({x:box.minX,y:box.minY}),world({x:box.maxX,y:box.minY}),world({x:box.maxX,y:box.maxY}),world({x:box.minX,y:box.maxY})];
 const eligible=records.filter(e=>!e.ocrContextAnchors?.length);
 const {segments}=coalesceOverlappingSegments(snapAndFilterLines(eligible,opts).segments,opts);
 const {adj}=buildAdjacency(segments);
 const {glyphCompSegments}=partitionGlyphCandidates(segments,adj,{...opts,selectedTextFrame:true});
 const islands=joinGlyphIslands(segments,glyphCompSegments,opts);
 const candidates=groupAndRecognizeGlyphClusters(segments,islands,opts).map(w=>({...w,sourceIds:w.segIndices.flatMap(i=>segments[i].sourceIds),position:world(w.position),outline:corners(w.bounds),rotationDeg:degrees,accepted:false,status:'retained'}));
 if(!candidates.length)candidates.push({text:'',confidence:0,glyphCount:0,reasons:['no-template-match'],sourceIds:lines.map(e=>e.id),position:world({x:b.minX,y:b.maxY}),outline:corners(b),bounds:b,rotationDeg:degrees,accepted:false,status:'retained'});
 const text=String(opts.textTranscription??'').trim();
 if(!text)return {candidates,spec:null,reason:'Review suggested text; enter the actual transcription to replace selected strokes'};
 const ids=new Set(islands.flatMap(g=>g.segIndices.flatMap(i=>segments[i].sourceIds)));
 const selected=records.filter(e=>ids.has(e.id));
 if(!selected.length)return {candidates,spec:null,reason:'No compatible glyph strokes; original geometry retained'};
 const glyphRows=selected.map(e=>({s:e.geometry.start,e:e.geometry.end}));
 const envelope=boundsOf(glyphRows,glyphRows.map((_,i)=>i));
 if(!(envelope.h>0&&envelope.w>0))return {candidates,spec:null,reason:'Selected text has no two-dimensional envelope; original strokes retained'};
 const first=lines.find(e=>ids.has(e.id));
 const retained=lines.length-ids.size;
 // Native MTEXT control characters in a user-entered literal must not be
 // interpreted as formatting; use DXF escaping for backslash and braces.
 const literal=text.replace(/\\/g,'\\\\').replace(/[{}]/g,m=>'\\'+m).replace(/\r?\n/g,'\\P').replace(/\0/g,'');
 return {candidates:[],reason:retained?`${retained} non-glyph or connected source strokes retained; transcription applies only to glyph candidates`:undefined,spec:{type:'MTEXT',category:'TEXT',layerId:first.layerId??'0',space:first.space??'model',layoutId:first.layoutId??null,ownerHandle:first.ownerHandle??null,style:first.style,
  sourceIds:[...ids],sourceCount:ids.size,
  geometry:{insertionPoint:world({x:envelope.minX,y:envelope.maxY}),directionVector:{x:c,y:s,z:0}},
  attributes:{text:literal,height:envelope.h,rectWidth:envelope.w,attachmentPoint:1,drawingDir:1,rotation:degrees,styleName:'STANDARD'},semanticBasis:'user-transcription',rmsErr:null}};
}
