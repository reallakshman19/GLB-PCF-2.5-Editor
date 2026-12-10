import {candidateOptions} from './engineering-elevation-selection.js';
import { formatMm, formatPt, formatProvenanceLabel } from './hud-format.js';
import { polylineSegmentTableRows } from './hud-polyline-professional.js';
import { splinePointTableRows } from './hud-spline-professional.js';
import { buildCadToolViewSpec } from './hud-cad-schema.js';
import {
  escHtml as esc,
  fieldRowHtml as fieldRow,
  infoStripHtml as infoStrip,
  segmentTableHtml as segmentTable,
  pointTableHtml as pointTable,
  actionsBarHtml as actionsBar,
  headerBarHtml,
  renderCadSpecHtml,
  patchHudRoot,
} from './hud-dom-patch.js';

const TOOL_COLOR = {
  'line-draw':        '#3b82f6',
  'polyline-draw':    '#3b82f6',
  'spline-draw':      '#3b82f6',
  'circle-draw':      '#10b981',
  'arc-draw':         '#f97316',
  'insert-component': '#a78bfa',
  'modify-tool':      '#f59e0b',
  'idle':             '#64748b',
};

const TOOL_TITLE = {
  'line-draw':        'LINE DRAW',
  'polyline-draw':    'POLYLINE',
  'spline-draw':      'SPLINE GUIDE',
  'circle-draw':      'CIRCLE',
  'arc-draw':         'ARC DRAW',
  'insert-component': 'INSERT',
  'modify-tool':      'MODIFY',
  'idle':             'HUD',
};
const INSERT_TITLE  = { VALVE:'VALVE', FLANGE:'FLANGE', ELBOW:'ELBOW', TEE:'TEE', REDUCER:'REDUCER', SUPPORT:'SUPPORT' };
const MODIFY_TITLE  = { MOVE:'MOVE', STRETCH:'STRETCH', ROTATE:'ROTATE', BREAK:'BREAK', DELETE:'DELETE' };
const TOOL_ICON = {
  'line-draw':        '╱',
  'polyline-draw':    '⌇',
  'spline-draw':      '∿',
  'circle-draw':      '○',
  'arc-draw':         '⌒',
  'insert-component': '⊕',
  'modify-tool':      '⟐',
  'idle':             '◈',
};
const INSERT_ICON  = { VALVE:'⊗', FLANGE:'⊞', ELBOW:'⌐', TEE:'⊤', REDUCER:'⊳', SUPPORT:'⊥' };
const MODIFY_ICON  = { MOVE:'✛', STRETCH:'↔', ROTATE:'↻', BREAK:'✂', DELETE:'✕' };

function legacyHeaderHtml(state) {
  const mode = state.mode || 'idle';
  const ac   = TOOL_COLOR[mode] || '#64748b';
  const ins  = state.insertContext?.component;
  const tool = state.activeTool;

  let title = TOOL_TITLE[mode] || 'HUD';
  let icon  = TOOL_ICON[mode]  || '◈';
  if (mode === 'insert-component' && ins) { title = INSERT_TITLE[ins] || ins; icon = INSERT_ICON[ins] || icon; }
  if (mode === 'modify-tool'      && tool){ title = MODIFY_TITLE[tool] || tool; icon = MODIFY_ICON[tool] || icon; }
  return headerBarHtml(icon, title, ac, '');
}

