/**
 * core/geometry/ocr-reconstruct/index.js
 *
 * Pure JS OCR-to-Native DXF Analysis & Reconstruction Pipeline.
 * Converts fragmented CAD/OCR LINE meshes into native DXF entities:
 * CIRCLE, ELLIPSE, ARC, HEXAGON/POLYGON (closed LWPOLYLINE), straight/oblique LINE,
 * contiguous LWPOLYLINE, and optional stroke-OCR TEXT/MTEXT clusters.
 *
 * Pure JS: zero DOM, Three.js, or CEG dependencies.
 */

import {attachContextAnchors,authoredPointKey,reconcileNativeIncidence} from './document-topology-context.js';
import {exactSourcePath} from './exact-source-path.js';
import {applyNativeVersion,recountOcrPlan} from './native-version.js';
import {partitionOptions,pathOptions,effectiveTolerance,simplifyTolerance,toleranceModes} from './adaptive-tolerances.js';
import {classifyOpenPath} from './open-path-classifier.js';
import {verifyFiniteReplacement} from './finite-deviation.js';
import {junctionAnchors,requiredJunctions,explicitJunctionsPresent,junctionReplacement} from './junction-topology.js';
import {preserveNativeSource} from './native-source-policy.js';
import {collectNativeInboundHandles,hasNativeInboundReference} from '../../../formats/dxf/model/native-reference-index.js';
import {analyzeSelectedText} from './selected-text.js';
import { measureSourceDeviation } from './source-deviation.js';
import { reconstructSelectedPoints } from './selected-points.js';
import { partitionPlanarLines } from './source-partition.js';
import { snapAndFilterLines, coalesceOverlappingSegments } from './dedup-and-snap.js';
import { buildAdjacency, extractGeometricPaths } from './graph-contours.js';
import { fitLineTLS, fitCircleKasa, fitEllipseAlgebraic, fitRegularPolygon, angularCoverageRad, douglasPeucker } from './shape-fitters.js';
import { classifyReviewStrokes, retainReviewLineage } from './review-strokes.js';

export const DEFAULT_OCR_OPTIONS = Object.freeze({
  endpointGapTol: 0.05,
  toleranceMode:'fixed', // fixed | partition | local; exposed in OCR HUD
  localScaleFraction:0.12, // fraction of original chord length, exposed in OCR HUD
  overlapDedupTol: 0.03,
  collinearAngleTolDeg: 1.5,
  curveChordAngleTolDeg: 15, // maximum original-to-conic chord direction error; HUD configurable
  collinearOffsetTol: 0.04,
  circleFitTol: 0.08,
  ellipseFitTol: 0.12,
  arcFitTol: 0.08,
  polygonFitTol: 0.08,
  minArcSweepDeg: 20,
  minCircleSegments: 8,
  maxTextHeightMm: 8.5,
  minTextHeightMm: 0.6,
  textMode: 'review', // review | ocr-labels | group-poly | skip
  textRotationDeg:0, // editable selected-word baseline angle
  textTranscription:'', // never auto-populated from classifier scores
  textConfidenceMin: 0.62,
  textMarginMin: 0.05, // visible editable best-vs-runner-up similarity margin
  replaceMode: 'replace', // 'replace' | 'archive-layer'
  archiveLayerName:'_OCR_RAW', // editable in Archive HUD
  enableCircles: true,
  enableEllipses: true,
  enableArcs: true,
  enableHexagons: true,
  enableLines: true,
});

