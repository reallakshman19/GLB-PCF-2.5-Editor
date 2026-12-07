import {isMeshEntity,meshTopology,meshMetrics} from '../../../geometry/cad/native-mesh.js';
import { nativeMeasurementUnits } from '../../../formats/dxf/native-units.js';
/**
 * js/ui/cad/cad-inspector-adapter.js
 *
 * Adapts native DxfEntity and CAD render primitives into structured inspector
 * panel sections for display in the viewer inspector side panel.
 * Supports both single-entity detailed inspection and multi-entity aggregation.
 */

import { computeEntityAreaAndPerimeter } from '../../../core/geometry/cad-area-math.js';
import { splitMTextFontAndData, composeMTextWithFont } from '../../../formats/dxf/render/annotations/mtext-font-codec.js';

export function buildTextFieldEditUpdates(entity, field, value) {
  if (!entity) return null;
  const isMText = String(entity.type || '').toUpperCase() === 'MTEXT';
  const raw = String(entity.attributes?.text ?? '');
  const split = isMText ? splitMTextFontAndData(raw) : { data: raw, envelope: {}, raw };

  if (field === 'text') {
    const nextText = isMText
      ? composeMTextWithFont(split.envelope, String(value ?? ''), null, { isMText: true })
      : String(value ?? '');
    return { text: nextText };
  }
  if (field === 'mtextRaw') return { text: String(value ?? '') };
  if (field === 'mtextStrip') {
    return { text: composeMTextWithFont(null, split.data, null, { isMText, stripFormatting: true }) };
  }
  if (field === 'styleName') return { styleName: String(value || 'STANDARD').trim() || 'STANDARD' };

  const overrideMap = {
    mtextFont: { font: String(value ?? '').trim() || null },
    mtextBold: { bold: value === true || value === 'true' },
    mtextItalic: { italic: value === true || value === 'true' },
    mtextUnderline: { underline: value === true || value === 'true' },
    mtextTracking: { tracking: value === '' || value == null ? null : Number(value) },
    mtextOblique: { oblique: value === '' || value == null ? null : Number(value) },
  };
  const override = overrideMap[field];
  if (!override) return null;
  return { text: composeMTextWithFont(split.envelope, split.data, override, { isMText }) };
}

export const CAD_ACI_OPTIONS = Object.freeze([
  { value: 256, label: 'ByLayer (256)' },
  { value: 0, label: 'ByBlock (0)' },
  { value: 1, label: '1 - Red' },
  { value: 2, label: '2 - Yellow' },
  { value: 3, label: '3 - Green' },
  { value: 4, label: '4 - Cyan' },
  { value: 5, label: '5 - Blue' },
  { value: 6, label: '6 - Magenta' },
  { value: 7, label: '7 - White/Black' },
  { value: 30, label: '30 - Orange' },
  { value: 8, label: '8 - Dark Gray' },
  { value: 9, label: '9 - Light Gray' },
]);

export function buildColorPropertyPatch(rawIndex) {
  const num = Number(rawIndex);
  if (!Number.isFinite(num)) return null;
  const ci = Math.max(0, Math.min(256, Math.round(num)));
  const colorMode = ci === 256 ? 'BYLAYER' : (ci === 0 ? 'BYBLOCK' : 'INDEX');
  return { colorIndex: ci, trueColor: null, colorMode };
}

export function buildLineTypePropertyPatch(rawLt) {
  const clean = String(rawLt || 'BYLAYER').trim() || 'BYLAYER';
  const upper = clean.toUpperCase();
  const isSpecial = upper === 'BYLAYER' || upper === 'BYBLOCK';
  return {
    lineType: isSpecial ? upper : clean,
    lineTypeMode: isSpecial ? upper : 'EXPLICIT',
  };
}

function formatNum(n, decimals = 3) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return Number(n).toFixed(decimals);
}

function formatPoint(pt) {
  if (!pt) return '—';
  const x = formatNum(pt.x);
  const y = formatNum(pt.y);
  const z = formatNum(pt.z || 0);
  return `${x}, ${y}, ${z}`;
}

