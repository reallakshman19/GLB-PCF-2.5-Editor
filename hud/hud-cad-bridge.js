import {resolveOcrArchiveName} from '../core/geometry/ocr-reconstruct/archive-layer-resource.js';
/**
 * hud/hud-cad-bridge.js
 *
 * Stateful bridge between active CAD controllers (ViewerCadCoordinator) and
 * the interactive HUD overlay + MacroTerminal. Synchronizes the latest active
 * tool to buildCadToolViewSpec and preserves per-tool field inputs.
 */

import { clonePt, fmtPtTok, parsePt, executeHudCadAction } from './hud-cad-actions.js';

const TOOL_DEFAULTS = Object.freeze({
  idle: { cmdInput: '' },
  line: { axis: 'X', sign: 1, length: 1000, coordInput: '' },
  polyline: { axis: 'X', sign: 1, length: 1000, coordInput: '' },
  rectangle: { width: 1000, height: 500, coordInput: '' },
  polygon: { sides: 6, fit: 'Inscribed', radius: 500, coordInput: '' },
  spline: { closed: 'Open', coordInput: '' },
  circle: { circleMode: 'Radius', radiusVal: 500, coordInput: '' },
  arc: { radius: 500, startAngle: 0, endAngle: 90, coordInput: '' },
  ellipse: { majorRadius: 600, angleDeg: 0, ratio: 0.5, coordInput: '' },
  VALVE: { rotOffset: 0, size: '100', rating: '150', subtype: 'GATE', coordInput: '' },
  FLANGE: { rotOffset: 0, size: '100', rating: '150', subtype: 'WN', coordInput: '' },
  TEE: { rotOffset: 0, size: '100', rating: '150', subtype: 'EQUAL', coordInput: '' },
  SUPPORT: { rotOffset: 0, size: '100', rating: 'STD', subtype: 'REST', coordInput: '' },
  BLOCK: { blockName: 'BLOCK', rotOffset: 0, scale: 1, coordInput: '' },
  MOVE: { dx: 500, dy: 0, dz: 0, coordInput: '' },
  COPY: { dx: 500, dy: 0, dz: 0, coordInput: '' },
  STRETCH: { dx: 250, dy: 0, dz: 0, coordInput: '' },
  ROTATE: { angle: 90, pivot: '' },
  SCALE: { scaleMode: 'Uniform', factor: 2, sx: 1, sy: 1, sz: 1, basePt: '' },
  MIRROR: { p1: '', p2: '' },
  ARRAY: { arrayMode: 'RECT', rows: 2, cols: 3, rowSpacing: 500, colSpacing: 500, count: 6, fillAngle: 360, center: '0,0', rotateItems: true },
  FILLET: { filletRadius: 50 },
  CHAMFER: { chamferDist1: 50, chamferDist2: 50, equalDist: true },
  OFFSET: { offsetDistance: 100 },
  BREAK: { breakMode: 'Gap (2pt)' },
  DIST: { p1: '', p2: '' },
  AREA: { coordInput: '' },
  mtext: { mtextText: 'PIPE NOTE', textHeight: 220, coordInput: '' },
  leader: { leaderText: 'NOTE', textHeight: 220, tipPt: '', landingPt: '' },
  hatch: { hatchPattern: 'ANSI31', angle: 45, scale: 1 },
  dim_linear: { textHeight: 220, unitSuffix: 'doc' },
  dim_aligned: { textHeight: 220, unitSuffix: 'doc' },
  dim_radius: { textHeight: 220, unitSuffix: 'doc' },
  AUTO_BEND: { bendRadius: 150 },
  AUTO_TEE: { splitHeaderOnTee: true, insertTeeSymbol: true },
  OCR_CONVERT: { endpointGapTol: 0.05, collinearAngleTolDeg: 1.5, circleFitTol: 0.08, textMode: 'review', textConfidenceMin: 0.62, textMarginMin:0.05, replaceMode: 'Replace', scope: 'All', shapeFilter: 'ALL' },
});

