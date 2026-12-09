/**
 * macro/macro-cad-bridge-modify.js
 *
 * Native CAD Macro handlers for MOVE, STRETCH, and DELETE,
 * keeping macro-cad-bridge.js modular and under the 600-line gate.
 */

import {
  MoveEntitiesCommand,
  DeleteEntitiesCommand,
  GripEditCommand,
  CompositeCadCommand,
  ConvertOcrToNativeCommand,
} from '../core/commands/cad/index.js';
import {captureOcrRecords} from '../runtime/cad/ocr-analysis-protocol.js';
import { analyzeOcrConversion, autoSuggestOcrOptions } from '../core/geometry/ocr-reconstruct/index.js';

function resolveIds(doc, session, ctx, rawToken = null) {
  if (rawToken) {
    const parts = String(rawToken).split(',').map((s) => s.trim()).filter(Boolean);
    const matched = parts.filter((id) => doc.getEntity(id) || session.getEntity(id));
    if (matched.length === parts.length && matched.length > 0) return matched;
  }
  const sel = session.selectionManager?.getIds?.() || [];
  if (sel.length) return sel;
  return (ctx.lastEntities || []).map((e) => e?.id).filter((id) => id && (doc.getEntity(id) || session.getEntity(id)));
}

function inBox(pt, box) {
  if (!pt || !box) return true;
  return pt.x >= box.minX && pt.x <= box.maxX && pt.y >= box.minY && pt.y <= box.maxY;
}

function parseBoxOpt(rawBox) {
  if (!rawBox) return null;
  const nums = String(rawBox).split(',').map((n) => Number(n.trim()));
  if (nums.length < 4 || nums.some((n) => !Number.isFinite(n))) return null;
  return {
    minX: Math.min(nums[0], nums[2]),
    maxX: Math.max(nums[0], nums[2]),
    minY: Math.min(nums[1], nums[3]),
    maxY: Math.max(nums[1], nums[3]),
  };
}

