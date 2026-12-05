import { nativeMeasurementUnits } from '../../../formats/dxf/dxf-units.js';
import { computeEntityAreaAndPerimeter } from '../../../core/geometry/cad-area-math.js';
/**
 * js/ui/cad/cad-property-exporter.js
 *
 * Generates structured tabular data from CAD entities and provides
 * one-click exports to CSV, JSON, and system clipboard.
 */

import { computeEntityLength, computeEntityArea } from './cad-inspector-adapter.js';

function escCsv(val) {
  if (val == null) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

function roundNum(n, decimals = 3) {
  if (n == null || !Number.isFinite(Number(n))) return '';
  return Number(n).toFixed(decimals);
}

export function buildEntityPropertyRecord(entity, cadDoc = null) {
  if (!entity || entity.state?.deleted) return null;
  const g = entity.geometry || {};
  const a = entity.attributes || {};
  const s = entity.style || {};

  const handle = entity.handle || (entity.id ? String(entity.id).replace(/^.*:handle:/, '') : '—');
  const type = String(entity.type || 'UNKNOWN').toUpperCase();
  const layer = entity.layerId || entity.layer || '0';
  const color = s.colorIndex != null ? String(s.colorIndex) : (s.colorMode || 'BYLAYER');

  const metrics = computeEntityAreaAndPerimeter(entity);
  const length = computeEntityLength(entity,metrics);
  const area = computeEntityArea(entity,metrics);

  const verts = Array.isArray(g.vertices) ? g.vertices : [];
  const startPt = g.start || ((type === 'LEADER' || type === 'LWPOLYLINE' || type === 'POLYLINE') && verts.length ? verts[0] : null) || g.insertionPoint || g.point || null;
  const endPt = g.end || ((type === 'LEADER' || type === 'LWPOLYLINE' || type === 'POLYLINE') && verts.length >= 2 ? verts[verts.length - 1] : null);
  const majorRadius = type === 'ELLIPSE' && g.majorAxis
    ? Math.hypot(g.majorAxis.x??0,g.majorAxis.y??0,g.majorAxis.z??0)
    : null;
  const radiusVal = g.radius ?? majorRadius;
  const angleVal = type === 'LINE' && g.start && g.end
    ? (Math.atan2((g.end.y || 0) - (g.start.y || 0), (g.end.x || 0) - (g.start.x || 0)) * 180) / Math.PI
    : type === 'ELLIPSE' && g.majorAxis
      ? (Math.atan2(g.majorAxis.y || 0, g.majorAxis.x ?? 1) * 180) / Math.PI
      : type === 'HATCH'
        ? (a.angle ?? null)
        : type === 'INSERT'
          ? (g.rotation ?? null)
          : type === 'ARC'
            ? (g.startAngle ?? null)
            : null;
  const scaleVal = type === 'HATCH'
    ? roundNum(a.scale, 3)
    : type === 'ELLIPSE'
      ? roundNum(g.ratio, 3)
      : type === 'INSERT' && g.scale
        ? roundNum(g.scale.x ?? 1, 3)
        : '';
  const patternOrBlock = type === 'HATCH'
    ? String(a.patternName || (a.isSolid ? 'SOLID' : 'ANSI31'))
    : type === 'INSERT'
      ? String(a.blockName || '')
      : type === 'DIMENSION'
        ? `DIM_${(a.dimType ?? 0) & 7}`
        : '';

  return {
    handle,
    type,
    layer,
    color,
    startX: roundNum(startPt?.x),
    startY: roundNum(startPt?.y),
    startZ: roundNum(startPt?.z),
    endX: roundNum(endPt?.x),
    endY: roundNum(endPt?.y),
    endZ: roundNum(endPt?.z),
    centerX: roundNum(g.center?.x),
    centerY: roundNum(g.center?.y),
    radius: roundNum(radiusVal),
    length: length > 0 ? roundNum(length) : '',
    area: area > 0 ? roundNum(area) : '',
    text: a.text || a.rawText || '',
    patternOrBlock,
    angle: roundNum(angleVal, 2),
    scale: scaleVal,
    centerZ:roundNum(g.center?.z),unit:nativeMeasurementUnits(cadDoc).unit,
    measurementMethod:type==='SPLINE'?(metrics?.method||'unavailable'):'',
  };
}

export function buildScheduleSummary(entities = [], cadDoc = null) {
  const list = Array.isArray(entities) ? entities.filter((e) => e && !e.state?.deleted) : [];
  const byType = {};
  const byLayer = {};
  let totalLength=0,totalArea=0;
  const {unit,mmPerUnit}=nativeMeasurementUnits(cadDoc);

  for (const ent of list) {
    const type = String(ent.type || 'UNKNOWN').toUpperCase();
    const layer = ent.layerId || ent.layer || '0';
    byType[type] = (byType[type] || 0) + 1;
    byLayer[layer] = (byLayer[layer] || 0) + 1;
    const metrics=computeEntityAreaAndPerimeter(ent);
    totalLength += computeEntityLength(ent,metrics);
    totalArea += computeEntityArea(ent,metrics);
  }

  return {
    totalEntities: list.length,
    unit,totalLength,totalArea,
    totalLengthMm:mmPerUnit==null?null:totalLength*mmPerUnit,
    totalAreaMm2:mmPerUnit==null?null:totalArea*mmPerUnit**2,
    byType,
    byLayer,
  };
}

export function entitiesToCsvString(entities = [], cadDoc = null) {
  const list = Array.isArray(entities) ? entities.filter((e) => e && !e.state?.deleted) : [];
  const headers = [
    'Handle', 'Type', 'Layer', 'Color',
    'Start_X', 'Start_Y', 'Start_Z',
    'End_X', 'End_Y', 'End_Z',
    'Center_X', 'Center_Y', 'Radius',
    'Length', 'Area', 'Text',
    'Pattern_Or_Block', 'Angle', 'Scale', 'Center_Z', 'Drawing_Unit', 'Measurement_Method',
  ];

  const rows = [headers.join(',')];
  for (const ent of list) {
    const rec = buildEntityPropertyRecord(ent,cadDoc);
    if (!rec) continue;
    const values = [
      escCsv(rec.handle),
      escCsv(rec.type),
      escCsv(rec.layer),
      escCsv(rec.color),
      escCsv(rec.startX),
      escCsv(rec.startY),
      escCsv(rec.startZ),
      escCsv(rec.endX),
      escCsv(rec.endY),
      escCsv(rec.endZ),
      escCsv(rec.centerX),
      escCsv(rec.centerY),
      escCsv(rec.radius),
      escCsv(rec.length),
      escCsv(rec.area),
      escCsv(rec.text),
      escCsv(rec.patternOrBlock),
      escCsv(rec.angle),
      escCsv(rec.scale),escCsv(rec.centerZ),escCsv(rec.unit),escCsv(rec.measurementMethod),
    ];
    rows.push(values.join(','));
  }

  return rows.join('\r\n');
}

export function entitiesToJsonString(entities = [], cadDoc = null) {
  const list = Array.isArray(entities) ? entities.filter((e) => e && !e.state?.deleted) : [];
  const records = list.map(ent=>buildEntityPropertyRecord(ent,cadDoc)).filter(Boolean);
  const summary = buildScheduleSummary(list,cadDoc);
  return JSON.stringify({ count: records.length, exportedAt: new Date().toISOString(), summary, entities: records }, null, 2);
}

export function downloadBlob(content, filename, mimeType = 'text/plain') {
  if (typeof document === 'undefined' || !document.body || typeof Blob === 'undefined' || typeof URL?.createObjectURL !== 'function') {
    return false;
  }
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
    return true;
  } catch (err) {
    console.error('Failed to trigger file download:', err);
    return false;
  }
}

export function exportToCsv(entities, filename = 'cad-properties.csv', cadDoc = null) {
  const csv = entitiesToCsvString(entities,cadDoc);
  downloadBlob(csv, filename, 'text/csv;charset=utf-8;');
  return csv;
}

export function exportToJson(entities, filename = 'cad-properties.json', cadDoc = null) {
  const json = entitiesToJsonString(entities,cadDoc);
  downloadBlob(json, filename, 'application/json');
  return json;
}

export async function copyTableToClipboard(entities, cadDoc = null) {
  const list = Array.isArray(entities) ? entities.filter(Boolean) : [];
  const headers = ['Handle', 'Type', 'Layer', 'Length', 'Radius', 'Area', 'Text', 'Drawing_Unit'];
  const rows = [headers.join('\t')];

  for (const ent of list) {
    const rec = buildEntityPropertyRecord(ent,cadDoc);
    if (!rec) continue;
    rows.push([rec.handle, rec.type, rec.layer, rec.length, rec.radius, rec.area, rec.text, rec.unit].join('\t'));
  }

  const tsv = rows.join('\n');
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(tsv);
  }
  return tsv;
}
