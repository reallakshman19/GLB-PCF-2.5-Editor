/**
 * hud/hud-cad-schema.js
 *
 * Declarative HUD UI schemas and canonical Macro command formatters
 * for all active CAD tools (Draw, Insert, Modify, Annotate, Convert, Idle).
 */

import { formatPt } from './hud-format.js';

const COLOR_BY_FAMILY = Object.freeze({
  draft: '#3b82f6',
  insert: '#a78bfa',
  modify: '#f59e0b',
  annotate: '#10b981',
  convert: '#06b6d4',
  idle: '#64748b',
});

const ICON_BY_TOOL = Object.freeze({
  line: '╱', polyline: '⌇', rectangle: '▭', polygon: '⬡', spline: '∿', circle: '○', arc: '⌒', ellipse: '⬭',
  VALVE: '⊗', FLANGE: '⊞', TEE: '⊤', SUPPORT: '⊥', BLOCK: '▣',
  MOVE: '✛', COPY: '⧉', ARRAY: '⊞', STRETCH: '↔', ROTATE: '↻', SCALE: '⤢', MIRROR: '⇄',
  BREAK: '✂', JOIN: '⋈', EXPLODE: '✴', MATCHPROP: '◈', TRIM: '⌶', EXTEND: '⇥',
  OFFSET: '∥', FILLET: '╭', CHAMFER: '⟋', DELETE: '✕',
  dim_linear: '↔', dim_aligned: '⤢', dim_radius: '◷', mtext: '¶', leader: '↗', hatch: '▤',
  DIST: '📏', AREA: '▣', AUTO_BEND: '╭', AUTO_TEE: '⊤', OCR_CONVERT: '⬡', idle: '◈',
});

const numOr = (v, fb) => (String(v ?? '').trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : fb);
const ptText = (p) => (p ? `${Math.round((Number(p.x) || 0) * 10) / 10},${Math.round((Number(p.y) || 0) * 10) / 10}` : '');