function lineDraftHtml(state) {
  const draft   = state.draft || {};
  const ac      = TOOL_COLOR['line-draw'];
  const waiting = state.awaitingAnchorClick || !draft.anchorPoint;
  if (waiting) {
    return fieldRow([{id:'startElevationMm',label:'Start elevation mm',type:'number',val:String(draft.startElevationMm??0),flex:2}])+infoStrip(['Start', 'Click canvas to set start point']) + actionsBar([{ label:'Esc', action:'cancel', danger:true }], ac);
  }
  return [
    '<div class="hud-fields-section">',
    fieldRow([{ id:'axis', label:'Axis', type:'seg', opts:['X','Y','Z'], val: draft.axis || 'X', flex:1 }, { id:'sign', label:'Dir', type:'seg', opts:['+','−'], val: (draft.sign >= 0 ? '+' : '−'), flex:1 }]),
    fieldRow([{ id:'lengthMm', label:'Length mm', type:'number', val: String(draft.lengthMm || ''), flex:2 }, { id:'routeId', label:'Pipeline', type:'text', val: draft.routeId || 'new', flex:3 }]),
    fieldRow([{ id:'commandText', label:'Input', type:'text', val: draft.commandText || '', flex:1 }]),
    fieldRow([{id:'cornerMode',label:'Corner',type:'select',opts:[{value:'manual',label:'Manual / sharp'},{value:'catalogue',label:'Catalogue elbow'}],val:draft.cornerMode||'manual',flex:2},{id:'elbowSubtype',label:'Elbow subtype',type:'text',val:draft.elbowSubtype||'',flex:1},{id:'elbowEndType',label:'End type',type:'text',val:draft.elbowEndType||'',flex:1}]),
    fieldRow([{id:'elbowRecordId',label:'Explicit catalogue ID (optional)',type:'text',val:draft.elbowRecordId||'',flex:1}]),
    fieldRow([{id:'riseMm',label:'Signed rise mm',type:'number',val:draft.riseMm??'',flex:1},{id:'lateralMm',label:'Lateral left + mm',type:'number',val:draft.lateralMm??'',flex:1},{id:'runMm',label:'Parallel run mm',type:'number',val:draft.runMm??'',flex:1}]),
    fieldRow([{id:'offsetAngle',label:'Offset angle',type:'select',opts:[{value:'90',label:'90°'},{value:'45',label:'45°'}],val:String(draft.offsetAngle??90),flex:1},{id:'offsetMode',label:'Offset input',type:'select',opts:[{value:'relative',label:'Relative rise / lateral / run'},{value:'target',label:'Absolute destination XYZ'}],val:draft.offsetMode||'relative',flex:2}]),
    fieldRow([{id:'targetX',label:'Target X mm',type:'number',val:draft.targetX??'',flex:1},{id:'targetY',label:'Target Y mm',type:'number',val:draft.targetY??'',flex:1},{id:'targetZ',label:'Target Z mm',type:'number',val:draft.targetZ??'',flex:1}]),
    '</div>',
    infoStrip(['Mode', draft.inputMode || draft.lastParsed?.mode || 'Length', 'Anchor', formatPt(draft.anchorPoint), 'Preview', formatPt(draft.previewPoint), 'Last', formatMm(state.lastLengthMm), 'Offset', draft.offsetSummary||'Enter offset values; target XYZ is a destination, not an inferred connection']),
    actionsBar([{ label:'↵ Commit', action:'commit-line', primary:true }, { label:'Repeat', action:'repeat-line' }, { label:'↑ Rise', action:'rise' }, { label:'↓ Drop', action:'drop' }, { label:'Offset + run', action:'riser-run' }, { label:'Esc', action:'cancel', danger:true }], ac),
  ].join('');
}