export function autoSuggestOcrOptions(entities = []) {
  const lens = [];
  for (const e of entities) {
    if (e?.type === 'LINE' && !e.state?.deleted && e.geometry?.start && e.geometry?.end) {
      const len = Math.hypot(e.geometry.end.x - e.geometry.start.x, e.geometry.end.y - e.geometry.start.y);
      if (len > 1e-5) lens.push(len);
    }
  }
  if (!lens.length) return { ...DEFAULT_OCR_OPTIONS };
  lens.sort((a, b) => a - b);
  const p50 = lens[Math.floor(lens.length * 0.5)];
  const gapTol = Math.max(0.02, Math.min(2.0, Number((p50 * 0.12).toFixed(3))));
  const scale = Math.max(1, gapTol / 0.05);
  return {
    ...DEFAULT_OCR_OPTIONS,
    endpointGapTol: gapTol,
    overlapDedupTol: Number((gapTol * 0.6).toFixed(3)),
    collinearOffsetTol: Number((gapTol * 0.8).toFixed(3)),
    circleFitTol: Number(Math.max(0.06, Math.min(5, 0.08 * scale)).toFixed(3)),
    ellipseFitTol: Number(Math.max(0.08, Math.min(6, 0.12 * scale)).toFixed(3)),
    arcFitTol: Number(Math.max(0.06, Math.min(5, 0.08 * scale)).toFixed(3)),
    polygonFitTol: Number(Math.max(0.06, Math.min(5, 0.08 * scale)).toFixed(3)),
  };
}

function representativeMeta(segIndices, segments) {
  const primary = segments[segIndices[0]]?.entity;
  const sourceIds = [];
  for (const idx of segIndices) for(const id of segments[idx].sourceIds)sourceIds.push(id);
  return {
    layerId: primary?.layerId || '0',
    space: primary?.space || 'model',
    layoutId: primary?.layoutId || null,
    ownerHandle: primary?.ownerHandle || null,
    style: primary?.style ? { ...primary.style } : undefined,
    sourceIds,
  };
}

/**
 * Analyze DXF entities and return an undo-ready conversion plan without mutating the document.
 */