export function computeEntityLength(entity, metrics = undefined) {
  if (!entity || !entity.geometry) return 0;
  const g = entity.geometry;
  const type = String(entity.type || '').toUpperCase();
  if (type === 'LINE') {
    if (!g.start || !g.end) return 0;
    const dx = (g.end.x || 0) - (g.start.x || 0);
    const dy = (g.end.y || 0) - (g.start.y || 0);
    const dz = (g.end.z || 0) - (g.start.z || 0);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  metrics ??= computeEntityAreaAndPerimeter(entity);
  return metrics?.perimeterMm || 0;
}

export function computeEntityArea(entity, metrics = undefined) {
  if (!entity || !entity.geometry) return 0;
  const type = String(entity.type || '').toUpperCase();
  if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
    if (!isMeshEntity(entity)&&!(entity.geometry.closed ?? entity.geometry.isClosed)) return 0;
  }
  if (type === 'ARC') return 0;
  metrics ??= computeEntityAreaAndPerimeter(entity);
  return metrics?.areaMm2 || 0;
}

export function formatCadInspectorSections(entity, renderPrim = null, cadDoc = null) {
  if (!entity && !renderPrim) return [];

  const handle = entity?.handle || renderPrim?.sourceEntityId?.replace(/^dxf:entity:/, '') || '—';
  const type = String(entity?.type || renderPrim?.type || 'UNKNOWN').toUpperCase();
  const layer = entity?.layerId || entity?.layer || renderPrim?.layer || '0';
  const rawColorIndex = entity?.style?.colorIndex ?? 256;
  const colorIndex = entity?.style?.colorIndex ?? renderPrim?.style?.colorIndex;
  const colorHex = renderPrim?.style?.colorHex || (entity?.style?.trueColor ? `#${Number(entity.style.trueColor).toString(16)}` : '—');
  const colorLabel = colorIndex != null ? `ACI ${colorIndex} (${colorHex})` : colorHex;
  const rawLineType = String(entity?.style?.lineType || renderPrim?.style?.lineType || 'BYLAYER');

  const idRows = [
    { label: 'Handle', value: handle },
    ...(cadDoc ? [{label:'Drawing units',value:nativeMeasurementUnits(cadDoc).unit}] : []),
    { label: 'Entity Type', value: type, highlight: true },
    { label: 'Layer', value: layer, editable: true, field: 'layer', type: 'select' },
    { label: 'Color', value: colorLabel, editable: Boolean(entity), field: 'color', type: 'color-select', rawValue: rawColorIndex },
    { label: 'Linetype', value: rawLineType, editable: Boolean(entity), field: 'lineType', type: 'linetype-select', rawValue: rawLineType },
  ];

  const sections = [
    { title: 'CAD Entity', rows: idRows },
  ];

  const geom = entity?.geometry || {};
  const geomRows = [];

  if(entity&&isMeshEntity(entity)){
    const t=meshTopology(entity),m=meshMetrics(t);
    geomRows.push({label:'Spatial vertices',value:String(m.vertexCount)},{label:'Faces',value:String(m.faceCount)},{label:'Unique edges',value:String(m.edgeCount)},{label:'Surface area',value:m.issues.length?'—':formatNum(m.area)},{label:'Free boundary length',value:formatNum(m.boundaryLength)},{label:'Unique edge length',value:formatNum(m.edgeLength)},{label:'Closed oriented shell',value:m.closed?'Yes':'No'},{label:'Non-manifold edges',value:String(m.nonManifold)},{label:'Orientation conflicts',value:String(m.orientationConflicts)},{label:'Geometry basis',value:m.method});
    if(m.issues.length)geomRows.push({label:'Topology notes',value:m.issues.join('; ')});
  }else switch (type) {
    case 'SOLID':case 'TRACE':case '3DFACE': {
      (geom.points||[]).forEach((p,i)=>geomRows.push({label:'Corner '+(i+1),value:formatPoint(p)}));
      geomRows.push({label:'Surface area',value:formatNum(computeEntityArea(entity))},{label:'Boundary length',value:formatNum(computeEntityLength(entity))});
      if(type==='3DFACE')geomRows.push({label:'Invisible edge mask',value:String(entity?.attributes?.invisibleEdges??0)});
      break;
    }
    case 'RAY':case 'XLINE':{
      geomRows.push({label:'Origin',value:formatPoint(geom.point)},{label:'Direction',value:formatPoint(geom.direction)},{label:'Length',value:'Unbounded (not included in schedule length)'});break;
    }
    case 'LINE': {
      const start = geom.start || renderPrim?.start;
      const end = geom.end || renderPrim?.end;
      geomRows.push({ label: 'Start (X, Y, Z)', value: formatPoint(start), editable: Boolean(entity && start), field: 'start', type: 'point2', rawPoint: start });
      geomRows.push({ label: 'End (X, Y, Z)', value: formatPoint(end), editable: Boolean(entity && end), field: 'end', type: 'point2', rawPoint: end });
      const len = computeEntityLength(entity);
      geomRows.push({ label: 'Length', value: formatNum(len) });
      if (start && end) {
        const dx = (end.x || 0) - (start.x || 0);
        const dy = (end.y || 0) - (start.y || 0);
        const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
        geomRows.push({ label: 'Angle', value: `${formatNum(angleDeg, 2)}°` });
      }
      break;
    }

    case 'CIRCLE': {
      const center = geom.center || renderPrim?.center;
      const radius = geom.radius ?? renderPrim?.radius;
      geomRows.push({ label: 'Center (X, Y, Z)', value: formatPoint(center), editable: Boolean(entity && center), field: 'center', type: 'point2', rawPoint: center });
      geomRows.push({ label: 'Radius', value: formatNum(radius), editable: true, field: 'radius', type: 'number', min: 0.001, rawValue: Number(radius) });
      if (radius != null) {
        geomRows.push({ label: 'Diameter', value: formatNum(radius * 2) });
        geomRows.push({ label: 'Circumference', value: formatNum(2 * Math.PI * radius) });
        geomRows.push({ label: 'Area', value: formatNum(Math.PI * radius * radius) });
      }
      break;
    }

    case 'ARC': {
      const center = geom.center || renderPrim?.center;
      const radius = geom.radius ?? renderPrim?.radius;
      const startAngle = geom.startAngle ?? renderPrim?.startAngle;
      const endAngle = geom.endAngle ?? renderPrim?.endAngle;
      geomRows.push({ label: 'Center (X, Y, Z)', value: formatPoint(center), editable: Boolean(entity && center), field: 'center', type: 'point2', rawPoint: center });
      geomRows.push({ label: 'Radius', value: formatNum(radius), editable: Boolean(entity), field: 'radius', type: 'number', min: 0.001, rawValue: Number(radius) });
      geomRows.push({ label: 'Start Angle', value: `${formatNum(startAngle, 2)}°`, editable: Boolean(entity), field: 'startAngle', type: 'number', rawValue: Number(startAngle ?? 0) });
      geomRows.push({ label: 'End Angle', value: `${formatNum(endAngle, 2)}°`, editable: Boolean(entity), field: 'endAngle', type: 'number', rawValue: Number(endAngle ?? 360) });
      const arcLen = computeEntityLength(entity);
      if (arcLen > 0) {
        geomRows.push({ label: 'Arc Length', value: formatNum(arcLen) });
      }
      break;
    }

    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const vertices = Array.isArray(geom.vertices) ? geom.vertices : [];
      geomRows.push({ label: 'Closed', value: geom.closed ? 'Yes' : 'No', editable: Boolean(entity), field: 'closed', type: 'boolean-select', rawValue: Boolean(geom.closed) });
      geomRows.push({ label: 'Vertices', value: String(vertices.length) });
      const polyLen = computeEntityLength(entity);
      if (polyLen > 0) geomRows.push({ label: 'Total Length', value: formatNum(polyLen) });
      const polyArea = computeEntityArea(entity);
      if (polyArea > 0) geomRows.push({ label: 'Area', value: formatNum(polyArea) });
      geomRows.push({ label: 'Elevation', value: formatNum(geom.elevation ?? 0), editable: Boolean(entity), field: 'elevation', type: 'number', rawValue: Number(geom.elevation ?? 0) });
      break;
    }

    case 'TEXT':
    case 'MTEXT': {
      const rawText = String(entity?.attributes?.text ?? renderPrim?.rawText ?? renderPrim?.text ?? '');
      const split = type === 'MTEXT' ? splitMTextFontAndData(rawText) : { data: rawText, envelope: null, raw: rawText };
      const pos = geom.insertionPoint || geom.position || renderPrim?.position;
      const height = entity?.attributes?.height ?? geom.height ?? renderPrim?.height;
      const rawRot = entity?.attributes?.rotation ?? geom.rotation ?? renderPrim?.rotation ?? 0;
      const rotDeg = type === 'MTEXT' ? (Number(rawRot) * 180) / Math.PI : Number(rawRot);
      const env = split.envelope || {};
      const styleNames = ((cadDoc?.tables?.textStyles || cadDoc?.tables?.styles)?.orderedRecords || []).map((r) => r.name).filter(Boolean);
      geomRows.push({ label: 'Text Content', value: split.data || '—', highlight: true, editable: true, field: 'text', type: 'text', rawValue: split.data });
      geomRows.push({ label: 'Text Style', value: entity?.attributes?.styleName || 'STANDARD', editable: Boolean(entity), field: 'styleName', type: 'style-select', options: styleNames, rawValue: entity?.attributes?.styleName || 'STANDARD' });
      if (type === 'MTEXT') {
        geomRows.push({ label: 'Font Family', value: env.font || '—', editable: Boolean(entity), field: 'mtextFont', type: 'mtext-format-text', rawValue: env.font || '' });
        geomRows.push({ label: 'Bold', value: env.bold ? 'Yes' : 'No', editable: Boolean(entity), field: 'mtextBold', type: 'mtext-format-bool', rawValue: Boolean(env.bold) });
        geomRows.push({ label: 'Italic', value: env.italic ? 'Yes' : 'No', editable: Boolean(entity), field: 'mtextItalic', type: 'mtext-format-bool', rawValue: Boolean(env.italic) });
        geomRows.push({ label: 'Underline', value: env.underline ? 'Yes' : 'No', editable: Boolean(entity), field: 'mtextUnderline', type: 'mtext-format-bool', rawValue: Boolean(env.underline) });
        geomRows.push({ label: 'Tracking', value: env.tracking != null ? formatNum(env.tracking, 2) : '—', editable: Boolean(entity), field: 'mtextTracking', type: 'mtext-format-num', min: 0.1, rawValue: env.tracking ?? '' });
        geomRows.push({ label: 'Oblique (°)', value: env.oblique != null ? formatNum(env.oblique, 2) : '—', editable: Boolean(entity), field: 'mtextOblique', type: 'mtext-format-num', min: -85, max: 85, rawValue: env.oblique ?? '' });
        geomRows.push({ label: 'Inline Format', value: env.cleanPrefix || env.wrappedBraces ? 'Isolated' : 'Plain', editable: Boolean(entity), field: 'mtextStrip', type: 'mtext-strip-btn', rawValue: split.data });
        geomRows.push({ label: 'Raw DXF Text', value: rawText || '—', editable: Boolean(entity), field: 'mtextRaw', type: 'text', rawValue: rawText });
      }
      geomRows.push({ label: 'Position', value: formatPoint(pos) });
      geomRows.push({ label: 'Height', value: formatNum(height), editable: true, field: 'height', type: 'number', min: 0.001, rawValue: Number(height) });
      geomRows.push({ label: 'Rotation', value: `${formatNum(rotDeg, 2)}°`, editable: Boolean(entity), field: 'rotation', type: 'number', rawValue: rotDeg, isMTextRad: type === 'MTEXT' });
      break;
    }

    case 'DIMENSION': {
      const dp = geom.defPoints || {};
      const rawText = entity?.attributes?.text ?? renderPrim?.text ?? '';
      const dimText = rawText || '<auto>';
      const dimType = (entity?.attributes?.dimType ?? 0) & 7;
      const typeLabel = dimType === 1 ? 'Aligned' : dimType === 4 ? 'Radius' : 'Linear';
      geomRows.push({ label: 'Measurement', value: dimText, highlight: true, editable: Boolean(entity), field: 'text', type: 'text', rawValue: String(rawText) });
      geomRows.push({ label: 'Dim Type', value: typeLabel });
      if (dp.p13) geomRows.push({ label: 'Origin 1', value: formatPoint(dp.p13) });
      if (dp.p14) geomRows.push({ label: 'Origin 2', value: formatPoint(dp.p14) });
      if (dp.p10) geomRows.push({ label: 'Dim Line Pt', value: formatPoint(dp.p10) });
      break;
    }

    case 'ELLIPSE': {
      const center = geom.center || renderPrim?.center;
      const majorAxis = geom.majorAxis || renderPrim?.majorAxis || { x: 1, y: 0, z: 0 };
      const majorRadius = Math.hypot(majorAxis.x||0,majorAxis.y||0,majorAxis.z||0);
      const majorAngleDeg = (Math.atan2(majorAxis.y || 0, majorAxis.x ?? 1) * 180) / Math.PI;
      const ratio = geom.ratio ?? renderPrim?.sourceRatio ?? 1;
      const startParam = geom.startParam ?? renderPrim?.startParam ?? 0;
      const endParam = geom.endParam ?? renderPrim?.endParam ?? (Math.PI * 2);
      geomRows.push({ label: 'Center (X, Y, Z)', value: formatPoint(center), editable: Boolean(entity && center), field: 'center', type: 'point2', rawPoint: center });
      geomRows.push({ label: 'Major Radius', value: formatNum(majorRadius), editable: Boolean(entity), field: 'majorRadius', type: 'number', min: 0.001, rawValue: majorRadius });
      geomRows.push({ label: 'Major Angle', value: `${formatNum(majorAngleDeg, 2)}°`, editable: Boolean(entity), field: 'rotation', type: 'number', rawValue: majorAngleDeg });
      geomRows.push({ label: 'Axis Ratio', value: formatNum(ratio), editable: Boolean(entity), field: 'ratio', type: 'number', min: 0.01, max: 1, rawValue: Number(ratio) });
      geomRows.push({ label: 'Start Param', value: formatNum(startParam), editable: Boolean(entity), field: 'startParam', type: 'number', rawValue: Number(startParam) });
      geomRows.push({ label: 'End Param', value: formatNum(endParam), editable: Boolean(entity), field: 'endParam', type: 'number', rawValue: Number(endParam) });
      const perim = computeEntityLength(entity);
      const area = computeEntityArea(entity);
      if (perim > 0) geomRows.push({ label: 'Perimeter', value: formatNum(perim) });
      if (area > 0) geomRows.push({ label: 'Area', value: formatNum(area) });
      break;
    }

    case 'SPLINE': {
      const cps = Array.isArray(geom.controlPoints) ? geom.controlPoints : (renderPrim?.controlPoints || []);
      const isClosed = Boolean(entity ? (entity.attributes?.flags & 1) : renderPrim?.closed);
      const degree = geom.degree ?? renderPrim?.degree ?? 3;
      geomRows.push({ label: 'Degree', value: String(degree) });
      geomRows.push({ label: 'Closed', value: isClosed ? 'Yes' : 'No', editable: Boolean(entity), field: 'closed', type: 'boolean-select', rawValue: isClosed });
      geomRows.push({ label: 'Control Points', value: String(cps.length) });
      const len = computeEntityLength(entity);
      if (len > 0) geomRows.push({ label: 'Approx Length', value: formatNum(len) });
      break;
    }

    case 'LEADER': {
      const verts = Array.isArray(geom.vertices) ? geom.vertices : (renderPrim?.vertices || []);
      const tip = verts[0];
      const landing = verts[verts.length - 1];
      if (tip) geomRows.push({ label: 'Tip (X, Y, Z)', value: formatPoint(tip), editable: Boolean(entity), field: 'start', type: 'point2', rawPoint: tip });
      if (landing) geomRows.push({ label: 'Landing (X, Y, Z)', value: formatPoint(landing), editable: Boolean(entity), field: 'end', type: 'point2', rawPoint: landing });
      geomRows.push({ label: 'Vertices', value: String(verts.length) });
      const len = computeEntityLength(entity);
      if (len > 0) geomRows.push({ label: 'Total Length', value: formatNum(len) });
      break;
    }

    case 'HATCH': {
      const attrs = entity?.attributes || {};
      const patternName = String(attrs.patternName || renderPrim?.pattern || 'SOLID');
      const isSolid = Boolean(attrs.isSolid ?? renderPrim?.isSolid);
      const angle = attrs.angle ?? renderPrim?.angle ?? 0;
      const scale = attrs.scale ?? renderPrim?.scale ?? 1;
      const boundaries = Array.isArray(geom.boundaries) ? geom.boundaries : (renderPrim?.boundaries || []);
      geomRows.push({
        label: 'Pattern',
        value: patternName,
        editable: Boolean(entity),
        field: 'patternName',
        type: 'geometry-select',
        options: ['SOLID', 'ANSI31', 'ANSI32', 'ANSI37', 'NET'],
        rawValue: patternName,
      });
      geomRows.push({ label: 'Solid Fill', value: isSolid ? 'Yes' : 'No', editable: Boolean(entity), field: 'isSolid', type: 'boolean-select', rawValue: isSolid });
      geomRows.push({ label: 'Angle', value: `${formatNum(angle, 2)}°`, editable: Boolean(entity), field: 'angle', type: 'number', rawValue: Number(angle) });
      geomRows.push({ label: 'Scale', value: formatNum(scale), editable: Boolean(entity), field: 'hatchScale', type: 'number', min: 0.01, rawValue: Number(scale) });
      geomRows.push({ label: 'Boundary Loops', value: String(boundaries.length) });
      const perim = computeEntityLength(entity);
      const area = computeEntityArea(entity);
      if (perim > 0) geomRows.push({ label: 'Perimeter', value: formatNum(perim) });
      if (area > 0) geomRows.push({ label: 'Area', value: formatNum(area) });
      break;
    }

    case 'INSERT': {
      const blockName = entity?.attributes?.blockName || '—';
      const pos = geom.insertionPoint || geom.position || renderPrim?.position;
      geomRows.push({ label: 'Block Name', value: blockName, highlight: true });
      geomRows.push({ label: 'Insertion Point', value: formatPoint(pos), editable: Boolean(entity && pos), field: 'insertionPoint', type: 'point2', rawPoint: pos });
      if (geom.scale) {
        geomRows.push({ label: 'Scale', value: `${formatNum(geom.scale.x)}, ${formatNum(geom.scale.y)}, ${formatNum(geom.scale.z)}` });
      }
      geomRows.push({ label: 'Rotation', value: `${formatNum(geom.rotation ?? 0, 2)}°`, editable: Boolean(entity), field: 'rotation', type: 'number', rawValue: Number(geom.rotation ?? 0) });
      break;
    }

    default: {
      if (renderPrim?.points?.length) {
        geomRows.push({ label: 'Point Count', value: String(renderPrim.points.length) });
      }
      break;
    }
  }

  if (geomRows.length > 0) {
    sections.push({ title: 'Geometry', rows: geomRows });
  }

  return sections;
}