function insertDraftHtml(state) {
  const ctx  = state.insertContext || {};
  const ac   = TOOL_COLOR['insert-component'];
  const comp = ctx.component || 'VALVE';
  if (!ctx.point) {
    return infoStrip(['At', 'Click canvas to place ' + comp]) + actionsBar([{ label:'Esc', action:'cancel', danger:true }], ac);
  }

  let rows = '';
  if (comp === 'VALVE') {
    rows = fieldRow([{ id:'subtype', label:'Type', type:'select', opts:[{value:'',label:'Not specified'},{ value:'GATE', label:'Gate' }, { value:'BALL', label:'Ball' }, { value:'CHECK', label:'Check' }, { value:'BUTTERFLY', label:'Butterfly' }, { value:'GLOBE', label:'Globe' }], val: ctx.subtype || '', flex:2 }, { id:'rating', label:'Rating', type:'text', val: ctx.rating || '', flex:1 }])
      + fieldRow([{ id:'size', label:'Nominal DN / NPS', type:'text', val: ctx.size || '', flex:1 }, { id:'facing', label:'Facing', type:'select', opts:[{value:'',label:'Not specified'},'FW','RTJ','RF'], val: ctx.facing || '', flex:1 }]);
  } else if (comp === 'FLANGE') {
    rows = fieldRow([{ id:'subtype', label:'Type', type:'select', opts:[{value:'',label:'Not specified'},{ value:'WN', label:'Weld Neck' }, { value:'SO', label:'Slip-on' }, { value:'BLIND', label:'Blind' }, { value:'SW', label:'SW' }], val: ctx.subtype || '', flex:2 }, { id:'rating', label:'Rating', type:'text', val: ctx.rating || '', flex:1 }])
      + fieldRow([{ id:'size', label:'Nominal DN / NPS', type:'text', val: ctx.size || '', flex:1 }, { id:'endType', label:'End type', type:'text', val: ctx.endType || '', flex:1 }]);
  } else if (comp === 'TEE') {
    rows = fieldRow([{ id:'size', label:'Run DN / NPS', type:'text', val: ctx.size || '', flex:1 }, { id:'branchSize', label:'Branch DN / NPS', type:'text', val: ctx.branchSize || ctx.size || '', flex:1 }])
      + fieldRow([{ id:'rating', label:'Rating', type:'text', val: ctx.rating || '', flex:1 }, { id:'facing', label:'Branch', type:'select', opts:[{value:'',label:'Not specified'},'AUTO','X+','X-','Y+','Y-','Z+','Z-'], val: ctx.facing || '', flex:2 }]);
  } else if (comp === 'ELBOW') {
    rows = fieldRow([{ id:'angle', label:'Angle', type:'select', opts:[{value:'',label:'Not specified'},{ value:'90', label:'90°' }, { value:'45', label:'45°' }, { value:'22.5', label:'22.5°' }], val: String(ctx.angle || ''), flex:1 }, { id:'subtype', label:'Radius', type:'select', opts:[{value:'',label:'Not specified'},'LR','SR'], val: ctx.subtype || '', flex:1 }])
      + fieldRow([{ id:'size', label:'Nominal DN / NPS', type:'text', val: ctx.size || '', flex:1 }]);
  } else if (comp === 'SUPPORT') {
    rows = fieldRow([{ id:'subtype', label:'Type', type:'select', opts:[{value:'',label:'Not specified'},{ value:'REST', label:'Rest' }, { value:'REST+GUIDE', label:'Rest + guide' }, { value:'REST+GUIDE+LINESTOP', label:'Rest + guide + line stop' }, { value:'REST+LIMITSTOP', label:'Rest + limit stop' }, { value:'GUIDE', label:'Guide' }, { value:'ANCHOR', label:'Anchor' }, { value:'SPRING', label:'Spring' }, { value:'HANGER', label:'Hanger' }], val: ctx.subtype || '', flex:2 }, { id:'size', label:'Nominal DN / NPS', type:'text', val: ctx.size || '', flex:1 }]);
  } else if (comp === 'REDUCER') {
    rows = fieldRow([{ id:'size', label:'Large DN / NPS', type:'text', val: ctx.size || '', flex:1 }, { id:'branchSize', label:'Small DN / NPS', type:'text', val: ctx.branchSize || '', flex:1 }])
      + fieldRow([{ id:'subtype', label:'Type', type:'select', opts:[{value:'',label:'Not specified'},{ value:'CONCENTRIC', label:'Concentric' }, { value:'ECCENTRIC', label:'Eccentric' }], val: ctx.subtype || '', flex:1 }]);
  } else {
    rows = fieldRow([{ id:'size', label:'Nominal DN / NPS', type:'text', val: ctx.size || '', flex:1 }, { id:'rating', label:'Rating', type:'text', val: ctx.rating || '', flex:1 }]);
  }

  if(ctx.candidates?.length>1)rows+=fieldRow([{id:'selectedCandidate',label:'Elevation stack',type:'select',opts:candidateOptions(ctx.candidates),val:ctx.selectedCandidate,flex:2}]);
  if(ctx.segmentId)rows+=fieldRow([{id:'stationMm',label:'Station mm',type:'number',val:String(ctx.stationMm??''),flex:2},{id:'elevationMm',label:'Elevation mm',type:'number',val:String(ctx.elevationMm??ctx.point?.z??''),flex:2}])+infoStrip(['Pipe length',formatMm(ctx.pipeLength),'Target',ctx.segmentId]);
  else rows+=infoStrip(['Target','Select a pipe for connected insertion; otherwise free placement']);
  if(['VALVE','FLANGE','TEE','REDUCER'].includes(comp))rows+=fieldRow([{id:'length',label:'Face-to-face mm',type:'number',val:String(ctx.length||''),flex:2}]);
  if(comp==='TEE')rows+=fieldRow([{id:'branchLength',label:'Branch length mm',type:'number',val:String(ctx.branchLength||''),flex:2},{id:'branchDirection',label:'Radial XYZ or AXIS:x,y,z',type:'text',val:ctx.branchDirection||'',flex:2}]);
  if(comp==='ELBOW')rows+=infoStrip(['Connection','Use Auto Bend on a pipe corner for connected elbows']);
  if(comp==='SUPPORT')rows+=fieldRow([{id:'supportName',label:'Support tag',type:'text',val:ctx.supportName||'',flex:2}]);
  rows+=fieldRow([{id:'schedule',label:'Schedule',type:'text',val:ctx.schedule||'',flex:1},{id:'pipingClass',label:'Piping class',type:'text',val:ctx.pipingClass||'',flex:1}])
    +fieldRow([{id:'insulation',label:'Insulation',type:'text',val:ctx.insulation||'',flex:1},{id:'isonote',label:'ISONOTE',type:'text',val:ctx.isonote||'',flex:2}]);
  const numericFields={odMm:'Outside diameter mm',wallThicknessMm:'Wall mm',branchOdMm:'Branch OD mm',branchWallThicknessMm:'Branch wall mm',reducerSmallOdMm:'Small OD mm',reducerSmallWallThicknessMm:'Small wall mm',flangeOdMm:'Flange OD mm',flangeBoreMm:'Flange bore mm',flangeThicknessMm:'Plate thickness mm',flangeHubBaseOdMm:'Hub base OD mm',flangeHubEndOdMm:'Hub end OD mm',flangeHubLengthMm:'Hub length mm',flangeBoltCircleMm:'Bolt circle mm',flangeBoltHoleMm:'Bolt hole mm',flangeBoltCount:'Bolt count',flangeBoltClockDeg:'Bolt clock deg',faceToFaceMm:'Face length mm',valveBodyOdMm:'Body OD mm',valveEndOdMm:'End OD mm',valveBoreMm:'Valve bore mm',valveBodyLengthMm:'Body length mm',valveEndLengthMm:'End length mm'};
  const ids=comp==='FLANGE'?['flangeOdMm','flangeBoreMm','flangeThicknessMm','flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm','flangeBoltCircleMm','flangeBoltHoleMm','flangeBoltCount','flangeBoltClockDeg']:comp==='VALVE'?['faceToFaceMm','valveBodyOdMm','valveEndOdMm','valveBoreMm','valveBodyLengthMm','valveEndLengthMm']:comp==='TEE'?['odMm','wallThicknessMm','branchOdMm','branchWallThicknessMm']:comp==='REDUCER'?['odMm','wallThicknessMm','reducerSmallOdMm','reducerSmallWallThicknessMm']:comp==='ELBOW'?['odMm','wallThicknessMm']:[];
  if(comp==='VALVE')rows+=fieldRow([{id:'valveProfile',label:'Physical profile',type:'select',opts:[{value:'',label:'Unspecified / schematic'},{value:'AXISYMMETRIC',label:'Axisymmetric body'}],val:ctx.valveProfile||'',flex:2}]);
  if(comp==='REDUCER'&&ctx.subtype==='ECCENTRIC')rows+=fieldRow([{id:'eccentricFacing',label:'Flat side (shift downstream)',type:'select',opts:[{value:'',label:'Not specified'},'X+','X-','Y+','Y-','Z+','Z-'],val:ctx.eccentricFacing||'',flex:2},{id:'eccentricDirection',label:'Custom radial XYZ (optional)',type:'text',val:ctx.eccentricDirection||'',flex:2}]);
  for(let i=0;i<ids.length;i+=2)rows+=fieldRow(ids.slice(i,i+2).map(id=>({id,label:numericFields[id],type:'number',val:String(ctx[id]??''),step:'any',flex:1})));
  const warnHtml = (ctx.warnings || []).length ? `<div class="hud-warn-row">${esc((ctx.warnings || []).join(', '))}</div>` : '';
  return `<div class="hud-fields-section">${rows}</div>`
    + infoStrip(['At', formatPt(ctx.point), 'Match', ctx.resolvedMatchKey || '—', 'Prov.', formatProvenanceLabel(ctx.provenance)])
    + warnHtml
    + (state.placementPreview?infoStrip(['Placement preview',state.placementPreview.portCount?`${state.placementPreview.portCount} physical ports`:'No pipe cut / no resolved run ports'])+((state.placementPreview.warnings||[]).length?`<div class="hud-warn-row">${esc(state.placementPreview.warnings.join('; '))}</div>`:''):'')
    + actionsBar([{ label:'↵ Insert', action:'commit-insert', primary:true }, { label:'Esc', action:'cancel', danger:true }], ac);
}

