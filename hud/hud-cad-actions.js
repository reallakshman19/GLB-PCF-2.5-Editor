/**
 * hud/hud-cad-actions.js
 *
 * Executes interactive CAD HUD actions (Draw commits, Insert/Block placement,
 * Transform/Modify commands, Annotate placement, Command bar & Macro integration).
 */

import { parseDraftCommandOrThrow } from '../editor/draft-command-parser.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import {
  AddEntityCommand,
} from '../core/commands/cad/index.js';
import { buildEllipseGeometry, buildRegularPolygonVertices } from '../core/geometry/cad-primitive-generators.js';
import { formatToolMacroPreview } from './hud-cad-schema.js';

const numOr = (v, fb) => (String(v ?? '').trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : fb);
export const clonePt = (p) => (p ? { x: Number(p.x) || 0, y: Number(p.y) || 0, z: Number(p.z) || 0 } : null);

export const fmtPtTok = (p) => {
  const x = Math.round((Number(p?.x) || 0) * 100) / 100;
  const y = Math.round((Number(p?.y) || 0) * 100) / 100;
  const z = Math.round((Number(p?.z) || 0) * 100) / 100;
  return Math.abs(z) > 1e-4 ? `${x},${y},${z}` : `${x},${y}`;
};

export function parsePt(raw, base = { x: 0, y: 0, z: 0 }, axisLock = 'X') {
  const txt = String(raw ?? '').trim();
  if (!txt) return null;
  return clonePt(parseDraftCommandOrThrow(txt, clonePt(base) || { x: 0, y: 0, z: 0 }, { axisLock }).toPoint);
}