function analyzePlanarPartition(docOrEntities, userOptions = {}) {
  const requested = { ...DEFAULT_OCR_OPTIONS, ...(userOptions || {}) };
  const entities = Array.isArray(docOrEntities) ? docOrEntities : (docOrEntities?.entities || []);
  const inputLines = entities.filter((e) => e && !e.state?.deleted && e.type === 'LINE');

  const opts=partitionOptions(requested,inputLines),byId=new Map(inputLines.map(e=>[e.id,e]));
  if (!inputLines.length) {
    return {
      sourceEntityIds: [],
      createdSpecs: [],
      textCandidates: [],
      stats: { inputLineCount: 0, curveFallbackCount:0, retainedPathSourceCount:0, overlapCandidates:0, overlapIndexVisits:0, endpointCandidateVisits:0,endpointPairChecks:0,completeLinkCertificates:0,angularRejects:0,mixedPruned:0,junctionCount:0,junctionFallbackCount:0,retainedJunctionOverlaps:0, dedupSavedCount: 0, collinearMergedCount: 0, circles: 0, ellipses: 0, arcs: 0, hexagons: 0, polygons: 0, lines: 0, polylines: 0, textLabels: 0, textReviewCount:0, retainedTextSourceCount:0, outputEntityCount: 0, reductionPct: 0 },
    };
  }

  const { segments: snapped, removedIds: zeroLenRemovedIds,endpointCandidateVisits=0,endpointPairChecks=0,completeLinkCertificates=0,angularRejects=0,mixedPruned=0,avoidedJunctionSnaps=0 } = snapAndFilterLines(inputLines, opts);
  const { segments, coalescedCount,overlapCandidates,overlapIndexVisits,retainedJunctionOverlaps=0,protectedJunctionNodes=new Set() } = coalesceOverlappingSegments(snapped, opts);
  const { adj } = buildAdjacency(segments);
  const junctions=junctionAnchors(segments,adj,protectedJunctionNodes);
  for(const e of inputLines)for(const p of e.ocrContextAnchors||[]){let a=junctions.bySource.get(e.id);if(!a){a=new Map();junctions.bySource.set(e.id,a);}a.set(authoredPointKey(p),p);}

  const textMode = opts.textMode || 'review';
  const {reservedFlags,handledWords,reviewWords}=classifyReviewStrokes(segments,adj,opts);
  // Text evidence and geometry topology answer different questions. The
  // previous unconstrained trace is read-only evidence, never a replacement
  // path; preserve its review IDs when topology changes the glyph grouping.
  if((textMode==='review'||textMode==='ocr-labels')&&(avoidedJunctionSnaps||retainedJunctionOverlaps)){
    const priorSnap=snapAndFilterLines(inputLines,opts,false);
    const prior=coalesceOverlappingSegments(priorSnap.segments,opts,false).segments;
    const evidence=classifyReviewStrokes(prior,buildAdjacency(prior).adj,opts);
    retainReviewLineage(evidence.reviewWords,segments,reservedFlags,reviewWords);
  }

  const { closedLoops, openSmoothCurves, collinearRuns } = extractGeometricPaths(segments, adj, reservedFlags, opts,protectedJunctionNodes);

  const createdSpecs = [], fallbackPaths=new Map();
  const pushSpec=(spec,fitOpts)=>{spec.fitTolerance=effectiveTolerance(spec.type,fitOpts);createdSpecs.push(spec);};
  // Collapsed/short source fragments are retained rather than erased without a replacement.
  const consumedSourceIds = new Set();
  const markConsumed = (ids) => { for (const id of ids) consumedSourceIds.add(id); };

  const stats = {
    inputLineCount: inputLines.length,
    curveFallbackCount:0,retainedPathSourceCount:0,
    dedupSavedCount: coalescedCount,
    overlapCandidates,overlapIndexVisits,endpointCandidateVisits,endpointPairChecks,completeLinkCertificates,angularRejects,mixedPruned,junctionCount:junctions.count,junctionFallbackCount:0,retainedJunctionOverlaps,
    collinearMergedCount: 0,
    circles: 0, ellipses: 0, arcs: 0, hexagons: 0, polygons: 0, lines: 0, polylines: 0, textLabels: 0,
    textReviewCount:reviewWords.length,retainedTextSourceCount:new Set(reviewWords.flatMap(w=>w.sourceIds)).size,
    outputEntityCount: 0,
    reductionPct: 0,
  };

  // 1. Classify closed loops -> HEXAGON / POLYGON / CIRCLE / ELLIPSE / closed LWPOLYLINE
  for (const loop of closedLoops) {
    const meta = representativeMeta(loop.segIndices, segments),fitOpts=pathOptions(opts,meta.sourceIds,byId);
    const nSeg = loop.segIndices.length;
    const pts = loop.pts;
    let emitted = null;

    if (opts.enableHexagons && nSeg >= 3 && nSeg <= 16) {
      const polyFit = fitRegularPolygon(pts, fitOpts);
      if (polyFit) {
        emitted = {
          type: 'LWPOLYLINE',
          category: polyFit.category,
          geometry: { vertices: polyFit.vertices, closed: true, elevation: polyFit.center.z || 0 },
          attributes: { flags: 1 },
          ...meta,
          sourceCount: meta.sourceIds.length,
          rmsErr: polyFit.maxErr,
        };
        if (polyFit.category === 'HEXAGON') stats.hexagons++;
        else stats.polygons++;
      }
    }

    if (!emitted && nSeg >= (opts.minCircleSegments || 8)) {
      const cFit = opts.enableCircles ? fitCircleKasa(pts) : null;
      const eFit = opts.enableEllipses && nSeg >= 8 ? fitEllipseAlgebraic(pts) : null;
      const cCov = cFit ? angularCoverageRad(pts, cFit.cx, cFit.cy, 0, cFit.r, cFit.r) : 0;
      const circleAspectOk = cFit && eFit ? eFit.ratio >= 0.93 : true;

      if (cFit && cFit.maxErr <= fitOpts.circleFitTol && cCov >= (Math.PI * 1.55) && circleAspectOk) {
        emitted = {
          type: 'CIRCLE',
          category: 'CIRCLE',
          geometry: { center: { x: cFit.cx, y: cFit.cy, z: cFit.z }, radius: cFit.r },
          attributes: {},
          ...meta,
          sourceCount: meta.sourceIds.length,
          rmsErr: cFit.rmsErr,
        };
        stats.circles++;
      } else if (eFit && eFit.maxErr <= fitOpts.ellipseFitTol) {
        const eCov = angularCoverageRad(pts, eFit.cx, eFit.cy, eFit.rotRad, eFit.a, eFit.b);
        if (eCov >= Math.PI * 1.5) {
          emitted = {
            type: 'ELLIPSE',
            category: 'ELLIPSE',
            geometry: {
              center: { x: eFit.cx, y: eFit.cy, z: eFit.z },
              majorAxis: eFit.majorAxis,
              ratio: eFit.ratio,
              startParam: 0,
              endParam: Math.PI * 2,
            },
            attributes: {},
            ...meta,
            sourceCount: meta.sourceIds.length,
            rmsErr: eFit.rmsErr,
          };
          stats.ellipses++;
        }
      }
    }

    if (!emitted) {
      const simp = douglasPeucker(pts,simplifyTolerance(fitOpts),true);
      emitted = {
        type: 'LWPOLYLINE',
        category: 'POLYLINE',
        geometry: { vertices: simp.map((p) => ({ x: p.x, y: p.y, z: p.z || 0, bulge: 0 })), closed: true, elevation: simp[0]?.z || 0 },
        attributes: { flags: 1 },
        ...meta,
        sourceCount: meta.sourceIds.length,
        rmsErr: 0,
      };
      stats.polylines++;
    }

    pushSpec(emitted,fitOpts);
    fallbackPaths.set(emitted,{pts,closed:true,opts:fitOpts});
    markConsumed(meta.sourceIds);
  }

  // 2. Ordered open paths -> native circular/elliptic arc or open polyline
  for (const curve of openSmoothCurves) {
    const meta = representativeMeta(curve.segIndices, segments),fitOpts=pathOptions(opts,meta.sourceIds,byId);
    const {spec,reasons}=classifyOpenPath(curve.pts,meta,byId,fitOpts);
    if(reasons.length)stats.curveFallbackCount++;
    if(!spec){stats.retainedPathSourceCount+=meta.sourceIds.length;continue;}
    pushSpec(spec,fitOpts);
    fallbackPaths.set(spec,{pts:curve.pts,closed:false,opts:fitOpts});
    if(spec.type==='ARC')stats.arcs++;
    else if(spec.type==='ELLIPSE')stats.ellipses++;
    else stats.polylines++;
    markConsumed(meta.sourceIds);
  }

  // 3. Collinear straight & oblique LINE runs
  for (const run of collinearRuns) {
    const meta = representativeMeta(run.segIndices, segments),fitOpts=pathOptions(opts,meta.sourceIds,byId);
    if (run.segIndices.length === 1 && meta.sourceIds.length === 1) {
      const single = segments[run.segIndices[0]];
      const orig = single.entity;
      const moved = Math.max(Math.hypot(single.s.x - orig.geometry.start.x, single.s.y - orig.geometry.start.y),Math.hypot(single.e.x - orig.geometry.end.x,single.e.y - orig.geometry.end.y)) > 1e-4;
      if (!moved) continue; // Keep untouched single native LINE in-place!
    }
    if (!opts.enableLines) continue;
    const fit = fitLineTLS(run.pts);
    if (fit && fit.maxErr <= Number(fitOpts.collinearOffsetTol)) {
      pushSpec({
        type: 'LINE',
        category: 'LINE',
        geometry: { start: fit.start, end: fit.end },
        attributes: {},
        ...meta,
        sourceCount: meta.sourceIds.length,
        rmsErr: fit.rmsErr,
      },fitOpts);
      fallbackPaths.set(createdSpecs[createdSpecs.length-1],{pts:run.pts,closed:false,opts:fitOpts});
      stats.lines++;
      if (meta.sourceIds.length > 1) stats.collinearMergedCount += meta.sourceIds.length - 1;
      markConsumed(meta.sourceIds);
    }
  }

  // 4. Explicit group-poly operation traces text-like source strokes.
  for (const word of handledWords) {
    if (textMode === 'group-poly') {
      const subRes = extractGeometricPaths(segments, adj, (() => {
        const mask = new Uint8Array(segments.length);
        mask.fill(1);
        for (const idx of word.segIndices) mask[idx] = 0;
        return mask;
      })(), opts,protectedJunctionNodes);
      for (const grp of [...subRes.closedLoops, ...subRes.openSmoothCurves, ...subRes.collinearRuns]) {
        const gMeta = representativeMeta(grp.segIndices, segments);
        if (grp.pts.length === 2) {
          createdSpecs.push({ type: 'LINE', category: 'LINE', geometry: { start: grp.pts[0], end: grp.pts[1] }, attributes: {}, ...gMeta, sourceCount: gMeta.sourceIds.length, rmsErr: 0 });
          stats.lines++;
        } else {
          const closed = subRes.closedLoops.includes(grp);
          createdSpecs.push({ type: 'LWPOLYLINE', category: 'POLYLINE', geometry: { vertices: grp.pts.map((p) => ({ x: p.x, y: p.y, z: p.z || 0, bulge: 0 })), closed, elevation: grp.pts[0]?.z || 0 }, attributes: { flags: closed ? 1 : 0 }, ...gMeta, sourceCount: gMeta.sourceIds.length, rmsErr: 0 });
          stats.polylines++;
        }
        markConsumed(gMeta.sourceIds);
      }
    }
  }

  // Every LINE-derived geometric replacement, including closed loops,
  // grouped strokes and straight runs, uses the same continuous checker.
  // Text inference and explicit POINT fitting have separate semantics.
  const verified=[];
  for(const candidate of createdSpecs){
    if(candidate.type==='MTEXT'){verified.push(candidate);continue;}
    const required=requiredJunctions(candidate,junctions.bySource);
    let spec=candidate;
    if(!explicitJunctionsPresent(spec,required)){
      spec=junctionReplacement(candidate,fallbackPaths.get(candidate),required);
      stats.junctionFallbackCount++;
      if(!spec){stats.retainedPathSourceCount+=candidate.sourceIds.length;continue;}
    }
    const tolerance=spec.fitTolerance??effectiveTolerance(spec.type,opts);
    let proof=verifyFiniteReplacement(spec,byId,tolerance);
    if(!proof.ok){
      const path=fallbackPaths.get(candidate);
      if(path){
        stats.curveFallbackCount++;
        for(const pts of [douglasPeucker(path.pts,simplifyTolerance(path.opts),path.closed),path.pts]){
          const fallback={...candidate,type:'LWPOLYLINE',category:'POLYLINE',geometry:{vertices:pts.map(p=>({x:p.x,y:p.y,z:p.z??0,bulge:0})),closed:path.closed,elevation:pts[0]?.z??0},attributes:{flags:path.closed?1:0},rmsErr:0,fitTolerance:path.opts.polygonFitTol};
          if(!explicitJunctionsPresent(fallback,required))continue;
          const check=verifyFiniteReplacement(fallback,byId,fallback.fitTolerance);
          if(check.ok){spec=fallback;proof=check;break;}
        }
      }
      if(!proof.ok){stats.retainedPathSourceCount+=candidate.sourceIds.length;continue;}
    }
    spec.continuousDeviation=proof;
    verified.push(spec);
  }
  createdSpecs.length=0;
  for(const spec of verified)createdSpecs.push(spec);
  consumedSourceIds.clear();
  for(const key of ['circles','ellipses','arcs','hexagons','polygons','lines','polylines','textLabels','collinearMergedCount'])stats[key]=0;
  for(const spec of createdSpecs){
    markConsumed(spec.sourceIds);
    const key={CIRCLE:'circles',ELLIPSE:'ellipses',ARC:'arcs',HEXAGON:'hexagons',POLYGON:'polygons',LINE:'lines',POLYLINE:'polylines',TEXT:'textLabels'}[spec.category];
    if(key)stats[key]++;
    if(spec.type==='LINE'&&spec.sourceIds.length>1)stats.collinearMergedCount+=spec.sourceIds.length-1;
  }
  const keptNativeCount = inputLines.length - consumedSourceIds.size;
  stats.outputEntityCount = keptNativeCount + createdSpecs.length;
  stats.reductionPct = inputLines.length > 0
    ? Number((((inputLines.length - stats.outputEntityCount) / inputLines.length) * 100).toFixed(1))
    : 0;

  return {
    sourceEntityIds: [...consumedSourceIds],
    createdSpecs,
    textCandidates: [...handledWords,...reviewWords],
    stats,
  };
}