function polylineDraftHtml(state) {
  const draft = state.draft || {};
  const pts = draft.points || state.draftPoints || [];
  const rows = polylineSegmentTableRows(draft);
  const ac = TOOL_COLOR['polyline-draw'];
  if (!draft.currentPoint) return infoStrip(['Start', 'Click canvas to set first point']) + actionsBar([{ label:'Esc', action:'cancel', danger:true }], ac);
  return '<div class="hud-fields-section">'
    + fieldRow([{ id:'axis', label:'Axis', type:'seg', opts:['X','Y','Z'], val: draft.axis || 'X', flex:1 }, { id:'sign', label:'Dir', type:'seg', opts:['+','−'], val: (draft.sign >= 0 ? '+' : '−'), flex:1 }])
    + fieldRow([{ id:'lengthMm', label:'Length mm', type:'number', val: String(draft.lengthMm || ''), flex:2 }, { id:'routeId', label:'Pipeline', type:'text', val: draft.routeId || 'new', flex:3 }])
    + fieldRow([{ id:'commandText', label:'Input', type:'text', val: draft.commandText || '', flex:1 }])
    + '</div>'
    + infoStrip(['Pts', String(pts.length), 'Seg', String(rows.length), 'Current', formatPt(draft.currentPoint), 'Preview', formatPt(draft.previewPoint)])
    + segmentTable(rows)
    + actionsBar([{ label:'Add', action:'poly-add', primary:true }, { label:'Undo', action:'poly-undo' }, { label:'Close', action:'poly-close' }, { label:'Finish', action:'poly-finish', primary:true }, { label:'Esc', action:'cancel', danger:true }], ac);
}