export function formatToolMacroPreview(snap = {}) {
  const { family, tool, inputs = {}, anchorPoint, basePoint, chainPoints = [] } = snap;
  if (!tool || tool === 'idle') return inputs.cmdInput || '';
  if (family === 'draft') {
    const a = ptText(anchorPoint) || '0,0';
    if (tool === 'line') {
      if (inputs.coordInput) return `LINE ${a} ${inputs.coordInput}`;
      const len = Math.abs(numOr(inputs.length, 1000)) * (Number(inputs.sign) < 0 ? -1 : 1);
      return `LINE ${a} ${inputs.axis || 'X'}${len}`;
    }
    if (tool === 'polyline') {
      const pts = chainPoints.length ? chainPoints.map(ptText).join(' ') : a;
      return `POLYLINE ${pts}${inputs.coordInput ? ` ${inputs.coordInput}` : ''}`;
    }
    if (tool === 'rectangle') {
      if (inputs.coordInput) return `RECTANGLE ${a} ${inputs.coordInput}`;
      const w = numOr(inputs.width, 1000);
      const h = numOr(inputs.height, 500);
      return `RECTANGLE ${a} @${w},${h}`;
    }
    if (tool === 'polygon') {
      return `POLYGON ${ptText(anchorPoint) || inputs.coordInput || '0,0'} R=${numOr(inputs.radius, 500)} SIDES=${numOr(inputs.sides, 6)}${inputs.fit === 'Circumscribed' ? ' CIRCUMSCRIBED' : ''}`;
    }
    if (tool === 'spline') {
      const pts = chainPoints.length ? chainPoints.map(ptText).join(' ') : a;
      return `SPLINE ${pts}${inputs.closed === 'Closed' ? ' C' : ''}`;
    }
    if (tool === 'circle') {
      const raw = numOr(inputs.radiusVal, 500);
      const r = inputs.circleMode === 'Diameter' ? raw / 2 : raw;
      return `CIRCLE ${ptText(anchorPoint) || inputs.coordInput || '0,0'} R=${r}`;
    }
    if (tool === 'arc') {
      return `ARC ${ptText(anchorPoint) || inputs.coordInput || '0,0'} R=${numOr(inputs.radius, 500)} START=${numOr(inputs.startAngle, 0)} END=${numOr(inputs.endAngle, 90)}`;
    }
    if (tool === 'ellipse') {
      const mr = numOr(inputs.majorRadius, 600);
      return `ELLIPSE ${ptText(anchorPoint) || inputs.coordInput || '0,0'} @${mr}<${numOr(inputs.angleDeg, 0)} RATIO=${numOr(inputs.ratio, 0.5)}`;
    }
  }
  if (family === 'insert') {
    const pt = inputs.coordInput || ptText(snap.previewPoint) || '0,0';
    if (tool === 'BLOCK') return `INSERT ${inputs.blockName || 'BLOCK'} ${pt} ROT=${numOr(inputs.rotOffset, 0)} SCALE=${numOr(inputs.scale, 1)}`;
    const attrs = [inputs.size ? `SIZE=${inputs.size}` : '', inputs.rating ? `RATING=${inputs.rating}` : '', inputs.subtype ? `TYPE=${inputs.subtype}` : ''].filter(Boolean).join(' ');
    return `${tool} ${pt} ROT=${numOr(inputs.rotOffset, 0)}${attrs ? ` ${attrs}` : ''}`;
  }
  if (family === 'modify') {
    if (tool === 'MOVE' || tool === 'COPY' || tool === 'STRETCH') {
      const vec = inputs.coordInput || `${numOr(inputs.dx, 0)},${numOr(inputs.dy, 0)}`;
      const boxStr = tool === 'STRETCH' && inputs.stretchBox ? ` BOX=${inputs.stretchBox}` : '';
      return `${tool} ${vec}${boxStr}`;
    }
    if (tool === 'ROTATE') return `ROTATE ${numOr(inputs.angle, 90)} ${inputs.pivot || ptText(basePoint) || '0,0'}`;
    if (tool === 'SCALE') {
      const f = inputs.scaleMode === 'XYZ' ? `${numOr(inputs.sx, 1)},${numOr(inputs.sy, 1)},${numOr(inputs.sz, 1)}` : numOr(inputs.factor, 1);
      return `SCALE ${f} ${inputs.basePt || ptText(basePoint) || '0,0'}`;
    }
    if (tool === 'MIRROR') return `MIRROR ${inputs.p1 || ptText(basePoint) || '0,0'} ${inputs.p2 || '1000,0'}`;
    if (tool === 'ARRAY') {
      return inputs.arrayMode === 'POLAR'
        ? `ARRAY POLAR ${numOr(inputs.count, 6)} ${inputs.center || '0,0'} ${numOr(inputs.fillAngle, 360)}${inputs.rotateItems === false ? ' NOROTATE' : ''}`
        : `ARRAY RECT ${numOr(inputs.rows, 2)} ${numOr(inputs.cols, 2)} ${numOr(inputs.rowSpacing, 500)} ${numOr(inputs.colSpacing, 500)}`;
    }
    if (tool === 'FILLET') return `FILLET R=${numOr(inputs.filletRadius, 50)}`;
    if (tool === 'CHAMFER') return `CHAMFER D1=${numOr(inputs.chamferDist1, 50)} D2=${numOr(inputs.chamferDist2, 50)}`;
    if (tool === 'OFFSET') return `OFFSET D=${numOr(inputs.offsetDistance, 100)}`;
    if (tool === 'BREAK') return snap.pickedId && basePoint ? `BREAK ${snap.pickedId} ${ptText(basePoint)}` : 'BREAK';
    if (tool === 'AUTO_BEND') return `AUTO_BEND R=${numOr(inputs.bendRadius, 150)}`;
    if (tool === 'AUTO_TEE') return `AUTO_TEE`;
    if (tool === 'DELETE') return `DELETE`;
    if (tool === 'EXPLODE') return `EXPLODE`;
    if (tool === 'JOIN') return 'JOIN';
    if (tool === 'DIST') return `DIST ${inputs.p1 || ptText(basePoint) || '0,0'} ${inputs.p2 || '1000,0'}`;
    if (tool === 'AREA') return chainPoints.length >= 3 ? `AREA ${chainPoints.map(ptText).join(' ')}` : `AREA`;
  }
  if (family === 'convert') {
    if (tool === 'AUTO_BEND') return `AUTO_BEND R=${numOr(inputs.bendRadius, 150)}`;
    if (tool === 'AUTO_TEE') return `AUTO_TEE`;
    if (tool === 'OCR_CONVERT') {
      const gap = numOr(inputs.endpointGapTol, 0.05);
      const ang = numOr(inputs.collinearAngleTolDeg, 1.5);
      const fit = numOr(inputs.circleFitTol, 0.08);
      const tm = inputs.textMode || 'review';
      const rm = inputs.replaceMode === 'Archive' ? 'archive-layer' : 'replace';
      const scope=inputs.scope==='Sel'?'SEL':'ALL';
      const args=[`OCR_CONVERT GAP=${gap} ANGLE=${ang} FIT=${fit} TEXT=${tm} MODE=${rm} SCOPE=${scope}`];
      for(const [key,value] of [['OVERLAP',inputs.overlapDedupTol],['OFFSET',inputs.collinearOffsetTol],['ELLIPSEFIT',inputs.ellipseFitTol],['ARCFIT',inputs.arcFitTol],['POLYFIT',inputs.polygonFitTol],['TOLERANCE',inputs.toleranceMode],['CHORDFRAC',inputs.localScaleFraction],['CHORDANGLE',inputs.curveChordAngleTolDeg],['CONF',inputs.textConfidenceMin],['MARGIN',inputs.textMarginMin],['ROT',inputs.textRotationDeg],['SHAPES',inputs.shapeFilter]])if(value!=null)args.push(`${key}=${value}`);
      if(rm==='archive-layer'&&inputs.archiveLayerName)args.push('ARCHIVENAME='+encodeURIComponent(inputs.archiveLayerName).replace(/'/g,'%27'));
      if(scope==='SEL'&&tm==='ocr-labels'&&inputs.textTranscription)args.push('TRANSCRIPT='+encodeURIComponent(inputs.textTranscription).replace(/'/g,'%27'));
      return args.join(' ');
    }
  }
  if (family === 'annotate') {
    if (tool === 'mtext') return `MTEXT ${inputs.coordInput || '0,0'} "${inputs.mtextText || 'PIPE NOTE'}" H=${numOr(inputs.textHeight, 220)}`;
    if (tool === 'leader') return `LEADER ${inputs.tipPt || ptText(chainPoints[0]) || '0,0'} ${inputs.landingPt || '500,500'} "${inputs.leaderText || 'NOTE'}" H=${numOr(inputs.textHeight, 220)}`;
    if (tool === 'hatch') return `HATCH ${snap.selectedId ? `${snap.selectedId} ` : ''}${inputs.hatchPattern === 'SOLID' ? 'SOLID' : 'ANSI31'} ANGLE=${numOr(inputs.angle, 45)} SCALE=${numOr(inputs.scale, 1)}`;
    if (tool === 'dim_linear' || tool === 'dim_aligned') {
      const cmd = tool === 'dim_aligned' ? 'DIM_ALIGNED' : 'DIM_LINEAR';
      return chainPoints.length >= 2 ? `${cmd} ${ptText(chainPoints[0])} ${ptText(chainPoints[1])} ${ptText(chainPoints[1])}` : `${cmd} 0,0 1000,0 500,250`;
    }
  }
  return snap.prompt || String(tool).toUpperCase();
}

export function buildCadToolViewSpec(snap = {}) {
  const family = snap.family || 'idle';
  const tool = snap.tool || 'idle';
  const inputs = snap.inputs || {};
  const ac = COLOR_BY_FAMILY[family] || COLOR_BY_FAMILY.idle;
  const icon = ICON_BY_TOOL[tool] || '◈';
  const layer = snap.activeLayer || '0';
  const sel = snap.selectionCount || 0;
  const macroPreview = formatToolMacroPreview(snap);

  let title = String(tool || 'HUD').toUpperCase().replace(/_/g, ' ');
  let stepBadge = snap.stepLabel || '';
  let rows = [];
  let info = [];
  let table = null;
  let actions = [{ label: 'Esc', action: 'cancel', danger: true }];

  if (family === 'idle' || tool === 'idle') {
    title = 'CAD HUD';
    stepBadge = `L:${layer}`;
    rows = [
      [{ id: 'cmdInput', label: 'CMD / Macro', type: 'text', val: inputs.cmdInput || '', placeholder: 'LINE 0,0 @1000,0 | PG | FILLET', flex: 1 }],
    ];
    info = [
      'Layer', layer,
      'Selected', String(sel),
      ...(snap.lastMeasurement ? ['Result', snap.lastMeasurement] : []),
      'Hint', snap.prompt || 'Select tool or run CMD',
    ];
    actions = [
      { label: 'Run', action: 'cad-cmd-run', primary: true },
      { label: 'Macro', action: 'cad-toggle-macro' },
      { label: 'Layers', action: 'cad-toggle-layers' },
      ...(sel > 0 ? [{ label: 'Clear', action: 'cad-clear-sel', danger: true }] : []),
    ];
  } else if (family === 'draft') {
    const aPt = snap.anchorPoint;
    const pPt = snap.previewPoint;
    if (tool === 'line') {
      rows = [
        [
          { id: 'axis', label: 'Axis', type: 'seg', opts: ['X', 'Y', 'Z'], val: inputs.axis || 'X', flex: 2 },
          { id: 'sign', label: 'Dir', type: 'seg', opts: ['+', '−'], val: Number(inputs.sign) < 0 ? '−' : '+', flex: 1 },
          { id: 'length', label: 'Len', type: 'number', val: String(inputs.length ?? 1000), flex: 2 },
        ],
        [{ id: 'coordInput', label: 'Pt / @dx,dy / @len<ang', type: 'text', val: inputs.coordInput || '', placeholder: '1000,500 or @500<45', flex: 1 }],
      ];
      info = ['Anchor', formatPt(aPt), 'Preview', formatPt(pPt), 'Segs', String(snap.chainPoints?.length ? Math.max(0, snap.chainPoints.length - 1) : 0), 'Layer', layer];
      actions = [
        { label: 'Add Pt', action: 'cad-draft-add', primary: true },
        { label: 'Close', action: 'cad-draft-close' },
        { label: 'Finish', action: 'cad-draft-finish', primary: true },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else if (tool === 'polyline') {
      rows = [
        [
          { id: 'axis', label: 'Axis', type: 'seg', opts: ['X', 'Y', 'Z'], val: inputs.axis || 'X', flex: 2 },
          { id: 'sign', label: 'Dir', type: 'seg', opts: ['+', '−'], val: Number(inputs.sign) < 0 ? '−' : '+', flex: 1 },
          { id: 'length', label: 'Len', type: 'number', val: String(inputs.length ?? 1000), flex: 2 },
        ],
        [{ id: 'coordInput', label: 'Vertex / @dx,dy / @len<ang', type: 'text', val: inputs.coordInput || '', placeholder: 'x,y or @dx,dy', flex: 1 }],
      ];
      table = { kind: 'points', rows: (snap.chainPoints || []).map((pt, idx) => ({ index: idx + 1, x: Math.round(pt.x * 10) / 10, y: Math.round(pt.y * 10) / 10, z: Math.round((pt.z || 0) * 10) / 10 })) };
      info = ['Verts', String((snap.chainPoints || []).length), 'Preview', formatPt(pPt), 'Layer', layer];
      actions = [
        { label: 'Add', action: 'cad-draft-add', primary: true },
        { label: 'Undo', action: 'cad-draft-undo-pt' },
        { label: 'Close', action: 'cad-draft-close' },
        { label: 'Finish', action: 'cad-draft-finish', primary: true },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else if (tool === 'rectangle') {
      rows = [
        [
          { id: 'width', label: 'Width ΔX', type: 'number', val: String(inputs.width ?? 1000), flex: 1 },
          { id: 'height', label: 'Height ΔY', type: 'number', val: String(inputs.height ?? 500), flex: 1 },
        ],
        [{ id: 'coordInput', label: 'Corner Pt (x,y)', type: 'text', val: inputs.coordInput || '', placeholder: 'Click 2 corners or enter x,y', flex: 1 }],
      ];
      info = ['Corner 1', formatPt(aPt), 'Preview', formatPt(pPt), 'Layer', layer];
      actions = [
        { label: 'Create', action: 'cad-draft-rect', primary: true },
        { label: 'Reset', action: 'cad-draft-reset' },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else if (tool === 'polygon') {
      rows = [
        [
          { id: 'sides', label: 'Sides', type: 'number', val: String(inputs.sides ?? 6), min: 3, max: 64, flex: 1 },
          { id: 'fit', label: 'Fit', type: 'seg', opts: ['Inscribed', 'Circumscribed'], val: inputs.fit || 'Inscribed', flex: 2 },
        ],
        [
          { id: 'radius', label: 'Radius', type: 'number', val: String(inputs.radius ?? 500), flex: 1 },
          { id: 'coordInput', label: 'Center / Pt', type: 'text', val: inputs.coordInput || '', placeholder: 'x,y', flex: 2 },
        ],
      ];
      info = ['Center', formatPt(aPt), 'Preview', formatPt(pPt), 'Layer', layer];
      actions = [
        { label: 'Create', action: 'cad-draft-polygon', primary: true },
        { label: 'Reset', action: 'cad-draft-reset' },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else if (tool === 'spline') {
      rows = [
        [
          { id: 'closed', label: 'Curve', type: 'seg', opts: ['Open', 'Closed'], val: inputs.closed || 'Open', flex: 1 },
          { id: 'coordInput', label: 'Ctrl Pt (x,y)', type: 'text', val: inputs.coordInput || '', placeholder: 'x,y or @dx,dy', flex: 2 },
        ],
      ];
      table = { kind: 'points', rows: (snap.chainPoints || []).map((pt, idx) => ({ index: idx + 1, x: Math.round(pt.x * 10) / 10, y: Math.round(pt.y * 10) / 10, z: Math.round((pt.z || 0) * 10) / 10 })) };
      info = ['Pts', String((snap.chainPoints || []).length), 'Current', formatPt(aPt), 'Layer', layer];
      actions = [
        { label: 'Add Pt', action: 'cad-draft-add', primary: true },
        { label: 'Undo', action: 'cad-draft-undo-pt' },
        { label: 'Finish', action: 'cad-draft-finish', primary: true },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else if (tool === 'circle') {
      rows = [
        [
          { id: 'circleMode', label: 'Measure', type: 'seg', opts: ['Radius', 'Diameter'], val: inputs.circleMode || 'Radius', flex: 2 },
          { id: 'radiusVal', label: inputs.circleMode === 'Diameter' ? 'Ø' : 'R', type: 'number', val: String(inputs.radiusVal ?? 500), flex: 1 },
        ],
        [{ id: 'coordInput', label: 'Center / Edge Pt', type: 'text', val: inputs.coordInput || '', placeholder: 'x,y', flex: 1 }],
      ];
      info = ['Center', formatPt(aPt), 'Preview', formatPt(pPt), 'Layer', layer];
      actions = [
        { label: 'Create', action: 'cad-draft-circle', primary: true },
        { label: 'Reset', action: 'cad-draft-reset' },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else if (tool === 'arc') {
      rows = [
        [
          { id: 'radius', label: 'Radius', type: 'number', val: String(inputs.radius ?? 500), flex: 1 },
          { id: 'startAngle', label: 'Start °', type: 'number', val: String(inputs.startAngle ?? 0), flex: 1 },
          { id: 'endAngle', label: 'End °', type: 'number', val: String(inputs.endAngle ?? 90), flex: 1 },
        ],
        [{ id: 'coordInput', label: 'Center / Pt', type: 'text', val: inputs.coordInput || '', placeholder: 'x,y', flex: 1 }],
      ];
      info = ['Center', formatPt(aPt), 'Step', stepBadge || '1 / 3', 'Layer', layer];
      actions = [
        { label: 'Create', action: 'cad-draft-arc', primary: true },
        { label: 'Reset', action: 'cad-draft-reset' },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else if (tool === 'ellipse') {
      rows = [
        [
          { id: 'majorRadius', label: 'Major R', type: 'number', val: String(inputs.majorRadius ?? 600), flex: 1 },
          { id: 'angleDeg', label: 'Angle °', type: 'number', val: String(inputs.angleDeg ?? 0), flex: 1 },
          { id: 'ratio', label: 'Ratio', type: 'number', val: String(inputs.ratio ?? 0.5), min: 0.05, max: 1, step: 0.05, flex: 1 },
        ],
        [{ id: 'coordInput', label: 'Center / Pt', type: 'text', val: inputs.coordInput || '', placeholder: 'x,y', flex: 1 }],
      ];
      info = ['Center', formatPt(aPt), 'Step', stepBadge || '1 / 3', 'Layer', layer];
      actions = [
        { label: 'Create', action: 'cad-draft-ellipse', primary: true },
        { label: 'Reset', action: 'cad-draft-reset' },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    }
  } else if (family === 'insert') {
    if (tool === 'BLOCK') {
      const blocks = snap.blockNames?.length ? snap.blockNames : [inputs.blockName || 'BLOCK'];
      rows = [
        [{ id: 'blockName', label: 'Block', type: 'select', opts: blocks, val: inputs.blockName || blocks[0], flex: 1 }],
        [
          { id: 'rotOffset', label: 'Rot °', type: 'number', val: String(inputs.rotOffset ?? 0), flex: 1 },
          { id: 'scale', label: 'Scale', type: 'number', val: String(inputs.scale ?? 1), flex: 1 },
        ],
        [{ id: 'coordInput', label: 'Placement (x,y)', type: 'text', val: inputs.coordInput || '', placeholder: 'Click or enter x,y', flex: 1 }],
      ];
    } else {
      rows = [
        [
          { id: 'component', label: 'Symbol', type: 'select', opts: ['VALVE', 'FLANGE', 'TEE', 'SUPPORT'], val: tool, flex: 2 },
          { id: 'rotOffset', label: 'Rot °', type: 'number', val: String(inputs.rotOffset ?? 0), flex: 1 },
        ],
        [
          { id: 'size', label: 'OD/Size', type: 'text', val: inputs.size || '100', flex: 1 },
          { id: 'rating', label: 'Rating', type: 'text', val: inputs.rating || '150', flex: 1 },
          { id: 'subtype', label: 'Type', type: 'text', val: inputs.subtype || '', flex: 1 },
        ],
        [{ id: 'coordInput', label: 'Placement (x,y)', type: 'text', val: inputs.coordInput || '', placeholder: 'Click pipe or enter x,y', flex: 1 }],
      ];
    }
    info = ['At', formatPt(snap.previewPoint), 'Rot', `${Math.round(Number(snap.rotation) || 0)}°`, 'Match', snap.matchKey || '—'];
    actions = [
      { label: 'Insert', action: 'cad-insert-commit', primary: true },
      { label: '+90°', action: 'cad-insert-rot90' },
      { label: 'Esc', action: 'cancel', danger: true },
    ];
  } else if (family === 'modify') {
    if (['MOVE', 'COPY', 'STRETCH'].includes(tool)) {
      rows = [
        [
          { id: 'dx', label: 'ΔX', type: 'number', val: String(inputs.dx ?? 0), flex: 1 },
          { id: 'dy', label: 'ΔY', type: 'number', val: String(inputs.dy ?? 0), flex: 1 },
          { id: 'dz', label: 'ΔZ', type: 'number', val: String(inputs.dz ?? 0), flex: 1 },
        ],
        [{ id: 'coordInput', label: 'Target / @dx,dy', type: 'text', val: inputs.coordInput || '', placeholder: '@500,0 or x,y', flex: 1 }],
        ...(tool === 'STRETCH' ? [[{ id: 'stretchBox', label: 'Cross Box (x1,y1,x2,y2)', type: 'text', val: inputs.stretchBox || '', placeholder: 'Optional vertex box', flex: 1 }]] : []),
      ];
      info = ['Sel', String(snap.targetCount || sel), 'Step', stepBadge || '0', 'Base', formatPt(snap.basePoint)];
      actions = [
        ...(snap.step === 0 ? [{ label: 'Confirm Sel', action: 'cad-mod-confirm-sel', primary: true }] : []),
        { label: 'Apply', action: 'cad-mod-apply', primary: true },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else if (tool === 'ROTATE') {
      rows = [
        [
          { id: 'angle', label: 'Angle °', type: 'number', val: String(inputs.angle ?? 90), flex: 1 },
          { id: 'pivot', label: 'Pivot (x,y)', type: 'text', val: inputs.pivot || ptText(snap.basePoint) || '', placeholder: '0,0', flex: 2 },
        ],
        [{ id: 'anglePreset', label: 'Quick Angle', type: 'chips', opts: ['-90', '+90', '180'], flex: 1 }],
      ];
      info = ['Sel', String(snap.targetCount || sel), 'Step', stepBadge || '0'];
      actions = [
        ...(snap.step === 0 ? [{ label: 'Confirm Sel', action: 'cad-mod-confirm-sel', primary: true }] : []),
        { label: 'Apply', action: 'cad-mod-apply', primary: true },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else if (tool === 'SCALE') {
      const xyz = inputs.scaleMode === 'XYZ';
      rows = [
        [{ id: 'scaleMode', label: 'Mode', type: 'seg', opts: ['Uniform', 'XYZ'], val: inputs.scaleMode || 'Uniform', flex: 1 }],
        ...(xyz
          ? [
            [
              { id: 'sx', label: 'SX', type: 'number', val: String(inputs.sx ?? 1), step: 0.1, flex: 1 },
              { id: 'sy', label: 'SY', type: 'number', val: String(inputs.sy ?? 1), step: 0.1, flex: 1 },
              { id: 'sz', label: 'SZ', type: 'number', val: String(inputs.sz ?? 1), step: 0.1, flex: 1 },
            ],
            [{ id: 'basePt', label: 'Base (x,y)', type: 'text', val: inputs.basePt || ptText(snap.basePoint) || '', placeholder: '0,0', flex: 1 }],
          ]
          : [[
            { id: 'factor', label: 'Factor', type: 'number', val: String(inputs.factor ?? 2), step: 0.1, flex: 1 },
            { id: 'basePt', label: 'Base (x,y)', type: 'text', val: inputs.basePt || ptText(snap.basePoint) || '', placeholder: '0,0', flex: 2 },
          ]]),
      ];
      info = ['Sel', String(snap.targetCount || sel), 'Step', stepBadge || '0'];
      actions = [
        ...(snap.step === 0 ? [{ label: 'Confirm Sel', action: 'cad-mod-confirm-sel', primary: true }] : []),
        { label: 'Apply', action: 'cad-mod-apply', primary: true },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else if (tool === 'MIRROR') {
      rows = [
        [
          { id: 'p1', label: 'Axis P1', type: 'text', val: inputs.p1 || ptText(snap.basePoint) || '', placeholder: '0,0', flex: 1 },
          { id: 'p2', label: 'Axis P2', type: 'text', val: inputs.p2 || '', placeholder: '1000,0', flex: 1 },
        ],
        [{ id: 'mirrorAxis', label: 'Quick Axis', type: 'chips', opts: ['Horiz', 'Vert'], flex: 1 }],
      ];
      info = ['Sel', String(snap.targetCount || sel), 'Step', stepBadge || '0'];
      actions = [
        ...(snap.step === 0 ? [{ label: 'Confirm Sel', action: 'cad-mod-confirm-sel', primary: true }] : []),
        { label: 'Mirror', action: 'cad-mod-apply', primary: true },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else if (tool === 'ARRAY') {
      const polar = inputs.arrayMode === 'POLAR';
      rows = [
        [{ id: 'arrayMode', label: 'Pattern', type: 'seg', opts: ['RECT', 'POLAR'], val: inputs.arrayMode || 'RECT', flex: 1 }],
        ...(polar
          ? [
            [
              { id: 'count', label: 'Count', type: 'number', val: String(inputs.count ?? 6), min: 2, flex: 1 },
              { id: 'fillAngle', label: 'Fill °', type: 'number', val: String(inputs.fillAngle ?? 360), flex: 1 },
            ],
            [
              { id: 'center', label: 'Center', type: 'text', val: inputs.center || '0,0', flex: 2 },
              { id: 'rotateItems', label: 'Rotate', type: 'seg', opts: ['Yes', 'No'], val: inputs.rotateItems === false ? 'No' : 'Yes', flex: 1 },
            ],
          ]
          : [
            [
              { id: 'rows', label: 'Rows', type: 'number', val: String(inputs.rows ?? 2), min: 1, flex: 1 },
              { id: 'cols', label: 'Cols', type: 'number', val: String(inputs.cols ?? 3), min: 1, flex: 1 },
            ],
            [
              { id: 'rowSpacing', label: 'Row ΔY', type: 'number', val: String(inputs.rowSpacing ?? 500), flex: 1 },
              { id: 'colSpacing', label: 'Col ΔX', type: 'number', val: String(inputs.colSpacing ?? 500), flex: 1 },
            ],
          ]),
      ];
      info = ['Source', String(snap.targetCount || sel), 'Step', stepBadge || '1'];
      actions = [
        { label: 'Apply Array', action: 'cad-mod-apply', primary: true },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else if (tool === 'FILLET') {
      rows = [
        [{ id: 'filletRadius', label: 'Radius', type: 'number', val: String(inputs.filletRadius ?? 50), min: 0, flex: 1 }],
        [{ id: 'filletPreset', label: 'Quick R', type: 'chips', opts: ['0', '50', '150', '300'], flex: 1 }],
      ];
      info = ['Step', stepBadge || '1/2', 'Line 1', snap.pickedLabel || '—'];
    } else if (tool === 'CHAMFER') {
      rows = [
        [
          { id: 'chamferDist1', label: 'Dist 1', type: 'number', val: String(inputs.chamferDist1 ?? 50), min: 0, flex: 1 },
          { id: 'chamferDist2', label: 'Dist 2', type: 'number', val: String(inputs.chamferDist2 ?? 50), min: 0, flex: 1 },
        ],
        [{ id: 'equalDist', label: 'D1 = D2', type: 'seg', opts: ['Sync', 'Free'], val: inputs.equalDist === false ? 'Free' : 'Sync', flex: 1 }],
      ];
      info = ['Step', stepBadge || '1/2', 'Line 1', snap.pickedLabel || '—'];
    } else if (tool === 'OFFSET') {
      rows = [
        [{ id: 'offsetDistance', label: 'Distance', type: 'number', val: String(inputs.offsetDistance ?? 100), min: 0.1, flex: 1 }],
        [{ id: 'offsetPreset', label: 'Quick D', type: 'chips', opts: ['50', '100', '250', '500'], flex: 1 }],
      ];
      info = ['Step', stepBadge || '1/2', 'Entity', snap.pickedLabel || '—'];
    } else if (tool === 'BREAK') {
      rows = [[{ id: 'breakMode', label: 'Mode', type: 'seg', opts: ['Gap (2pt)', 'Split (1pt)'], val: inputs.breakMode || 'Gap (2pt)', flex: 1 }]];
      info = ['Entity', snap.pickedLabel || '—', 'P1', formatPt(snap.basePoint)];
      actions = [...(snap.step === 2 ? [{ label: 'Split P1', action: 'cad-mod-confirm', primary: true }] : []), { label: 'Esc', action: 'cancel', danger: true }];
    } else if (tool === 'JOIN') {
      info = ['Picked', String(snap.pickedCount || 0), 'Eligible', 'LINE / ARC / LWPOLYLINE'];
      actions = [{ label: 'Join Now', action: 'cad-mod-confirm', primary: true }, { label: 'Clear', action: 'cad-mod-reset' }, { label: 'Esc', action: 'cancel', danger: true }];
    } else if (tool === 'EXPLODE') {
      info = ['Selected', String(sel), 'Target', 'INSERT / POLYLINE'];
      actions = [{ label: 'Explode Sel', action: 'cad-mod-apply', primary: true }, { label: 'Esc', action: 'cancel', danger: true }];
    } else if (tool === 'MATCHPROP') {
      info = ['Source', snap.pickedLabel || 'Pick source', 'Step', snap.step === 2 ? 'Click targets' : 'Pick source'];
      actions = [{ label: 'Reset Src', action: 'cad-mod-reset' }, { label: 'Esc', action: 'cancel', danger: true }];
    } else if (tool === 'DIST') {
      rows = [[
        { id: 'p1', label: 'Point 1', type: 'text', val: inputs.p1 || ptText(snap.basePoint) || '', placeholder: '0,0', flex: 1 },
        { id: 'p2', label: 'Point 2', type: 'text', val: inputs.p2 || '', placeholder: 'x,y', flex: 1 },
      ]];
      info = ['P1', formatPt(snap.basePoint), 'Result', snap.measurementSummary || 'Click 2 pts'];
      actions = [{ label: 'Measure', action: 'cad-mod-apply', primary: true }, { label: 'Clear', action: 'cad-mod-reset' }, { label: 'Esc', action: 'cancel', danger: true }];
    } else if (tool === 'AREA') {
      rows = [[{ id: 'coordInput', label: 'Add Vertex (x,y)', type: 'text', val: inputs.coordInput || '', placeholder: 'Click entity or pts', flex: 1 }]];
      table = { kind: 'points', rows: (snap.chainPoints || []).map((pt, idx) => ({ index: idx + 1, x: Math.round(pt.x * 10) / 10, y: Math.round(pt.y * 10) / 10, z: Math.round((pt.z || 0) * 10) / 10 })) };
      info = ['Pts', String((snap.chainPoints || []).length), 'Result', snap.measurementSummary || 'Click closed entity or pts'];
      actions = [{ label: 'Add Pt', action: 'cad-mod-add-pt', primary: true }, { label: 'Finish', action: 'cad-mod-confirm', primary: true }, { label: 'Reset', action: 'cad-mod-reset' }, { label: 'Esc', action: 'cancel', danger: true }];
    } else if (tool === 'DELETE') {
      info = ['Selected', String(sel), 'Action', sel > 0 ? 'Confirm delete or click entity' : 'Click entity to delete'];
      actions = [...(sel > 0 ? [{ label: `Delete (${sel})`, action: 'cad-mod-apply', danger: true }] : []), { label: 'Esc', action: 'cancel' }];
    } else {
      info = ['Mode', title, 'Hint', snap.prompt || 'Click entity on canvas'];
    }
  } else if (family === 'annotate') {
    if (tool === 'mtext') {
      rows = [
        [{ id: 'mtextText', label: 'MText Content', type: 'textarea', val: inputs.mtextText ?? 'PIPE NOTE', flex: 1 }],
        [
          { id: 'textHeight', label: 'Height', type: 'number', val: String(inputs.textHeight ?? 220), min: 10, flex: 1 },
          { id: 'coordInput', label: 'Place At (x,y)', type: 'text', val: inputs.coordInput || '', placeholder: 'Click or x,y', flex: 2 },
        ],
      ];
      info = ['Layer', layer, 'Hint', 'Click canvas or Place'];
      actions = [{ label: 'Place', action: 'cad-ann-commit', primary: true }, { label: 'Esc', action: 'cancel', danger: true }];
    } else if (tool === 'leader') {
      rows = [
        [
          { id: 'leaderText', label: 'Callout', type: 'text', val: inputs.leaderText ?? 'NOTE', flex: 2 },
          { id: 'textHeight', label: 'Height', type: 'number', val: String(inputs.textHeight ?? 220), min: 10, flex: 1 },
        ],
        [
          { id: 'tipPt', label: 'Tip (x,y)', type: 'text', val: inputs.tipPt || '', placeholder: 'x,y', flex: 1 },
          { id: 'landingPt', label: 'Land (x,y)', type: 'text', val: inputs.landingPt || '', placeholder: 'x,y', flex: 1 },
        ],
      ];
      info = ['Step', stepBadge || '1/2', 'Layer', layer];
      actions = [{ label: 'Create', action: 'cad-ann-commit', primary: true }, { label: 'Esc', action: 'cancel', danger: true }];
    } else if (tool === 'hatch') {
      rows = [
        [{ id: 'hatchPattern', label: 'Pattern', type: 'seg', opts: ['ANSI31', 'SOLID'], val: inputs.hatchPattern || 'ANSI31', flex: 1 }],
        [
          { id: 'angle', label: 'Angle °', type: 'number', val: String(inputs.angle ?? 45), flex: 1 },
          { id: 'scale', label: 'Scale', type: 'number', val: String(inputs.scale ?? 1), min: 0.1, step: 0.1, flex: 1 },
        ],
      ];
      info = ['Layer', layer, 'Hint', 'Click closed Polyline / Circle'];
    } else {
      rows = [[
        { id: 'textHeight', label: 'Text H', type: 'number', val: String(inputs.textHeight ?? 220), min: 10, flex: 1 },
        { id: 'unitSuffix', label: 'Unit', type: 'select', opts: ['doc', 'mm', 'm', 'in', 'none'], val: inputs.unitSuffix || 'doc', flex: 1 },
      ]];
      info = ['Step', stepBadge || '1/3', 'Hint', snap.prompt || 'Pick points on canvas'];
    }
  } else if (family === 'convert') {
    if (tool === 'AUTO_BEND') {
      rows = [
        [{ id: 'bendRadius', label: 'Bend Radius', type: 'number', val: String(inputs.bendRadius ?? 150), min: 1, flex: 1 }],
        [{ id: 'bendPreset', label: 'Quick R', type: 'chips', opts: ['100', '150', '250', '400'], flex: 1 }],
      ];
      info = ['Step', stepBadge || '1/2', 'Hint', 'Click corner or 2 lines'];
    } else if (tool === 'OCR_CONVERT') {
      const st = snap.ocrStats || {};
      rows = [
        [
          { id: 'endpointGapTol', label: 'Gap Tol', type: 'number', val: String(inputs.endpointGapTol ?? 0.05), min: 0.001, step: 0.01, flex: 1 },
          { id: 'collinearAngleTolDeg', label: 'Angle °', type: 'number', val: String(inputs.collinearAngleTolDeg ?? 1.5), min: 0.1, step: 0.25, flex: 1 },
          { id: 'circleFitTol', label: 'Fit Tol', type: 'number', val: String(inputs.circleFitTol ?? 0.08), min: 0.005, step: 0.01, flex: 1 },
        ],
        [
          {id:'toleranceMode',label:'Tolerance',type:'select',opts:[{value:'fixed',label:'Fixed'},{value:'partition',label:'Partition adaptive'},{value:'local',label:'Local adaptive'}],val:inputs.toleranceMode||'fixed',flex:2},
          {id:'curveChordAngleTolDeg',label:'Curve chord °',type:'number',val:String(inputs.curveChordAngleTolDeg??15),min:0,max:180,step:1,flex:1},
          {id:'localScaleFraction',label:'Chord fraction',type:'number',val:String(inputs.localScaleFraction??.12),min:.001,max:1,step:.01,flex:1},
        ],
        [
          { id: 'textMode', label: 'Text Mode', type: 'select', opts: [{value:'review',label:'Review / preserve strokes'},{ value: 'ocr-labels', label: 'Transcribe selected word' }, { value: 'group-poly', label: 'Group Poly' }, { value: 'skip', label: 'Keep Raw' }], val: inputs.textMode || 'review', flex: 2 },
          {id:'textMarginMin',label:'Margin',type:'number',val:String(inputs.textMarginMin??.05),min:0,max:1,step:.01,flex:1},
          { id: 'textConfidenceMin', label: 'Similarity', type: 'number', val: String(inputs.textConfidenceMin ?? 0.62), min: 0.1, max: 1, step: 0.05, flex: 1 },
        ],
        ...(inputs.textMode==='ocr-labels'&&inputs.scope==='Sel'?[[
          {id:'textTranscription',label:'Verified text (Sel)',type:'text',val:inputs.textTranscription||'',placeholder:'Enter actual word',flex:2},
          {id:'textRotationDeg',label:'Baseline °',type:'number',val:String(inputs.textRotationDeg??0),min:-360,max:360,step:1,flex:1},
        ]]:[]),
        [
          { id: 'replaceMode', label: 'Apply Mode', type: 'seg', opts: ['Replace', 'Archive'], val: inputs.replaceMode === 'Archive' ? 'Archive' : 'Replace', flex: 2 },
          { id: 'scope', label: 'Scope', type: 'seg', opts: ['All', 'Sel'], val: inputs.scope === 'Sel' ? 'Sel' : 'All', flex: 1 },
        ],
        ...(inputs.replaceMode==='Archive'?[[{id:'archiveLayerName',label:'Archive layer',type:'text',val:inputs.archiveLayerName||'_OCR_RAW',flex:1}]]:[]),
        [
          { id: 'shapeFilter', label: 'Targets', type: 'select', opts: [{ value: 'ALL', label: 'All (O/E/A/H/L)' }, { value: 'CURVES', label: 'Circles / Ellipses / Arcs' }, { value: 'HEX_LINES', label: 'Hexagons / Lines' }, { value: 'LINES', label: 'Merge Lines Only' }], val: inputs.shapeFilter || 'ALL', flex: 1 },
        ],
      ];
      info = [
        'In -> Out', st.inputEntityCount != null ? `${st.inputEntityCount} -> ${st.outputEntityCount} (-${st.reductionPct}%)` : (snap.ocrBusy?'Analyzing…':'—'),
        'O / Ell', `${st.circles ?? 0} / ${st.ellipses ?? 0}`,
        'Arc / Hex', `${st.arcs ?? 0} / ${st.hexagons ?? 0}`,
        'Ln / Txt', `${st.lines ?? 0} / ${st.textLabels ?? 0}`,
        'Execution', snap.ocrBusy?'Worker busy':snap.ocrExecutionMode==='worker'?'Worker':'Direct',
        'Overlap pairs', st.overlapCandidates??'—',
        'Text review', st.textReviewCount??'—',
        'Retained strokes', st.retainedTextSourceCount??'—',
        'Curve fallback', st.curveFallbackCount??'—',
        'Retained path', st.retainedPathSourceCount??'—',
        'Bound / verified', st.continuousDeviation?.maxUpperBound==null?'—':`${st.continuousDeviation.maxUpperBound.toPrecision(3)} / ${st.continuousDeviation.verifiedCount}`,
        'Protected records',st.retainedProtectedCount??'—',
        'Boundary retained',st.retainedBoundarySourceCount??0,
        ...(inputs.replaceMode==='Archive'?['Archive destination',snap.ocrArchiveDestination||'—']:[]),
        ...(inputs.textMode==='ocr-labels'?['Suggested text',snap.ocrSuggestion||'—','Text intent',inputs.scope==='Sel'?'Enter verified transcription':'Select word strokes first']:[]),
      ];
      actions = [
        { label: 'Preview', action: 'cad-ocr-preview' },
        { label: 'Auto Tol', action: 'cad-ocr-auto' },
        { label: 'Apply', action: 'cad-ocr-apply', primary: true },
        { label: 'Esc', action: 'cancel', danger: true },
      ];
    } else {
      rows = [[
        { id: 'splitHeaderOnTee', label: 'Split Header', type: 'seg', opts: ['Yes', 'No'], val: inputs.splitHeaderOnTee === false ? 'No' : 'Yes', flex: 1 },
        { id: 'insertTeeSymbol', label: 'SYM_TEE', type: 'seg', opts: ['Yes', 'No'], val: inputs.insertTeeSymbol === false ? 'No' : 'Yes', flex: 1 },
      ]];
      info = ['Step', stepBadge || '1/2', 'Hint', 'Click T-junction or Header'];
    }
  }

  return { title, icon, color: ac, stepBadge, rows, info, table, actions, macroPreview };
}