export function formatCadMultiEntitySections(entities = [], cadDoc = null) {
  const list = Array.isArray(entities) ? entities.filter(Boolean) : [];
  if (!list.length) return [];

  // 1. Type counts
  const typeCounts = new Map();
  let totalLength = 0;
  let totalArea = 0;
  const layers = new Set();
  const colors = new Set();
  const lineTypes = new Set();

  for (const ent of list) {
    const t = String(ent.type || 'UNKNOWN').toUpperCase();
    typeCounts.set(t, (typeCounts.get(t) || 0) + 1);

    const layer = ent.layerId || ent.layer || '0';
    layers.add(layer);
    colors.add(ent.style?.colorIndex ?? 256);
    lineTypes.add(String(ent.style?.lineType || 'BYLAYER').toUpperCase());

    totalLength += computeEntityLength(ent);
    totalArea += computeEntityArea(ent);
  }

  const breakdown = Array.from(typeCounts.entries())
    .map(([type, count]) => `${type} (${count})`)
    .join(', ');

  const commonLayer = layers.size === 1 ? Array.from(layers)[0] : '*VARIES*';
  const commonColor = colors.size === 1 ? Array.from(colors)[0] : '*VARIES*';
  const commonLineType = lineTypes.size === 1 ? Array.from(lineTypes)[0] : '*VARIES*';

  const summaryRows = [
    { label: 'Total Entities', value: String(list.length), highlight: true },
    { label: 'Type Breakdown', value: breakdown },
    { label: 'Layer', value: commonLayer, editable: true, field: 'batch-layer', type: 'select' },
    { label: 'Color', value: String(commonColor), editable: true, field: 'batch-color', type: 'color-select', rawValue: commonColor === '*VARIES*' ? '' : commonColor },
    { label: 'Linetype', value: String(commonLineType), editable: true, field: 'batch-lineType', type: 'linetype-select', rawValue: commonLineType === '*VARIES*' ? '' : commonLineType },
  ];

  const sections = [
    { title: 'Selection Summary', rows: summaryRows },
  ];

  const measureRows = [];
  if (totalLength > 0) {
    measureRows.push({ label: 'Total Length', value: `${formatNum(totalLength)} ${nativeMeasurementUnits(cadDoc).unit}` });
  }
  if (totalArea > 0) {
    measureRows.push({ label: 'Total Area', value: `${formatNum(totalArea)} ${nativeMeasurementUnits(cadDoc).unit}²` });
  }

  if (measureRows.length > 0) {
    sections.push({ title: 'Cumulative Measurements', rows: measureRows });
  }

  return sections;
}