// Keep the same public API and aggregate counts across compatible partitions.
export function analyzeOcrConversion(docOrEntities,userOptions={}){
 const entities=Array.isArray(docOrEntities)?docOrEntities:(docOrEntities?.entities||[]);
 const lines=entities.filter(e=>e&&!e.state?.deleted&&e.type==='LINE');
 const points=entities.filter(e=>e&&!e.state?.deleted&&e.type==='POINT');
 const inbound=collectNativeInboundHandles(docOrEntities);
 const referenced=e=>hasNativeInboundReference(e,inbound);
 const protectedSource=e=>referenced(e)||preserveNativeSource(e)||!!docOrEntities?.getLayer?.(e.layerId)?.locked||!!docOrEntities?.getLayer?.(e.layerId)?.frozen;
 const version=docOrEntities?.source?.acadVersion??entities.find(e=>e.ocrNativeVersion)?.ocrNativeVersion;
 const retainedReferencedCount=lines.filter(referenced).length+points.filter(referenced).length;
 const protectedLines=lines.filter(protectedSource),protectedIds=new Set(protectedLines.map(e=>e.id));
 const eligible=attachContextAnchors(lines.filter(e=>!protectedIds.has(e.id)),entities);
 const {groups,retained}=partitionPlanarLines(eligible);
 const contextual=new Map(eligible.map(e=>[e.id,e]));const context=entities.map(e=>contextual.get(e.id)||e);
 const reconcile=plan=>{const r=reconcileNativeIncidence(plan.createdSpecs,context,exactSourcePath);if(r.retained||r.recovered){plan.createdSpecs=r.specs;recountOcrPlan(plan);plan.stats.retainedBoundarySourceCount=r.retained;plan.stats.boundaryPathRecoveryCount=r.recovered;if(r.retained)plan.warnings.push(`${r.retained} original fragments retained to preserve shared native endpoints`);if(r.recovered)plan.warnings.push(`${r.recovered} proposals restored as exact source paths to preserve shared endpoints`);}};
 const opts={...DEFAULT_OCR_OPTIONS,...userOptions};
 const output=analyzePlanarPartition([],userOptions);
 if(opts.textMode==='ocr-labels'&&opts.selectedTextSet===true){
  const compatible=groups.length===1&&!retained.length&&!protectedLines.length;
  const r=compatible?analyzeSelectedText(groups[0],opts):{candidates:[],spec:null,reason:'Select one compatible planar word region; original strokes retained'};
  if(r.spec){output.createdSpecs=[r.spec];output.sourceEntityIds=[...r.spec.sourceIds];}
  output.textCandidates=r.candidates;
  const count=lines.length+points.length;
  Object.assign(output.stats,{inputLineCount:lines.length,inputPointCount:points.length,inputEntityCount:count,retainedPointCount:points.length,outputEntityCount:count-output.sourceEntityIds.length+output.createdSpecs.length,textLabels:r.spec?1:0,textReviewCount:r.candidates.length,retainedTextSourceCount:lines.length-output.sourceEntityIds.length,retainedProtectedCount:protectedLines.length+points.filter(protectedSource).length,retainedReferencedCount,retainedNonPlanarCount:retained.length,partitionCount:groups.length,toleranceMode:opts.toleranceMode,localScaleFraction:opts.localScaleFraction,continuousDeviation:{verifiedCount:0,maxUpperBound:null},sourceDeviation:{sampleCount:0,max:null,rms:null,overTolerance:0,unmeasured:r.spec?1:0}});
  output.stats.reductionPct=count?Number((100*(count-output.stats.outputEntityCount)/count).toFixed(1)):0;
  output.retainedNonPlanarIds=retained;output.warnings=r.reason?[r.reason]:[];
  if(retainedReferencedCount)output.warnings.push(retainedReferencedCount+' inbound-referenced native records retained unchanged');
  reconcile(output);applyNativeVersion(output,version);output.stats.sourceDeviation.unmeasured=output.createdSpecs.length;output.stats.retainedTextSourceCount=lines.length-output.sourceEntityIds.length;
  return output;
 }
 for(const group of groups){
  const r=analyzePlanarPartition(group,userOptions);
  for(const id of r.sourceEntityIds)output.sourceEntityIds.push(id);
  for(const spec of r.createdSpecs)output.createdSpecs.push(spec);
  for(const candidate of r.textCandidates)output.textCandidates.push(candidate);
  for(const k of Object.keys(output.stats))if(k!=='reductionPct')output.stats[k]+=r.stats[k]||0;
 }
 output.stats.toleranceMode=toleranceModes.includes(opts.toleranceMode)?opts.toleranceMode:'fixed';
 output.stats.localScaleFraction=opts.localScaleFraction;
 const pointResult=userOptions.selectedPointSet===true&&!lines.length&&!points.some(protectedSource)?reconstructSelectedPoints(points,opts):{specs:[],retained:points.length};
 for(const spec of pointResult.specs){output.createdSpecs.push(spec);output.sourceEntityIds.push(...spec.sourceIds);if(spec.type==='LINE')output.stats.lines++;else if(spec.type==='CIRCLE')output.stats.circles++;else if(spec.type==='ELLIPSE')output.stats.ellipses++;}
 output.stats.inputLineCount=lines.length;
 output.stats.inputPointCount=points.length;
 output.stats.retainedPointCount=pointResult.retained;
 output.stats.inputEntityCount=lines.length+points.length;
 output.stats.outputEntityCount=output.stats.inputEntityCount-output.sourceEntityIds.length+output.createdSpecs.length;
 output.stats.reductionPct=output.stats.inputEntityCount?Number((100*(output.stats.inputEntityCount-output.stats.outputEntityCount)/output.stats.inputEntityCount).toFixed(1)):0;
 output.retainedNonPlanarIds=retained;
 output.stats.retainedNonPlanarCount=retained.length;
 output.stats.partitionCount=groups.length;
 output.stats.retainedProtectedCount=protectedLines.length+points.filter(protectedSource).length;
 output.stats.retainedReferencedCount=retainedReferencedCount;
 output.warnings=[];reconcile(output);applyNativeVersion(output,version);
 if(points.length&&!lines.length)output.stats.retainedPointCount=points.length-output.sourceEntityIds.length;
 const verified=output.createdSpecs.filter(s=>s.continuousDeviation?.ok);
 output.stats.continuousDeviation={verifiedCount:verified.length,maxUpperBound:verified.length?verified.reduce((m,s)=>Math.max(m,s.continuousDeviation.upperBound),0):null};
 if(retained.length)output.warnings.push(retained.length+' nonplanar or invalid LINE records retained unchanged');
 if(output.stats.retainedProtectedCount)output.warnings.push(output.stats.retainedProtectedCount+' protected native records retained unchanged');
 if(retainedReferencedCount)output.warnings.push(retainedReferencedCount+' inbound-referenced native records retained unchanged');
 if(opts.textMode==='ocr-labels'&&!opts.selectedTextSet)output.warnings.push('Whole-drawing text recognition is review-only; use selected text scope for native labels');
 if(output.stats.textReviewCount)output.warnings.push(output.stats.textReviewCount+' unverified text candidates retained as original strokes');
 if(output.stats.junctionFallbackCount)output.warnings.push(output.stats.junctionFallbackCount+' geometry proposals adjusted to preserve explicit junction vertices');
 if(output.stats.retainedPathSourceCount)output.warnings.push(output.stats.retainedPathSourceCount+' original fragments retained after continuous geometry verification');
 if(points.length&&pointResult.retained)output.warnings.push(pointResult.retained+' POINT records retained; select a single planar compatible point set for analytic reconstruction');
 const quality=measureSourceDeviation(output.createdSpecs,new Map([...lines,...points].map(e=>[e.id,e])),opts);
 output.stats.sourceDeviation=quality;
 if(quality.overTolerance)output.warnings.push(quality.overTolerance+' reconstructed shapes exceed source-sample tolerance; inspect preview or archive source fragments');
 return output;
}