export function createHudCadBridge({
  coordinator,
  hudApi,
  getMacroTerminal = null,
  setViewerStatus = null,
} = {}) {
  const toolInputs = new Map();
  let lastToolKey = 'idle:idle';
  let dismissedToolKey = null;
  let pinnedIdleOpen = false;
  let unsubSession = null;
  let lastError = null;
  let lastMeasurement = '';

  const getInputs = (tool) => {
    const key = String(tool || 'idle');
    if (!toolInputs.has(key)) toolInputs.set(key, { ...(TOOL_DEFAULTS[key] || {}) });
    return toolInputs.get(key);
  };

  function resolveActiveTool() {
    if (!coordinator?.hasDocument?.()) return { family: 'idle', tool: 'idle' };
    const draft = coordinator.draftController;
    if (draft?.activeTool) return { family: 'draft', tool: draft.activeTool, controller: draft };
    const insert = coordinator.insertController;
    if (insert?.activeComponent) return { family: 'insert', tool: insert.activeComponent, controller: insert };
    if (insert?.activeBlockName) return { family: 'insert', tool: 'BLOCK', controller: insert };
    const mod = coordinator.modifyController;
    if (mod?.transformController?.activeTool) return { family: 'modify', tool: mod.transformController.activeTool, controller: mod.transformController };
    if (mod?.breakJoinController?.activeTool) return { family: 'modify', tool: mod.breakJoinController.activeTool, controller: mod.breakJoinController };
    if (mod?.routingModifyController?.activeTool) return { family: 'convert', tool: mod.routingModifyController.activeTool, controller: mod.routingModifyController };
    if (mod?.utilityController?.activeTool) return { family: 'modify', tool: mod.utilityController.activeTool, controller: mod.utilityController };
    if (mod?.activeTool) return { family: 'modify', tool: mod.activeTool, controller: mod };
    if (coordinator.ocrConvertController?.isToolActive?.()) return { family: 'convert', tool: 'OCR_CONVERT', controller: coordinator.ocrConvertController };
    const ann = coordinator.annotateController;
    if (ann?.activeTool) return { family: 'annotate', tool: String(ann.activeTool).toLowerCase(), controller: ann };
    return { family: 'idle', tool: 'idle', controller: null };
  }

  function getSnapshot() {
    const { family, tool, controller } = resolveActiveTool();
    const inputs = { ...getInputs(tool) };
    const session = coordinator?.session;
    const doc = session?.document;
    const selCount = session?.selectionManager?.count || session?.selectionManager?.getIds?.()?.length || 0;
    const prompt = hudApi?.getState?.()?.cadPrompt || '';
    const activeLayer = session?.activeLayer || '0';

    if (family === 'draft' && controller) {
      if (tool === 'polygon') {
        inputs.sides = controller.polygonSides ?? inputs.sides ?? 6;
        inputs.fit = controller.polygonInscribed === false ? 'Circumscribed' : 'Inscribed';
      }
      return {
        family, tool, inputs, activeLayer, selectionCount: selCount, prompt,
        anchorPoint: clonePt(controller.anchorPoint),
        previewPoint: clonePt(controller.currentPreviewPoint),
        chainPoints: (controller.chainPoints || []).map(clonePt),
        stepLabel: controller.anchorPoint ? `${Math.max(1, controller.chainPoints?.length || 1)} pt` : 'Pick 1st',
      };
    }

    if (family === 'insert' && controller) {
      const blockNames = doc?.blocks ? Object.keys(doc.blocks).filter((n) => !String(n).startsWith('*')) : [];
      if (tool === 'BLOCK') {
        inputs.blockName = controller.activeBlockName || (blockNames.includes(inputs.blockName) ? inputs.blockName : (blockNames[0] || inputs.blockName));
      }
      inputs.rotOffset = Number(controller.manualAngleOffset ?? inputs.rotOffset ?? 0);
      inputs.scale = Number(controller.activeScale ?? inputs.scale ?? 1);
      return {
        family, tool, inputs, blockNames, activeLayer, selectionCount: selCount, prompt,
        previewPoint: clonePt(controller.currentPreviewPoint),
        rotation: Number(controller.currentRotation || inputs.rotOffset || 0),
        matchKey: controller._lastResolveResult?.matchKey || inputs.subtype || '',
        stepLabel: controller.currentPreviewPoint ? 'Preview' : 'Place',
      };
    }

    if (family === 'convert' && tool === 'OCR_CONVERT' && controller) {
      const o = controller.options || {};
      inputs.endpointGapTol = o.endpointGapTol ?? 0.05;
      inputs.toleranceMode=o.toleranceMode;
      inputs.localScaleFraction=o.localScaleFraction;
      inputs.curveChordAngleTolDeg=o.curveChordAngleTolDeg;
      inputs.collinearAngleTolDeg = o.collinearAngleTolDeg ?? 1.5;
      inputs.circleFitTol = o.circleFitTol ?? 0.08;
      for(const key of ['overlapDedupTol','collinearOffsetTol','ellipseFitTol','arcFitTol','polygonFitTol'])inputs[key]=o[key];
      inputs.shapeFilter=o.enableCircles&&o.enableEllipses&&o.enableArcs?(o.enableLines?'ALL':'CURVES'):(o.enableHexagons?'HEX_LINES':'LINES');
      inputs.textMode = o.textMode || 'review';
      inputs.textTranscription=o.textTranscription||'';
      inputs.textRotationDeg=o.textRotationDeg??0;
      inputs.textConfidenceMin = o.textConfidenceMin ?? 0.62;
      inputs.textMarginMin=o.textMarginMin;
      inputs.replaceMode = o.replaceMode === 'archive-layer' ? 'Archive' : 'Replace';
      inputs.archiveLayerName=o.archiveLayerName;
      inputs.scope = controller.scope === 'selection' ? 'Sel' : 'All';
      return {
        family, tool, inputs, activeLayer, selectionCount: selCount, prompt,
        ocrStats: controller.plan?.stats || null,
        ocrArchiveDestination:controller.cadSession?.document&&o.replaceMode==='archive-layer'?resolveOcrArchiveName(controller.cadSession.document,o.archiveLayerName):null,
        ocrSuggestion:controller.scope==='selection'?(controller.plan?.textCandidates||[]).map(w=>w.text).filter(Boolean).join(' / '):'',
        ocrExecutionMode: controller.executionMode,ocrBusy: controller.busy,
        stepLabel: controller.busy?'Analyzing':controller.plan?'Preview':'Ready',
      };
    }

    if (family === 'modify' || family === 'convert') {
      const mod = coordinator?.modifyController;
      if (tool === 'FILLET') inputs.filletRadius = mod?.params?.filletRadius ?? inputs.filletRadius ?? 50;
      if (tool === 'CHAMFER') {
        inputs.chamferDist1 = mod?.params?.chamferDist1 ?? inputs.chamferDist1 ?? 50;
        inputs.chamferDist2 = mod?.params?.chamferDist2 ?? inputs.chamferDist2 ?? 50;
      }
      if (tool === 'OFFSET') inputs.offsetDistance = mod?.params?.offsetDistance ?? inputs.offsetDistance ?? 100;
      if (tool === 'AUTO_BEND') inputs.bendRadius = mod?.routingModifyController?.bendRadius ?? inputs.bendRadius ?? 150;
      if (tool === 'AUTO_TEE') {
        inputs.splitHeaderOnTee = mod?.routingModifyController?.splitHeaderOnTee !== false;
        inputs.insertTeeSymbol = mod?.routingModifyController?.insertTeeSymbol !== false;
      }
      const stretchBox = tool === 'STRETCH' ? (controller?.crossingBox || null) : null;
      if (stretchBox && !inputs.stretchBox) {
        inputs.stretchBox = `${Math.round(stretchBox.minX)},${Math.round(stretchBox.minY)},${Math.round(stretchBox.maxX)},${Math.round(stretchBox.maxY)}`;
      }
      const picked = controller?.pickedEntity1 || controller?.targetEntity || controller?.sourceEntity || mod?.pickedEntity1 || null;
      const pickedCount = controller?.pickedIds?.length || controller?.targetEntityIds?.length || controller?.arraySourceIds?.length || selCount;
      const step = controller?.step ?? 0;
      if (controller?.lastMeasurement?.summary) lastMeasurement = controller.lastMeasurement.summary;
      return {
        family, tool, inputs, step, pickedCount, targetCount: pickedCount, activeLayer, selectionCount: selCount, prompt,
        stepLabel: step > 0 ? `Step ${step}` : '',
        basePoint: clonePt(controller?.basePoint || controller?.firstPoint || controller?.breakPoint1),
        chainPoints: (controller?.areaPoints || []).map(clonePt),
        pickedLabel: picked ? (picked.handle || picked.id || picked.type) : '',
        pickedId: picked?.id || '',
        stretchBox,
        measurementSummary: controller?.lastMeasurement?.summary || lastMeasurement || '',
      };
    }

    if (family === 'annotate' && controller) {
      inputs.textHeight = controller.textHeight ?? inputs.textHeight ?? 220;
      inputs.mtextText = controller.mtextText ?? inputs.mtextText ?? 'PIPE NOTE';
      inputs.leaderText = controller.leaderText ?? inputs.leaderText ?? 'NOTE';
      inputs.hatchPattern = controller.hatchSolid ? 'SOLID' : (controller.hatchPattern || inputs.hatchPattern || 'ANSI31');
      inputs.angle = controller.hatchAngle ?? inputs.angle ?? 45;
      inputs.scale = controller.hatchScale ?? inputs.scale ?? 1;
      inputs.unitSuffix = controller.unitExplicit ? (controller.unitSuffix || 'none') : 'doc';
      const stepNum = (controller.points?.length || 0) + 1;
      return {
        family, tool, inputs, activeLayer, selectionCount: selCount, prompt,
        chainPoints: (controller.points || []).map(clonePt),
        selectedId: session?.selectionManager?.getIds?.()?.[0] || '',
        step: stepNum, stepLabel: `${stepNum}`,
      };
    }

    return { family: 'idle', tool: 'idle', inputs, activeLayer, selectionCount: selCount, lastMeasurement, prompt: prompt || 'Ready' };
  }

  function sync(options = {}) {
    if (!coordinator?.hasDocument?.()) return;
    const snap = getSnapshot();
    const toolKey = `${snap.family}:${snap.tool}`;
    const isTool = snap.tool !== 'idle';

    if (toolKey !== lastToolKey) {
      lastError = null;
      if (isTool) dismissedToolKey = null;
      lastToolKey = toolKey;
    } else if (options.reopen === true && isTool) {
      dismissedToolKey = null;
    }

    let nextVisible;
    if (options.forceOpen === true) {
      nextVisible = true;
      if (!isTool) pinnedIdleOpen = true;
      else dismissedToolKey = null;
    } else if (options.forceHide === true || options.collapse === true) {
      nextVisible = false;
      if (isTool && options.forceHide === true) dismissedToolKey = toolKey;
      if (!isTool) pinnedIdleOpen = false;
    } else if (isTool) {
      nextVisible = dismissedToolKey !== toolKey;
    } else {
      nextVisible = pinnedIdleOpen;
    }

    hudApi?.setCadToolState?.(snap, snap.prompt, {
      visible: nextVisible,
      errors: lastError ? [lastError] : [],
    });
  }

  function updateField(field, value) {
    const { family, tool, controller } = resolveActiveTool();
    const inputs = getInputs(tool);
    lastError = null;

    if (field === 'sign') inputs.sign = (value === '−' || Number(value) < 0) ? -1 : 1;
    else if (field === 'rotateItems') inputs.rotateItems = value === true || value === 'Yes' || value === 'true';
    else if (field === 'equalDist') {
      inputs.equalDist = value === true || value === 'Sync' || value === 'true';
      if (inputs.equalDist) inputs.chamferDist2 = inputs.chamferDist1;
    } else if (field === 'splitHeaderOnTee') {
      const b = value === true || value === 'Yes' || value === 'true';
      inputs.splitHeaderOnTee = b;
      if (coordinator.modifyController?.routingModifyController) coordinator.modifyController.routingModifyController.splitHeaderOnTee = b;
    } else if (field === 'insertTeeSymbol') {
      const b = value === true || value === 'Yes' || value === 'true';
      inputs.insertTeeSymbol = b;
      if (coordinator.modifyController?.routingModifyController) coordinator.modifyController.routingModifyController.insertTeeSymbol = b;
    } else if (field === 'filletPreset') {
      const r = Math.max(0, Number(value) || 0);
      inputs.filletRadius = r;
      coordinator.modifyController?.setParam?.('filletRadius', r);
    } else if (field === 'offsetPreset') {
      const d = Math.max(0.1, Number(value) || 100);
      inputs.offsetDistance = d;
      coordinator.modifyController?.setParam?.('offsetDistance', d);
    } else if (field === 'bendPreset') {
      const r = Math.max(1, Number(value) || 150);
      inputs.bendRadius = r;
      coordinator.modifyController?.routingModifyController?.setBendRadius?.(r);
    } else if (field === 'anglePreset') {
      inputs.angle = Number(value) || 90;
    } else if (field === 'mirrorAxis') {
      const p1 = parsePt(inputs.p1) || { x: 0, y: 0, z: 0 };
      inputs.p1 = fmtPtTok(p1);
      inputs.p2 = value === 'Vert' ? fmtPtTok({ x: p1.x, y: p1.y + 1000, z: p1.z }) : fmtPtTok({ x: p1.x + 1000, y: p1.y, z: p1.z });
    } else {
      inputs[field] = value;
    }

    if (family === 'draft' && controller && tool === 'polygon') {
      if (field === 'sides') controller.setPolygonSides?.(value);
      if (field === 'fit') controller.polygonInscribed = value !== 'Circumscribed';
    }
    if (family === 'insert' && controller) {
      if (field === 'component' && ['VALVE', 'FLANGE', 'TEE', 'SUPPORT'].includes(String(value))) {
        coordinator.activateInsertTool?.(value);
        return;
      }
      if (field === 'blockName' && value) { coordinator.activateBlockInsertTool?.(value); return; }
      if (field === 'rotOffset') {
        controller.manualAngleOffset = Number(value) || 0;
        if (controller.currentPreviewPoint) {
          const align = controller.activeComponent
            ? controller.computeAlignment?.(controller.currentPreviewPoint)
            : { point: controller.currentPreviewPoint, angleDeg: (controller.manualAngleOffset + 360) % 360 };
          controller.currentRotation = align?.angleDeg ?? ((controller.manualAngleOffset + 360) % 360);
          controller._renderPreview?.(align?.point || controller.currentPreviewPoint, controller.currentRotation || 0);
        }
      }
      if (field === 'scale' && Number(value) > 0) controller.activeScale = Number(value);
    }
    if (family === 'modify') {
      const mod = coordinator.modifyController;
      if (field === 'filletRadius') mod?.setParam?.('filletRadius', Number(value));
      if (field === 'chamferDist1') {
        mod?.setParam?.('chamferDist1', Number(value));
        if (inputs.equalDist !== false) { inputs.chamferDist2 = Number(value); mod?.setParam?.('chamferDist2', Number(value)); }
      }
      if (field === 'chamferDist2') mod?.setParam?.('chamferDist2', Number(value));
      if (field === 'offsetDistance') mod?.setParam?.('offsetDistance', Number(value));
      if (field === 'stretchBox' && mod?.transformController) {
        const nums = String(value || '').split(',').map((n) => Number(n.trim()));
        mod.transformController.crossingBox = (nums.length >= 4 && nums.every(Number.isFinite))
          ? { minX: Math.min(nums[0], nums[2]), maxX: Math.max(nums[0], nums[2]), minY: Math.min(nums[1], nums[3]), maxY: Math.max(nums[1], nums[3]) }
          : null;
      }
      if (field === 'breakMode' && mod?.breakJoinController) mod.breakJoinController.splitOnly = String(value).startsWith('Split');
    }
    if (family === 'convert' && tool === 'OCR_CONVERT' && controller) {
      inputs[field] = value;
      if (field === 'scope') { controller.setScope?.(value === 'Sel' ? 'selection' : 'all');sync({fromInput:true});return; }
      else if (field === 'replaceMode') controller.setOption?.('replaceMode', value === 'Archive' ? 'archive-layer' : 'replace');
      else if(field==='archiveLayerName')controller.setOption?.(field,String(value));
      else if (field === 'textMode') controller.setOption?.('textMode', String(value || 'review'));
      else if(field==='textTranscription')controller.setOption?.(field,String(value));
      else if(field==='textRotationDeg'&&String(value).trim()!==''&&Number.isFinite(Number(value)))controller.setOption?.(field,Number(value));
      else if(field==='toleranceMode'&&['fixed','partition','local'].includes(value))controller.setOption?.(field,value);
      else if(field==='curveChordAngleTolDeg'&&Number(value)>=0&&Number(value)<=180)controller.setOption?.(field,Number(value));
      else if(field==='localScaleFraction'&&Number(value)>0&&Number(value)<=1)controller.setOption?.(field,Number(value));
      else if (field === 'shapeFilter') {
        const v = String(value || 'ALL');
        controller.setOption?.('enableCircles', v === 'ALL' || v === 'CURVES');
        controller.setOption?.('enableEllipses', v === 'ALL' || v === 'CURVES');
        controller.setOption?.('enableArcs', v === 'ALL' || v === 'CURVES');
        controller.setOption?.('enableHexagons', v === 'ALL' || v === 'HEX_LINES');
        controller.setOption?.('enableLines', v === 'ALL' || v === 'HEX_LINES' || v === 'LINES');
      } else if (['endpointGapTol', 'collinearAngleTolDeg', 'circleFitTol', 'textConfidenceMin', 'textMarginMin'].includes(field) && Number.isFinite(Number(value))) {
        controller.setOption?.(field, Number(value));
      }
      controller.analyzePreview?.();
    } else if (family === 'convert' && field === 'bendRadius') {
      coordinator.modifyController?.routingModifyController?.setBendRadius?.(Number(value));
    }
    if (family === 'annotate' && controller) {
      if (field === 'mtextText') controller.setPendingText?.('MTEXT', value);
      if (field === 'leaderText') controller.setPendingText?.('LEADER', value);
      if (field === 'textHeight') {
        const h = Number(value);
        if (Number.isFinite(h) && h > 0) controller.textHeight = h;
      }
      if (field === 'hatchPattern') {
        controller.hatchSolid = String(value).toUpperCase() === 'SOLID';
        controller.hatchPattern = String(value).toUpperCase();
      }
      if (field === 'angle' && Number.isFinite(Number(value))) controller.hatchAngle = Number(value);
      if (field === 'scale' && Number(value) > 0) controller.hatchScale = Number(value);
      if (field === 'unitSuffix') {
        if (value === 'doc') controller.unitExplicit = false;
        else if (value === 'none') { controller.unitExplicit = true; controller.unitSuffix = ''; }
        else { controller.unitExplicit = true; controller.unitSuffix = String(value); }
      }
    }
    sync({ fromInput: true });
  }

  function clearField(field) {
    const { tool } = resolveActiveTool();
    const persisted = getInputs(tool);
    if (field && persisted) persisted[field] = '';
  }

  function handleAction(action) {
    lastError = null;
    try {
      const result=executeHudCadAction(action, {
        coordinator,
        snap: getSnapshot(),
        getMacroTerminal,
        setViewerStatus,
        setLastMeasurement: (m) => { lastMeasurement = m; },
        updateField,
        clearField,
        sync,
      });
      if(result&&typeof result.then==='function')result.catch(err=>{lastError=String(err?.message||err);sync();});
    } catch (err) {
      lastError = String(err?.message || err);
      sync();
    }
  }

  function handleCancel() {
    if (coordinator?.isAnyToolActive?.()) coordinator._deactivateAllTools?.();
    else coordinator?.clearSelection?.();
    sync();
  }

  function init() {
    unsubSession = coordinator?.session?.subscribe?.(() => sync());
    sync();
  }

  function destroy() {
    unsubSession?.();
    unsubSession = null;
  }

  return { init, sync, getSnapshot, updateField, handleAction, handleCancel, destroy };
}
