/**
 * js/ui/cad/cad-inspector-adapter.js
 *
 * Adapts native DxfEntity and CAD render primitives into structured inspector
 * panel sections for display in the viewer inspector side panel.
 * Supports both single-entity detailed inspection and multi-entity aggregation.
 */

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

export function computeEntityLength(entity) {
  if (!entity || !entity.geometry) return 0;
  const g = entity.geometry;
  const type = String(entity.type || '').toUpperCase();

  switch (type) {
    case 'LINE': {
      if (!g.start || !g.end) return 0;
      const dx = (g.end.x || 0) - (g.start.x || 0);
      const dy = (g.end.y || 0) - (g.start.y || 0);
      const dz = (g.end.z || 0) - (g.start.z || 0);
      return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    case 'CIRCLE': {
      const r = Number(g.radius) || 0;
      return r > 0 ? 2 * Math.PI * r : 0;
    }
    case 'ARC': {
      const r = Number(g.radius) || 0;
      let span = (g.endAngle ?? 360) - (g.startAngle ?? 0);
      if (span < 0) span += 360;
      return r > 0 ? (span * Math.PI / 180) * r : 0;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const v = Array.isArray(g.vertices) ? g.vertices : [];
      if (v.length < 2) return 0;
      let total = 0;
      const count = g.closed ? v.length : v.length - 1;
      for (let i = 0; i < count; i++) {
        const p1 = v[i];
        const p2 = v[(i + 1) % v.length];
        const dx = (p2.x || 0) - (p1.x || 0);
        const dy = (p2.y || 0) - (p1.y || 0);
        total += Math.sqrt(dx * dx + dy * dy);
      }
      return total;
    }
    default:
      return 0;
  }
}

export function computeEntityArea(entity) {
  if (!entity || !entity.geometry) return 0;
  const g = entity.geometry;
  const type = String(entity.type || '').toUpperCase();

  if (type === 'CIRCLE') {
    const r = Number(g.radius) || 0;
    return r > 0 ? Math.PI * r * r : 0;
  }
  if ((type === 'LWPOLYLINE' || type === 'POLYLINE') && g.closed) {
    const v = Array.isArray(g.vertices) ? g.vertices : [];
    if (v.length < 3) return 0;
    let sum = 0;
    for (let i = 0; i < v.length; i++) {
      const j = (i + 1) % v.length;
      sum += (v[i].x || 0) * (v[j].y || 0) - (v[j].x || 0) * (v[i].y || 0);
    }
    return Math.abs(sum) / 2;
  }
  return 0;
}

export function formatCadInspectorSections(entity, renderPrim = null) {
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

  switch (type) {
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
      const text = entity?.attributes?.text || renderPrim?.text || entity?.attributes?.rawText || '—';
      const pos = geom.insertionPoint || geom.position || renderPrim?.position;
      const height = entity?.attributes?.height ?? geom.height ?? renderPrim?.height;
      const rawRot = entity?.attributes?.rotation ?? geom.rotation ?? renderPrim?.rotation ?? 0;
      const rotDeg = type === 'MTEXT' ? (Number(rawRot) * 180) / Math.PI : Number(rawRot);
      geomRows.push({ label: 'Text Content', value: text, highlight: true, editable: true, field: 'text', type: 'text', rawValue: String(entity?.attributes?.text ?? '') });
      geomRows.push({ label: 'Position', value: formatPoint(pos) });
      geomRows.push({ label: 'Height', value: formatNum(height), editable: true, field: 'height', type: 'number', min: 0.001, rawValue: Number(height) });
      geomRows.push({ label: 'Rotation', value: `${formatNum(rotDeg, 2)}°`, editable: Boolean(entity), field: 'rotation', type: 'number', rawValue: rotDeg, isMTextRad: type === 'MTEXT' });
      break;
    }

    case 'DIMENSION': {
      const dp = geom.defPoints || {};
      const dimText = entity?.attributes?.text || renderPrim?.text || '—';
      const dimType = (entity?.attributes?.dimType ?? 0) & 7;
      const typeLabel = dimType === 1 ? 'Aligned' : dimType === 4 ? 'Radius' : 'Linear';
      geomRows.push({ label: 'Measurement', value: dimText, highlight: true });
      geomRows.push({ label: 'Dim Type', value: typeLabel });
      if (dp.p13) geomRows.push({ label: 'Origin 1', value: formatPoint(dp.p13) });
      if (dp.p14) geomRows.push({ label: 'Origin 2', value: formatPoint(dp.p14) });
      if (dp.p10) geomRows.push({ label: 'Dim Line Pt', value: formatPoint(dp.p10) });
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
    measureRows.push({ label: 'Total Length', value: `${formatNum(totalLength)} mm` });
  }
  if (totalArea > 0) {
    measureRows.push({ label: 'Total Area', value: `${formatNum(totalArea)} mm²` });
  }

  if (measureRows.length > 0) {
    sections.push({ title: 'Cumulative Measurements', rows: measureRows });
  }

  return sections;
}
