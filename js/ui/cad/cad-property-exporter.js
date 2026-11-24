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

export function buildEntityPropertyRecord(entity) {
  if (!entity) return null;
  const g = entity.geometry || {};
  const a = entity.attributes || {};
  const s = entity.style || {};

  const handle = entity.handle || (entity.id ? String(entity.id).replace(/^.*:handle:/, '') : '—');
  const type = String(entity.type || 'UNKNOWN').toUpperCase();
  const layer = entity.layerId || entity.layer || '0';
  const color = s.colorIndex != null ? String(s.colorIndex) : (s.colorMode || 'BYLAYER');

  const length = computeEntityLength(entity);
  const area = computeEntityArea(entity);

  return {
    handle,
    type,
    layer,
    color,
    startX: roundNum(g.start?.x),
    startY: roundNum(g.start?.y),
    startZ: roundNum(g.start?.z),
    endX: roundNum(g.end?.x),
    endY: roundNum(g.end?.y),
    endZ: roundNum(g.end?.z),
    centerX: roundNum(g.center?.x),
    centerY: roundNum(g.center?.y),
    radius: roundNum(g.radius),
    length: length > 0 ? roundNum(length) : '',
    area: area > 0 ? roundNum(area) : '',
    text: a.text || a.rawText || '',
  };
}

export function entitiesToCsvString(entities = []) {
  const list = Array.isArray(entities) ? entities.filter(Boolean) : [];
  const headers = [
    'Handle', 'Type', 'Layer', 'Color',
    'Start_X', 'Start_Y', 'Start_Z',
    'End_X', 'End_Y', 'End_Z',
    'Center_X', 'Center_Y', 'Radius',
    'Length', 'Area', 'Text',
  ];

  const rows = [headers.join(',')];
  for (const ent of list) {
    const rec = buildEntityPropertyRecord(ent);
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
    ];
    rows.push(values.join(','));
  }

  return rows.join('\r\n');
}

export function entitiesToJsonString(entities = []) {
  const list = Array.isArray(entities) ? entities.filter(Boolean) : [];
  const records = list.map(buildEntityPropertyRecord).filter(Boolean);
  return JSON.stringify({ count: records.length, exportedAt: new Date().toISOString(), entities: records }, null, 2);
}

export function downloadBlob(content, filename, mimeType = 'text/plain') {
  if (typeof document === 'undefined') return false;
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

export function exportToCsv(entities, filename = 'cad-properties.csv') {
  const csv = entitiesToCsvString(entities);
  downloadBlob(csv, filename, 'text/csv;charset=utf-8;');
  return csv;
}

export function exportToJson(entities, filename = 'cad-properties.json') {
  const json = entitiesToJsonString(entities);
  downloadBlob(json, filename, 'application/json');
  return json;
}

export async function copyTableToClipboard(entities) {
  const list = Array.isArray(entities) ? entities.filter(Boolean) : [];
  const headers = ['Handle', 'Type', 'Layer', 'Length', 'Radius', 'Area', 'Text'];
  const rows = [headers.join('\t')];

  for (const ent of list) {
    const rec = buildEntityPropertyRecord(ent);
    if (!rec) continue;
    rows.push([rec.handle, rec.type, rec.layer, rec.length, rec.radius, rec.area, rec.text].join('\t'));
  }

  const tsv = rows.join('\n');
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(tsv);
  }
  return tsv;
}