function splineDraftHtml(state) {
  const draft = state.draft || {};
  const pts = draft.points || state.draftPoints || [];
  const rows = splinePointTableRows(draft);
  const ac = TOOL_COLOR['spline-draw'];
  if (!draft.currentPoint) return infoStrip(['Start', 'Click canvas to set first control point']) + actionsBar([{ label:'Esc', action:'cancel', danger:true }], ac);
  return '<div class="hud-fields-section">'
    + fieldRow([{ id:'axis', label:'Axis', type:'seg', opts:['X','Y','Z'], val: draft.axis || 'X', flex:1 }, { id:'sign', label:'Dir', type:'seg', opts:['+','−'], val: (draft.sign >= 0 ? '+' : '−'), flex:1 }])
    + fieldRow([{ id:'lengthMm', label:'Length mm', type:'number', val: String(draft.lengthMm || ''), flex:2 }, { id:'pipelineRef', label:'Guide Ref', type:'text', val: draft.pipelineRef || '', flex:3 }])
    + fieldRow([{ id:'commandText', label:'Input', type:'text', val: draft.commandText || '', flex:1 }])
    + '</div>'
    + infoStrip(['Pts', String(pts.length), 'Current', formatPt(draft.currentPoint), 'Preview', formatPt(draft.previewPoint), 'Type', 'SPLINE guide'])
    + pointTable(rows)
    + actionsBar([{ label:'Add', action:'spline-add', primary:true }, { label:'Undo', action:'spline-undo' }, { label:'Clear', action:'spline-clear' }, { label:'Finish', action:'spline-finish', primary:true }, { label:'Esc', action:'cancel', danger:true }], ac);
}