export function executeHudCadAction(action, ctx) {
  const {
    coordinator,
    snap,
    getMacroTerminal,
    setViewerStatus,
    setLastMeasurement,
    updateField,
    clearField,
    sync,
  } = ctx;
  const { family, tool, inputs } = snap;
  const macroTerm = getMacroTerminal?.();
  const draft = coordinator.draftController;
  const insert = coordinator.insertController;
  const mod = coordinator.modifyController;
  const layerId = coordinator.session?.activeLayer || '0';

  const recordMacro = (line, message = '') => {
    if (line) macroTerm?.recordCadMacro?.(line, { message });
  };

  const commitCadEntity = (entity, macroLine, message) => {
    const res = coordinator.session.executeCommand(new AddEntityCommand(entity));
    coordinator._ctx?.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    coordinator._ctx?.syncCadTree?.();
    recordMacro(macroLine, message);
    setViewerStatus?.(message, 'ok');
    return res;
  };

  const resolveTransformIds = (controller) => {
    const ids = controller?.targetEntityIds?.length
      ? [...controller.targetEntityIds]
      : (coordinator.session?.selectionManager?.getIds?.() || []);
    return ids.filter((id) => Boolean(coordinator.session?.getEntity?.(id)));
  };

  const finishHudTransform = (tc, out, macroLine, message, errText) => {
    if (!out) throw new Error(errText || `${tool} produced no change`);
    coordinator._ctx?.syncCadTree?.();
    recordMacro(macroLine, message);
    setViewerStatus?.(message, 'ok');
    tc.cancelTool?.();
    coordinator._ctx?.clearActiveToolUi?.();
    clearField?.('coordInput');
    return out;
  };

  if (action === 'cad-cmd-run') {
    const raw = String(inputs.cmdInput || '').trim();
    if (!raw) return;
    const cmdRes = coordinator.commandBar?.submit?.(raw);
    const res = cmdRes !== undefined ? cmdRes : macroTerm?.executeInputLine?.(raw);
    if (res?.ok === false) throw new Error(res.error || `Command failed: ${raw}`);
    if (res?.result?.message) setViewerStatus?.(res.result.message, 'ok');
    if (res && !res.result) recordMacro(raw, `CMD ${raw}`);
    clearField?.('cmdInput');
    sync();
    return;
  }

  if (action === 'cad-toggle-macro') {
    const btn = typeof document !== 'undefined' && document.getElementById('hifi-btn-macro-toggle');
    if (btn) btn.click();
    else {
      const tray = typeof document !== 'undefined' && document.getElementById('hifi-macro-tray');
      tray?.classList?.toggle('open');
    }
    return;
  }
  if (action === 'cad-toggle-layers') { coordinator.layerManager?.toggle?.(); return; }
  if (action === 'cad-clear-sel') { coordinator.clearSelection?.(); sync(); return; }
  if (action === 'cad-macro-run') {
    const line = formatToolMacroPreview(snap);
    if (!line) return;
    const res = macroTerm ? macroTerm.executeInputLine?.(line) : coordinator.commandBar?.submit?.(line);
    if (res?.ok === false) throw new Error(res.error || `Macro rejected: ${line}`);
    sync();
    return;
  }

  if (family === 'convert' && tool === 'OCR_CONVERT' && coordinator.ocrConvertController) {
    const oc = coordinator.ocrConvertController;
    const after=(result,done)=>result&&typeof result.then==='function'?result.then(done):done(result);
    if (action === 'cad-ocr-preview') return after(oc.analyzePreview(),()=>sync());
    if (action === 'cad-ocr-auto') return after(oc.resetAutoTolerances(),()=>sync());
    if (action === 'cad-ocr-apply') return after(oc.applyConversion(),res=>{
      if(res?.cancelled||res?.noChange){if(res?.message)setViewerStatus?.(res.message,'warn');sync();return;}
      if (!res?.ok) throw new Error(res?.error || 'OCR convert failed');
      coordinator._ctx?.clearActiveToolUi?.();
      coordinator._ctx?.syncCadTree?.();
      coordinator._syncDirtyIndicator?.();
      recordMacro(formatToolMacroPreview(snap), res.message);
      setViewerStatus?.(res.message, 'ok');
      sync();
    });
  }
  if (action === 'cad-macro-append') {
    const line = formatToolMacroPreview(snap);
    if (line && macroTerm) {
      macroTerm.appendScriptLine?.(line);
      const tray = typeof document !== 'undefined' && document.getElementById('hifi-macro-tray');
      if (tray && !tray.classList.contains('open')) document.getElementById('hifi-btn-macro-toggle')?.click();
    }
    return;
  }

  if (family === 'draft' && draft) {
    const base = draft.anchorPoint || { x: 0, y: 0, z: 0 };
    if (action === 'cad-draft-add') {
      let pt = parsePt(inputs.coordInput, base, inputs.axis || 'X');
      const hasCoord = Boolean(pt);
      if (!pt) {
        const len = Math.max(0.01, Math.abs(numOr(inputs.length, 1000))) * (Number(inputs.sign) < 0 ? -1 : 1);
        const ax = inputs.axis || 'X';
        if (ax === 'Y') pt = { x: base.x, y: base.y + len, z: base.z };
        else if (ax === 'Z') pt = { x: base.x, y: base.y, z: base.z + len };
        else pt = { x: base.x + len, y: base.y, z: base.z };
      }
      if (!draft.anchorPoint && (!hasCoord || tool === 'line')) draft.handlePointClick(base);
      const prevCount = coordinator.session.document.entities.length;
      draft.handlePointClick(pt);
      clearField?.('coordInput');
      if (tool === 'line' && coordinator.session.document.entities.length > prevCount) {
        recordMacro(`LINE ${fmtPtTok(base)} ${fmtPtTok(pt)}`, 'Line segment created');
      }
      sync();
      return;
    }
    if (action === 'cad-draft-undo-pt') {
      if (draft.chainPoints.length > 1) {
        draft.chainPoints.pop();
        draft.anchorPoint = { ...draft.chainPoints.at(-1) };
        draft._updatePreview?.();
      } else if (draft.chainPoints.length === 1) {
        draft.chainPoints = [];
        draft.anchorPoint = null;
        draft._clearPreview?.();
      }
      sync();
      return;
    }
    if (action === 'cad-draft-close' || action === 'cad-draft-finish') {
      const close = action === 'cad-draft-close' || inputs.closed === 'Closed';
      const ptsSnapshot = [...(draft.chainPoints || [])];
      const ok = draft.commitActiveChain(close);
      if (ok && ptsSnapshot.length >= 2) {
        if (tool === 'line') {
          if (close) recordMacro(`LINE ${fmtPtTok(ptsSnapshot.at(-1))} ${fmtPtTok(ptsSnapshot[0])}`, 'Line closed');
        } else {
          const cmdName = tool === 'spline' ? 'SPLINE' : 'POLYLINE';
          recordMacro(`${cmdName} ${ptsSnapshot.map(fmtPtTok).join(' ')}${close ? ' C' : ''}`, `${cmdName} committed`);
        }
      }
      sync();
      return;
    }
    if (action === 'cad-draft-reset') {
      draft.anchorPoint = null;
      draft.chainPoints = [];
      draft._clearPreview?.();
      sync();
      return;
    }
    if (action === 'cad-draft-rect') {
      const c1 = draft.anchorPoint || { x: 0, y: 0, z: 0 };
      const parsedC2 = parsePt(inputs.coordInput, c1);
      const w = numOr(inputs.width, 1000);
      const h = numOr(inputs.height, 500);
      const c2 = parsedC2 || { x: c1.x + w, y: c1.y + h, z: c1.z };
      if (Math.abs(c2.x - c1.x) <= 1e-4 || Math.abs(c2.y - c1.y) <= 1e-4) {
        throw new Error('Rectangle requires non-zero Width and Height');
      }
      const ent = new DxfEntity({
        type: 'LWPOLYLINE', layerId,
        geometry: { vertices: [{ x: c1.x, y: c1.y }, { x: c2.x, y: c1.y }, { x: c2.x, y: c2.y }, { x: c1.x, y: c2.y }], closed: true },
        state: { generated: true, modified: true },
      });
      commitCadEntity(ent, `RECTANGLE ${fmtPtTok(c1)} ${fmtPtTok(c2)}`, 'Rectangle created');
      draft.anchorPoint = null; draft.chainPoints = []; draft._clearPreview?.(); clearField?.('coordInput');
      sync();
      return;
    }
    if (action === 'cad-draft-polygon') {
      const sides = Math.max(3, Math.round(numOr(inputs.sides, 6)));
      const inscribed = inputs.fit !== 'Circumscribed';
      draft.polygonSides = sides;
      draft.polygonInscribed = inscribed;
      if (draft.anchorPoint && inputs.coordInput) {
        const ref = parsePt(inputs.coordInput, draft.anchorPoint);
        if (ref) { draft.handlePointClick(ref); clearField?.('coordInput'); sync(); return; }
      }
      const center = draft.anchorPoint || parsePt(inputs.coordInput, { x: 0, y: 0, z: 0 }) || { x: 0, y: 0, z: 0 };
      const rad = Math.max(0.1, numOr(inputs.radius, 500));
      const vertices = buildRegularPolygonVertices(center, { x: center.x + rad, y: center.y, z: center.z }, sides, { inscribed });
      const ent = new DxfEntity({ type: 'LWPOLYLINE', layerId, geometry: { vertices, closed: true }, state: { generated: true, modified: true } });
      commitCadEntity(ent, `POLYGON ${fmtPtTok(center)} R=${rad} SIDES=${sides}${inscribed ? '' : ' CIRCUMSCRIBED'}`, `${sides}-sided Polygon created`);
      draft.anchorPoint = null; draft.chainPoints = []; draft._clearPreview?.(); clearField?.('coordInput');
      sync();
      return;
    }
    if (action === 'cad-draft-circle') {
      if (draft.anchorPoint && inputs.coordInput) {
        const edge = parsePt(inputs.coordInput, draft.anchorPoint);
        if (edge) { draft.handlePointClick(edge); clearField?.('coordInput'); sync(); return; }
      }
      const center = draft.anchorPoint || parsePt(inputs.coordInput, { x: 0, y: 0, z: 0 }) || { x: 0, y: 0, z: 0 };
      const rawR = numOr(inputs.radiusVal, 500);
      if (!(rawR > 0)) throw new Error('Circle requires a positive radius / diameter');
      const radius = inputs.circleMode === 'Diameter' ? rawR / 2 : rawR;
      const ent = new DxfEntity({ type: 'CIRCLE', layerId, geometry: { center, radius }, state: { generated: true, modified: true } });
      commitCadEntity(ent, `CIRCLE ${fmtPtTok(center)} R=${radius}`, `Circle R=${radius} created`);
      draft.anchorPoint = null; draft.chainPoints = []; draft._clearPreview?.(); clearField?.('coordInput');
      sync();
      return;
    }
    if (action === 'cad-draft-arc') {
      if (draft.anchorPoint && inputs.coordInput) {
        const pt = parsePt(inputs.coordInput, draft.anchorPoint);
        if (pt) { draft.handlePointClick(pt); clearField?.('coordInput'); sync(); return; }
      }
      const center = draft.anchorPoint || parsePt(inputs.coordInput, { x: 0, y: 0, z: 0 }) || { x: 0, y: 0, z: 0 };
      const radius = numOr(inputs.radius, 500);
      if (!(radius > 0)) throw new Error('Arc requires a positive radius');
      const startAngle = numOr(inputs.startAngle, 0);
      const endAngle = numOr(inputs.endAngle, 90);
      if (Math.abs(endAngle - startAngle) < 1e-4) throw new Error('Arc requires Start and End angles to differ');
      const ent = new DxfEntity({ type: 'ARC', layerId, geometry: { center, radius, startAngle, endAngle }, state: { generated: true, modified: true } });
      commitCadEntity(ent, `ARC ${fmtPtTok(center)} R=${radius} START=${startAngle} END=${endAngle}`, 'Arc created');
      draft.anchorPoint = null; draft.chainPoints = []; draft._clearPreview?.(); clearField?.('coordInput');
      sync();
      return;
    }
    if (action === 'cad-draft-ellipse') {
      if (draft.anchorPoint && inputs.coordInput) {
        const pt = parsePt(inputs.coordInput, draft.anchorPoint);
        if (pt) { draft.handlePointClick(pt); clearField?.('coordInput'); sync(); return; }
      }
      const center = draft.anchorPoint || parsePt(inputs.coordInput, { x: 0, y: 0, z: 0 }) || { x: 0, y: 0, z: 0 };
      const mr = Math.max(0.1, numOr(inputs.majorRadius, 600));
      const ang = (numOr(inputs.angleDeg, 0) * Math.PI) / 180;
      const ratio = Math.min(1, Math.max(0.05, numOr(inputs.ratio, 0.5)));
      const majorPt = { x: center.x + mr * Math.cos(ang), y: center.y + mr * Math.sin(ang), z: center.z };
      const geom = buildEllipseGeometry(center, majorPt, mr * ratio);
      const ent = new DxfEntity({ type: 'ELLIPSE', layerId, geometry: geom, state: { generated: true, modified: true } });
      commitCadEntity(ent, `ELLIPSE ${fmtPtTok(center)} @${mr}<${numOr(inputs.angleDeg, 0)} RATIO=${ratio}`, 'Ellipse created');
      draft.anchorPoint = null; draft.chainPoints = []; draft._clearPreview?.(); clearField?.('coordInput');
      sync();
      return;
    }
  }

  if (family === 'insert' && insert) {
    if (action === 'cad-insert-rot90') { updateField('rotOffset', (numOr(inputs.rotOffset, 0) + 90) % 360); return; }
    if (action === 'cad-insert-commit') {
      const pt = parsePt(inputs.coordInput) || insert.currentPreviewPoint || { x: 0, y: 0, z: 0 };
      if (tool === 'BLOCK') {
        const bName = inputs.blockName || insert.activeBlockName;
        const scale = Math.max(0.01, numOr(inputs.scale, 1));
        const rot = numOr(inputs.rotOffset, 0);
        const ent = insert.insertBlock?.(bName, pt, rot, scale);
        if (!ent) throw new Error(`Unknown DXF block: ${bName}`);
        coordinator._ctx?.syncCadTree?.();
        clearField?.('coordInput');
        recordMacro(`INSERT ${bName} ${fmtPtTok(pt)} ROT=${rot} SCALE=${scale}`, `Block ${bName} inserted`);
      } else {
        const align = insert.computeAlignment?.(pt) || { point: pt, angleDeg: numOr(inputs.rotOffset, 0) };
        const rot = numOr(inputs.rotOffset, 0) ? numOr(inputs.rotOffset, 0) : align.angleDeg;
        const ent = insert.insertComponent?.(tool, align.point, rot);
        if (!ent) throw new Error(`Unable to insert ${tool}`);
        if (inputs.size) ent.attributes.size = String(inputs.size);
        if (inputs.rating) ent.attributes.rating = String(inputs.rating);
        if (inputs.subtype) ent.attributes.subtype = String(inputs.subtype);
        coordinator._ctx?.syncCadTree?.();
        clearField?.('coordInput');
        recordMacro(formatToolMacroPreview({ ...snap, previewPoint: align.point }), `${tool} inserted`);
      }
      sync();
      return;
    }
  }

  if (family === 'modify' || family === 'convert') {
    const tc = mod?.transformController, bc = mod?.breakJoinController, uc = mod?.utilityController;
    if (action === 'cad-mod-confirm-sel' && tc?.activeTool) {
      const ids = resolveTransformIds(tc);
      if (!ids.length) throw new Error('Select at least one entity first');
      tc.targetEntityIds = ids; tc.step = 1; tc._updatePrompt?.();
      sync();
      return;
    }
    if (action === 'cad-mod-apply') {
      if (['MOVE', 'COPY', 'STRETCH'].includes(tool) && tc) {
        const ids = resolveTransformIds(tc);
        if (!ids.length) throw new Error(`${tool} requires selected entity IDs`);
        const parsedDelta = parsePt(inputs.coordInput, tc.basePoint || { x: 0, y: 0, z: 0 });
        const dx = parsedDelta && tc.basePoint ? (parsedDelta.x - tc.basePoint.x) : (parsedDelta ? parsedDelta.x : numOr(inputs.dx, 0));
        const dy = parsedDelta && tc.basePoint ? (parsedDelta.y - tc.basePoint.y) : (parsedDelta ? parsedDelta.y : numOr(inputs.dy, 0));
        const dz = parsedDelta && tc.basePoint ? ((parsedDelta.z || 0) - (tc.basePoint.z || 0)) : (parsedDelta ? (parsedDelta.z || 0) : numOr(inputs.dz, 0));
        const deltaTok = `${dx},${dy}${dz ? `,${dz}` : ''}`;
        if (tool === 'COPY') {
          const out = tc._executeCopy?.(ids, dx, dy, dz);
          finishHudTransform(tc, out, `COPY ${deltaTok}`, `COPY applied to ${ids.length} entity(s)`);
        } else if (tool === 'STRETCH') {
          const box = tc.crossingBox;
          const boxTok = box ? ` BOX=${Math.round(box.minX)},${Math.round(box.minY)},${Math.round(box.maxX)},${Math.round(box.maxY)}` : '';
          const out = tc._executeStretch?.(ids, dx, dy, dz);
          finishHudTransform(tc, out, `STRETCH ${deltaTok}${boxTok}`, `STRETCH applied to ${ids.length} entity(s)`, 'STRETCH requires non-zero displacement matching crossing box');
        } else {
          const out = tc._executeMove?.(ids, dx, dy, dz);
          finishHudTransform(tc, out, `MOVE ${deltaTok}`, `MOVE applied to ${ids.length} entity(s)`, 'MOVE requires non-zero displacement');
        }
        sync();
        return;
      }
      if (tool === 'ROTATE' && tc) {
        const ids = resolveTransformIds(tc);
        if (!ids.length) throw new Error('ROTATE requires selected entities');
        const pivot = parsePt(inputs.pivot) || tc.basePoint || { x: 0, y: 0, z: 0 };
        const angle = numOr(inputs.angle, 90);
        const out = tc._executeRotate?.(ids, pivot, angle);
        finishHudTransform(tc, out, `ROTATE ${angle} ${fmtPtTok(pivot)}`, `Rotated ${ids.length} entity(s) by ${angle}°`, 'ROTATE requires non-zero angle');
        sync();
        return;
      }
      if (tool === 'SCALE' && tc) {
        const ids = resolveTransformIds(tc);
        if (!ids.length) throw new Error('SCALE requires selected entities');
        const base = parsePt(inputs.basePt) || tc.basePoint || { x: 0, y: 0, z: 0 };
        const factor = inputs.scaleMode === 'XYZ' ? { x: numOr(inputs.sx, 1), y: numOr(inputs.sy, 1), z: numOr(inputs.sz, 1) } : numOr(inputs.factor, 1);
        const fTxt = typeof factor === 'object' ? `${factor.x},${factor.y},${factor.z}` : String(factor);
        const out = tc._executeScale?.(ids, base, factor);
        finishHudTransform(tc, out, `SCALE ${fTxt} ${fmtPtTok(base)}`, `Scaled ${ids.length} entity(s)`, 'SCALE requires positive factor != 1');
        sync();
        return;
      }
      if (tool === 'MIRROR' && tc) {
        const ids = resolveTransformIds(tc);
        if (!ids.length) throw new Error('MIRROR requires selected entities');
        const p1 = parsePt(inputs.p1) || tc.basePoint || { x: 0, y: 0, z: 0 };
        const p2 = parsePt(inputs.p2, p1) || { x: p1.x + 1000, y: p1.y, z: p1.z };
        const out = tc._executeMirror?.(ids, p1, p2);
        finishHudTransform(tc, out, `MIRROR ${fmtPtTok(p1)} ${fmtPtTok(p2)}`, `Mirrored ${ids.length} entity(s)`, 'MIRROR requires two distinct axis points');
        sync();
        return;
      }
      if (tool === 'ARRAY' && uc) {
        const params = inputs.arrayMode === 'POLAR'
          ? { mode: 'POLAR', count: numOr(inputs.count, 6), center: parsePt(inputs.center) || { x: 0, y: 0, z: 0 }, fillAngleDeg: numOr(inputs.fillAngle, 360), rotateItems: inputs.rotateItems !== false }
          : { mode: 'RECT', rows: numOr(inputs.rows, 2), cols: numOr(inputs.cols, 2), rowSpacing: numOr(inputs.rowSpacing, 500), colSpacing: numOr(inputs.colSpacing, 500) };
        const out = uc.executeArray(params);
        if (!out?.ok) throw new Error(out?.error || 'ARRAY failed');
        coordinator._ctx?.syncCadTree?.();
        recordMacro(formatToolMacroPreview(snap), `ARRAY ${params.mode} committed`);
        sync();
        return;
      }
      if (tool === 'EXPLODE' && uc) {
        const ids = coordinator.session.selectionManager?.getIds?.() || [];
        if (!ids.length) throw new Error('Select INSERT or LWPOLYLINE first');
        const out = uc._executeExplode(ids);
        if (!out?.ok) throw new Error(out?.error || 'EXPLODE failed');
        coordinator._ctx?.syncCadTree?.();
        coordinator._ctx?.clearActiveToolUi?.();
        recordMacro('EXPLODE', 'Exploded selection');
        uc.cancelTool?.();
        sync();
        return;
      }
      if (tool === 'DELETE') {
        if (!mod?.deleteSelection?.()) throw new Error('Select entities to delete first');
        coordinator._ctx?.syncCadTree?.();
        recordMacro('DELETE', 'Deleted selection');
        sync();
        return;
      }
      if (tool === 'DIST' && uc) {
        const a = parsePt(inputs.p1) || { x: 0, y: 0, z: 0 };
        const b = parsePt(inputs.p2, a) || { x: a.x + 1000, y: a.y, z: a.z };
        const dist = Math.hypot(b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0));
        const summary = `L=${Math.round(dist * 100) / 100} (ΔX=${(b.x - a.x).toFixed(1)}, ΔY=${(b.y - a.y).toFixed(1)})`;
        setLastMeasurement(summary);
        recordMacro(`DIST ${fmtPtTok(a)} ${fmtPtTok(b)}`, summary);
        sync();
        return;
      }
    }
    if (action === 'cad-mod-add-pt' && tool === 'AREA' && uc) {
      const pt = parsePt(inputs.coordInput, uc.areaPoints?.at(-1) || { x: 0, y: 0, z: 0 });
      if (pt) { uc.processAction(pt, null); clearField?.('coordInput'); }
      sync();
      return;
    }
    if (action === 'cad-mod-confirm') {
      if (tool === 'AREA' && uc) {
        const out = uc.finishAreaContour?.();
        if (!out?.ok) throw new Error('AREA requires at least 3 vertices');
        recordMacro(formatToolMacroPreview(snap), 'Area measured');
      } else if ((tool === 'BREAK' || tool === 'JOIN') && bc) {
        const brkTarget = bc.targetEntity?.id;
        const brkPt = bc.breakPoint1 ? fmtPtTok(bc.breakPoint1) : '';
        const res = bc.confirmAction?.();
        if (!res?.ok) throw new Error(res?.error || (tool === 'BREAK' ? 'Click entity first' : 'Pick at least 2 joinable entities first'));
        coordinator._ctx?.syncCadTree?.();
        recordMacro(tool === 'BREAK' && brkTarget ? `BREAK ${brkTarget} ${brkPt}` : 'JOIN', `${tool} applied`);
      }
      sync();
      return;
    }
    if (action === 'cad-mod-reset') {
      if (tool === 'JOIN' && bc) {
        bc.pickedIds = [];
        coordinator.session?.selectionManager?.clear?.();
        coordinator.gripController?.clearSelection?.();
        coordinator._ctx?.renderer?.highlightEntityIds?.([]);
        bc._updatePrompt?.();
      } else if ((tool === 'DIST' || tool === 'AREA') && uc) {
        uc.firstPoint = null; uc.areaPoints = []; uc.lastMeasurement = null; uc.step = 1;
        setLastMeasurement('');
        uc._updatePrompt?.();
      } else if (bc?.activeTool) bc.activateTool(tool);
      else if (uc?.activeTool) uc.activateTool(tool);
      sync();
      return;
    }
  }

  if (family === 'annotate' && coordinator.annotateController) {
    const ann = coordinator.annotateController;
    if (action === 'cad-ann-commit') {
      if (tool === 'mtext') {
        const pt = parsePt(inputs.coordInput) || { x: 0, y: 0, z: 0 };
        const txt = inputs.mtextText || 'PIPE NOTE';
        const h = numOr(inputs.textHeight, 220);
        const res = ann.processAction(pt, null, { text: txt, height: h });
        if (res?.ok === false) throw new Error(res.error || 'MText failed');
        clearField?.('coordInput');
        recordMacro(`MTEXT ${fmtPtTok(pt)} "${txt}" H=${h}`, 'MText placed');
      } else if (tool === 'leader') {
        const tip = parsePt(inputs.tipPt) || ann.points?.[0] || { x: 0, y: 0, z: 0 };
        const land = parsePt(inputs.landingPt, tip) || { x: tip.x + 500, y: tip.y + 500, z: tip.z };
        const txt = inputs.leaderText || 'NOTE';
        const h = numOr(inputs.textHeight, 220);
        ann.points = [tip];
        const res = ann.processAction(land, null, { text: txt, height: h });
        if (res?.ok === false) throw new Error(res.error || 'Leader failed');
        clearField?.('tipPt'); clearField?.('landingPt');
        recordMacro(`LEADER ${fmtPtTok(tip)} ${fmtPtTok(land)} "${txt}" H=${h}`, 'Leader placed');
      }
      coordinator._ctx?.syncCadTree?.();
      sync();
    }
  }
}