export function executeModifyMacroCommand(cmdName, _args, ctx, helpers) {
  const { target, values, opts, parseCadPoint } = helpers;
  const { coordinator, session, renderer } = target;
  const doc = session.document;

  if (cmdName === 'MOVE') {
    const firstIsId = values.length >= 2 && resolveIds(doc, session, ctx, values[0]).length > 0 && Boolean(doc.getEntity(String(values[0]).split(',')[0].trim()));
    const ids = firstIsId ? resolveIds(doc, session, ctx, values[0]) : resolveIds(doc, session, ctx, null);
    const deltaTok = firstIsId ? values[1] : values[0];
    if (!ids.length) throw new Error('MOVE requires selected entity IDs or target entities');
    if (!deltaTok) throw new Error('MOVE requires displacement vector: MOVE [id] dx,dy[,dz]');
    const d = parseCadPoint(deltaTok, { x: 0, y: 0, z: 0 });
    const res = session.executeCommand(new MoveEntitiesCommand(ids, d.x, d.y, d.z || 0));
    renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    const moved = ids.map((id) => session.getEntity(id)).filter(Boolean);
    coordinator?.gripController?.setSelectedEntities?.(moved, doc);
    ctx.lastEntities = moved;
    return { cadEntities: moved, renderModel: res.renderModel, message: `CAD MOVE applied (${moved.length} entities by ${d.x},${d.y},${d.z || 0})` };
  }

  if (cmdName === 'STRETCH') {
    const firstIsId = values.length >= 2 && Boolean(doc.getEntity(String(values[0]).split(',')[0].trim()));
    const ids = firstIsId ? resolveIds(doc, session, ctx, values[0]) : resolveIds(doc, session, ctx, null);
    const deltaTok = firstIsId ? values[1] : values[0];
    if (!ids.length) throw new Error('STRETCH requires selected entity IDs');
    if (!deltaTok) throw new Error('STRETCH requires displacement vector: STRETCH [id] dx,dy[,dz] [BOX=x1,y1,x2,y2]');
    const d = parseCadPoint(deltaTok, { x: 0, y: 0, z: 0 });
    const box = parseBoxOpt(opts.BOX);
    const cmds = [];
    const wholeIds = [];

    for (const id of ids) {
      const ent = doc.getEntity(id);
      if (!ent || !ent.geometry) continue;
      const g = ent.geometry;
      if (ent.type === 'LINE' && box) {
        const sIn = inBox(g.start, box);
        const eIn = inBox(g.end, box);
        if (sIn && eIn) wholeIds.push(id);
        else if (sIn) cmds.push(new GripEditCommand(id, 'start', { x: g.start.x + d.x, y: g.start.y + d.y, z: (g.start.z || 0) + (d.z || 0) }));
        else if (eIn) cmds.push(new GripEditCommand(id, 'end', { x: g.end.x + d.x, y: g.end.y + d.y, z: (g.end.z || 0) + (d.z || 0) }));
      } else if ((ent.type === 'LWPOLYLINE' || ent.type === 'POLYLINE') && box && Array.isArray(g.vertices)) {
        const idxIn = g.vertices.map((v, idx) => (inBox(v, box) ? idx : -1)).filter((idx) => idx >= 0);
        if (idxIn.length === g.vertices.length && g.vertices.length > 0) wholeIds.push(id);
        else {
          for (const idx of idxIn) {
            const v = g.vertices[idx];
            const is3dPoly = Boolean(ent.attributes?.flags & 8);
            const base = { x: v.x, y: v.y, z: v.z ?? g.elevation ?? 0 };
            cmds.push(new GripEditCommand(id, idx, { x: base.x + d.x, y: base.y + d.y, z: is3dPoly ? (base.z + (d.z || 0)) : base.z }));
          }
        }
      } else {
        const anchorPt = g.center || g.insertionPoint || g.point || g.anchor || g.controlPoints?.[0] || g.points?.[0] || g.defPoints?.p11 || null;
        if (!box || inBox(anchorPt, box)) wholeIds.push(id);
      }
    }

    if (wholeIds.length) cmds.push(new MoveEntitiesCommand(wholeIds, d.x, d.y, d.z || 0));
    if (!cmds.length) throw new Error('STRETCH matched no vertices inside BOX');
    const res = session.executeCommand(new CompositeCadCommand(cmds, 'STRETCH'));
    renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    const stretched = ids.map((id) => session.getEntity(id)).filter(Boolean);
    coordinator?.gripController?.setSelectedEntities?.(stretched, doc);
    ctx.lastEntities = stretched;
    return { cadEntities: stretched, renderModel: res.renderModel, message: `CAD STRETCH applied (${stretched.length} entities)` };
  }

  if (cmdName === 'DELETE') {
    const ids = values.length
      ? values.flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter((id) => Boolean(doc.getEntity(id) || session.getEntity(id)))
      : resolveIds(doc, session, ctx, null);
    if (!ids.length) throw new Error('DELETE requires entity IDs or active selection');
    const res = session.executeCommand(new DeleteEntitiesCommand(ids));
    renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    session.selectionManager?.clear?.();
    coordinator?.gripController?.clearSelection?.();
    renderer?.highlightEntityIds?.([]);
    ctx.lastEntities = [];
    return { cadEntities: [], renderModel: res.renderModel, message: `CAD DELETE removed ${ids.length} entity(s)` };
  }

  if (cmdName === 'OCR_CONVERT') {
    const selected=String(opts.SCOPE||'').toUpperCase()==='SEL';
    const ids=selected?(session.selectionManager?.getIds?.()||[]):[];
    const isEditable=e=>e&&!e.state?.deleted&&!doc.getLayer(e.layerId||'0')?.locked&&!doc.getLayer(e.layerId||'0')?.frozen;
    const targetEnts=(selected?ids.map(id=>doc.getEntity(id)):doc.entities).filter(isEditable);
    const runOpts={...autoSuggestOcrOptions(targetEnts),selectedTextSet:selected,selectedPointSet:selected};
    const positive=(key,value)=>{const n=Number(value);if(Number.isFinite(n)&&n>0)runOpts[key]=n;};
    const finite=(key,value)=>{if(value!=null&&String(value).trim()!==''&&Number.isFinite(Number(value)))runOpts[key]=Number(value);};
    if(Number(opts.GAP)>0){positive('endpointGapTol',opts.GAP);positive('overlapDedupTol',Math.max(.005,Number((Number(opts.GAP)*.6).toFixed(4))));positive('collinearOffsetTol',Math.max(.005,Number((Number(opts.GAP)*.8).toFixed(4))));}
    if(Number(opts.FIT)>0){for(const key of ['circleFitTol','arcFitTol','polygonFitTol'])positive(key,opts.FIT);positive('ellipseFitTol',Math.max(.06,Number(opts.FIT)*1.4));}
    for(const [key,value] of [['collinearAngleTolDeg',opts.ANGLE],['overlapDedupTol',opts.OVERLAP],['collinearOffsetTol',opts.OFFSET],['ellipseFitTol',opts.ELLIPSEFIT],['arcFitTol',opts.ARCFIT],['polygonFitTol',opts.POLYFIT],['localScaleFraction',opts.CHORDFRAC],['textConfidenceMin',opts.CONF]])positive(key,value);
    finite('curveChordAngleTolDeg',opts.CHORDANGLE);finite('textMarginMin',opts.MARGIN);finite('textRotationDeg',opts.ROT);
    if(['fixed','partition','local'].includes(opts.TOLERANCE))runOpts.toleranceMode=opts.TOLERANCE;
    if(['review','ocr-labels','group-poly','skip'].includes(opts.TEXT))runOpts.textMode=opts.TEXT;
    if(opts.TRANSCRIPT!=null){try{runOpts.textTranscription=decodeURIComponent(opts.TRANSCRIPT);}catch{throw new Error('OCR_CONVERT TRANSCRIPT must be URI encoded');}}
    if(['ALL','CURVES','HEX_LINES','LINES'].includes(opts.SHAPES)){
      const shape=opts.SHAPES;runOpts.enableCircles=runOpts.enableEllipses=runOpts.enableArcs=shape==='ALL'||shape==='CURVES';
      runOpts.enableHexagons=shape==='ALL'||shape==='HEX_LINES';runOpts.enableLines=shape!=='CURVES';
    }
    runOpts.replaceMode=String(opts.MODE||'').toLowerCase()==='archive-layer'?'archive-layer':'replace';
    if(opts.ARCHIVENAME!=null){try{runOpts.archiveLayerName=decodeURIComponent(opts.ARCHIVENAME);}catch{throw new Error('OCR_CONVERT ARCHIVENAME must be URI encoded');}}
    const plan = analyzeOcrConversion(captureOcrRecords(targetEnts,doc), runOpts);
    if (!plan.sourceEntityIds.length || !plan.createdSpecs.length) {
      return {cadEntities:[],stats:plan.stats,warnings:plan.warnings,message:'OCR_CONVERT: '+(plan.warnings?.join(' · ')||'No fragments matched tolerances')};
    }
    const cmd = new ConvertOcrToNativeCommand({
      sourceEntityIds: plan.sourceEntityIds,
      createdSpecs: plan.createdSpecs,
      replaceMode: runOpts.replaceMode,
      archiveLayerName:runOpts.archiveLayerName,
    });
    const res = session.executeCommand(cmd);
    renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    ctx.lastEntities = cmd.createdEntities;
    const s = plan.stats;
    return {
      cadEntities: cmd.createdEntities,
      renderModel: res.renderModel,
      stats: s,warnings:plan.warnings,
      message: `OCR_CONVERT: ${cmd.appliedSourceIds.length} frags -> ${cmd.createdEntities.length} native (-${s.reductionPct}%) [O:${s.circles} E:${s.ellipses} A:${s.arcs} H:${s.hexagons} L:${s.lines} T:${s.textLabels}]${cmd.retainedReferencedIds.length?' · Native references preserved; affected replacements retained':''}${cmd.retainedStaleCount?' · '+cmd.retainedStaleCount+' changed/unverified sources retained':''}${cmd.retainedDuplicateCount?' · '+cmd.retainedDuplicateCount+' conflicting source claims retained':''}${cmd.retainedUnverifiedCount?' · '+cmd.retainedUnverifiedCount+' unverified output proposals retained':''}${(s.retainedAppearanceCount||0)+(cmd.retainedAppearanceCount||0)?' · '+((s.retainedAppearanceCount||0)+(cmd.retainedAppearanceCount||0))+' patterned or unresolved native stroke records retained':''}${cmd.retainedBoundaryCount?' · Shared endpoints preserved; '+cmd.retainedBoundaryCount+' original fragments retained':''}${cmd.replaceMode==='archive-layer'&&cmd.appliedSourceIds.length?' · Archive: '+cmd.archiveLayerName:''}`,
    };
  }

  return null;
}