function circleDraftHtml(state) {
  const pts = state.draftPoints || [];
  const ac = TOOL_COLOR['circle-draw'];
  return `<div class="hud-fields-section">${fieldRow([{ id:'step', label:'Step', type:'badge', val: pts.length === 0 ? '1 / 2' : '2 / 2', flex:1 }])}</div>`
    + infoStrip(['Action', pts.length === 0 ? 'Click canvas to set center' : 'Click to set radius point', 'Center', pts[0] ? `${Math.round(pts[0].x)}, ${Math.round(pts[0].y)}` : '—'])
    + actionsBar([{ label:'Esc', action:'cancel', danger:true }], ac);
}

function arcDraftHtml(state) {
  const pts = state.draftPoints || [];
  const ac = TOOL_COLOR['arc-draw'];
  let step = '1 / 3', info = ['Action', 'Click to set arc center'];
  if (pts.length === 1) { step = '2 / 3'; info = ['Action', 'Click to set start point (radius)', 'Center', `${Math.round(pts[0].x)}, ${Math.round(pts[0].y)}`]; }
  else if (pts.length >= 2) {
    const r = Math.round(Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y, (pts[1].z || 0) - (pts[0].z || 0)));
    step = '3 / 3'; info = ['Action', 'Click to set end point', 'Radius', `${r} mm`];
  }
  return `<div class="hud-fields-section">${fieldRow([{ id:'step', label:'Step', type:'badge', val: step, flex:1 }])}</div>`
    + infoStrip(info)
    + actionsBar([{ label:'Esc', action:'cancel', danger:true }], ac);
}

const MODIFY_HINTS = { MOVE:['Click','base node','Then','target'], STRETCH:['Click','end node','Drag','new pos.'], ROTATE:['Click','pivot'], BREAK:['Click','segment midpoint'], DELETE:['Click','to select'] };

function modifyToolHtml(state) {
  const tool = state.activeTool || '';
  const draft = state.modifyDraft || {};
  const ac = TOOL_COLOR['modify-tool'];
  const infoPairs = [...(MODIFY_HINTS[tool] || [])];
  if (state.modifyDraft) infoPairs.push('Status', 'Base picked — click target');

  let extraFields = '';
  if (tool === 'ROTATE') {
    extraFields = `<div class="hud-fields-section">${fieldRow([{ id:'angle', label:'Angle', type:'text', val: draft.angle ?? '90', flex:1 }, { id:'around', label:'Axis', type:'seg', opts:['X','Y','Z'], val: draft.around || 'Z', flex:1 }])}</div>`;
  } else if (tool === 'MOVE' || tool === 'STRETCH') {
    extraFields = `<div class="hud-fields-section">${fieldRow([{ id:'snap', label:'Snap', type:'text', val: draft.snap ?? '250 mm', flex:1 }])}</div>`;
  }

  const actions = tool === 'ROTATE'
    ? [{ label:'↵ Apply', action:'modify-apply', primary:true }, { label:'Esc', action:'cancel', danger:true }]
    : tool === 'DELETE'
    ? [{ label:'↵ Confirm', action:'modify-apply', primary:true }, { label:'Esc', action:'cancel' }]
    : [{ label:'Esc', action:'cancel', danger:true }];
  return extraFields + infoStrip(infoPairs) + actionsBar(actions, ac);
}

export function createHudOverlay(container, handlers = {}) {
  const dock = container?.querySelector?.('#hifi-stage-top-left') || container?.parentElement?.querySelector?.('#hifi-stage-top-left') || null;
  const stage = container?.closest?.('#hifi-viewer-stage') || container?.parentElement?.closest?.('#hifi-viewer-stage') || container;
  const root = document.createElement('section');
  root.className = 'hud-overlay';
  if (dock) {
    Object.assign(root.style, { position: 'relative', left: 'auto', top: 'auto', right: 'auto', bottom: 'auto' });
    dock.appendChild(root);
  } else {
    Object.assign(root.style, { left: '12px', top: '44px', right: 'auto', bottom: 'auto' });
    container.appendChild(root);
  }

  let drag = null;
  const onPointerMove = (ev) => {
    if (!drag) return;
    if (stage && root.parentElement !== stage) stage.appendChild(root);
    Object.assign(root.style, {
      position: 'absolute',
      left: `${Math.max(8, drag.baseLeft + (ev.clientX - drag.startX))}px`,
      top: `${Math.max(8, drag.baseTop + (ev.clientY - drag.startY))}px`,
      right: 'auto',
      bottom: 'auto',
    });
  };
  const onPointerUp = () => { drag = null; };
  document.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerup', onPointerUp);

  root.addEventListener('pointerdown', (ev) => {
    if (!ev.target.closest('[data-drag]')) return;
    const r = root.getBoundingClientRect();
    const s = stage?.getBoundingClientRect?.() || { left: 0, top: 0 };
    drag = { startX: ev.clientX, startY: ev.clientY, baseLeft: r.left - s.left, baseTop: r.top - s.top };
  });

  root.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;

    if (action === 'hide')          return handlers.hide?.();
    if (action === 'open')          return handlers.open?.();
    if (action === 'cancel')        return handlers.cancel?.();
    if (action === 'commit-line')   return handlers.commitLine?.();
    if (action === 'repeat-line')   return handlers.repeatLine?.();
    if (action === 'poly-add')      return handlers.addPolylineSegment?.();
    if (action === 'poly-undo')     return handlers.undoPolylineSegment?.();
    if (action === 'poly-close')    return handlers.closePolyline?.();
    if (action === 'poly-finish')   return handlers.finishPolyline?.();
    if (action === 'spline-add')    return handlers.addSplinePoint?.();
    if (action === 'spline-undo')   return handlers.undoSplinePoint?.();
    if (action === 'spline-clear')  return handlers.clearSpline?.();
    if (action === 'spline-finish') return handlers.finishSpline?.();
    if (action === 'commit-insert') return handlers.commitInsert?.();
    if (action === 'rise')          return handlers.commitRise?.();
    if (action === 'drop')          return handlers.commitDrop?.();
    if (action === 'riser-run')     return handlers.commitRiser?.();
    if (action === 'modify-apply')  return handlers.commitModify?.();
    if (action?.startsWith('cad-')) return handlers.cadAction?.(action);
    if (action?.startsWith('chip-')) return handlers.updateField?.(action.slice(5), el.dataset.val);
    if (action?.startsWith('seg-')) {
      const field = action.slice(4), val = el.dataset.val;
      if (field === 'axis' && handlers.isRouteAxisActive?.()) handlers.setAxis?.(val);
      else if (field === 'sign' && handlers.isRouteAxisActive?.()) handlers.setSign?.(val === '+' ? 1 : -1);
      else handlers.updateField?.(field, val);
    }
  });

  const onFieldChange = (ev) => {
    const field = ev.target?.dataset?.field;
    if (field) handlers.updateField?.(field, ev.target.value);
  };
  root.addEventListener('input', onFieldChange);
  root.addEventListener('change', onFieldChange);
  root.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target?.tagName === 'INPUT') {
      ev.preventDefault();
      ev.stopPropagation();
      const primary = root.querySelector('[data-action].is-primary');
      if (primary) primary.click();
    }
  });

  function render(state) {
    const mode = state.mode || 'idle';
    const visible = state.visible !== false;
    const isCad = mode === 'cad-tool' && Boolean(state.cadToolState);
    const cadTool = state.cadToolState?.tool || 'idle';
    const activeToolOpen = visible && (isCad ? cadTool !== 'idle' : mode !== 'idle');
    root.classList.toggle('is-hidden', !visible);
    root.classList.toggle('is-active', activeToolOpen);

    if (!visible) {
      root.dataset.hudStructureKey = 'hidden';
      const ac = isCad ? '#3b82f6' : (TOOL_COLOR[mode] || '#64748b');
      root.innerHTML = `<button class="hud-open-btn" data-action="open" style="border-color:${ac}55;color:${ac}">HUD</button>`;
      root.style.width = '';
      return;
    }

    root.style.width = isCad && cadTool !== 'idle' ? (cadTool === 'OCR_CONVERT' ? '272px' : '248px') : '216px';
    root.style.opacity = String(state.opacity ?? 1);

    if (isCad) {
      const cs = state.cadToolState;
      const spec = buildCadToolViewSpec(cs);
      const blockSig = cs.tool === 'BLOCK' ? (cs.blockNames || []).join(',') : '';
      const vKey = `cad:${cs.family}:${cs.tool}:${cs.inputs?.scaleMode || ''}:${cs.inputs?.arrayMode || ''}:${cs.inputs?.circleMode || ''}:${cs.inputs?.breakMode || ''}:${cs.inputs?.replaceMode || ''}:${cs.inputs?.scope || ''}:${cs.inputs?.textMode || ''}:${blockSig}`;
      patchHudRoot(root, vKey, () => renderCadSpecHtml(spec, state.errors || []), spec, state.errors || []);
      return;
    }

    const sKey = `${mode}:${state.activeTool || ''}:${state.insertContext?.component || ''}:${Boolean(state.awaitingAnchorClick || !state.draft?.anchorPoint)}`;
    const errors = (state.errors || []).length ? `<div class="hud-errors" data-hud-slot="errors">${state.errors.map((m) => `<div>${esc(m)}</div>`).join('')}</div>` : '<div class="hud-errors" data-hud-slot="errors" hidden></div>';
    const buildLegacy = () => {
      let body = legacyHeaderHtml(state);
      if (mode === 'line-draw') body += lineDraftHtml(state);
      else if (mode === 'insert-component') body += insertDraftHtml(state);
      else if (mode === 'polyline-draw') body += polylineDraftHtml(state);
      else if (mode === 'spline-draw') body += splineDraftHtml(state);
      else if (mode === 'circle-draw') body += circleDraftHtml(state);
      else if (mode === 'arc-draw') body += arcDraftHtml(state);
      else if (mode === 'modify-tool') body += modifyToolHtml(state);
      else body += `<div class="hud-idle-msg">${esc(state.cadPrompt || 'Left-drag: Window/Crossing · Mid/Right/Space: Pan · Esc: Clear')}</div>`;
      return body + errors;
    };
    patchHudRoot(root, sKey, buildLegacy, null, state.errors || []);
  }

  return {
    root,
    render,
    destroy() {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      root.remove();
    },
  };
}
