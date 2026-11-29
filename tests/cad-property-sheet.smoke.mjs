/**
 * tests/cad-property-sheet.smoke.mjs
 *
 * Smoke test for Mini-Phase 3:
 * 1. Single-entity property formatting & editable annotations in CadInspectorAdapter.
 * 2. Two-way layer modification via ChangeLayerCommand with session undo/redo.
 * 3. Multi-entity aggregation (type count breakdown, cumulative length and area).
 * 4. Property export to CSV and JSON via CadPropertyExporter.
 * 5. Batch layer modification on multiple entities with undo/redo rollback.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import {
  formatCadInspectorSections,
  formatCadMultiEntitySections,
  computeEntityLength,
  computeEntityArea,
} from '../js/ui/cad/cad-inspector-adapter.js';
import {
  buildEntityPropertyRecord,
  entitiesToCsvString,
  entitiesToJsonString,
} from '../js/ui/cad/cad-property-exporter.js';
import {
  ChangeLayerCommand,
  EditTextCommand,
} from '../core/commands/cad/index.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve(__dirname, '../test/benchmark-piping-rack.dxf');

test('Mini-Phase 3: Single-entity property formatting & editable annotations', (t) => {
  const line = new DxfEntity({
    id: 'test:line-1',
    type: 'LINE',
    layerId: 'EQUIPMENT',
    geometry: {
      start: { x: 0, y: 0, z: 0 },
      end: { x: 300, y: 400, z: 0 },
    },
  });

  const sections = formatCadInspectorSections(line);
  assert.ok(Array.isArray(sections), 'Sections must be an array');
  assert.ok(sections.length >= 2, 'Must have at least CAD Entity and Geometry sections');

  const cadEntitySection = sections.find((s) => s.title === 'CAD Entity');
  assert.ok(cadEntitySection, 'Must have CAD Entity section');

  const layerRow = cadEntitySection.rows.find((r) => r.label === 'Layer');
  assert.ok(layerRow, 'CAD Entity section must have Layer row');
  assert.equal(layerRow.value, 'EQUIPMENT');
  assert.equal(layerRow.editable, true, 'Layer row must be annotated as editable');
  assert.equal(layerRow.field, 'layer');
  assert.equal(layerRow.type, 'select');

  const geometry = sections.find((s) => s.title === 'Geometry');
  assert.ok(geometry, 'Must have Geometry section');

  const lengthRow = geometry.rows.find((r) => r.label === 'Length');
  assert.ok(lengthRow, 'Geometry section must have Length row');
  assert.equal(lengthRow.value, '500.000');

  // Test Circle
  const circle = new DxfEntity({
    id: 'test:circle-1',
    type: 'CIRCLE',
    layerId: 'PIPING',
    geometry: {
      center: { x: 50, y: 50, z: 0 },
      radius: 25,
    },
  });

  const circleSections = formatCadInspectorSections(circle);
  const circleGeom = circleSections.find((s) => s.title === 'Geometry');
  const radiusRow = circleGeom.rows.find((r) => r.label === 'Radius');
  assert.ok(radiusRow, 'Circle must have Radius row');
  assert.equal(radiusRow.value, '25.000');
  assert.equal(radiusRow.editable, true);
  assert.equal(radiusRow.field, 'radius');

  // Test Text
  const text = new DxfEntity({
    id: 'test:text-1',
    type: 'TEXT',
    layerId: 'ANNOTATIONS',
    geometry: {
      position: { x: 10, y: 20, z: 0 },
      height: 5,
    },
    attributes: {
      text: 'PUMP-101',
    },
  });

  const textSections = formatCadInspectorSections(text);
  const textGeom = textSections.find((s) => s.title === 'Geometry');
  assert.ok(textGeom, 'Text entity must have Geometry section');
  const contentRow = textGeom.rows.find((r) => r.label === 'Text Content');
  assert.ok(contentRow, 'Text entity must have Text Content row');
  assert.equal(contentRow.value, 'PUMP-101');
  assert.equal(contentRow.editable, true);
  assert.equal(contentRow.field, 'text');
});

test('Mini-Phase 3: Two-way ChangeLayerCommand execution, undo, and redo via CadDocumentSession', (t) => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const line = cadDoc.entities.find((e) => e.type === 'LINE');
  assert.ok(line, 'Benchmark must contain a LINE');
  const originalLayer = line.layerId || line.layer || '0';

  const allLayers = cadDoc.getAllLayers().map((l) => l.name);
  assert.ok(allLayers.length > 0, 'Benchmark must have layers');
  const targetLayer = allLayers.find((l) => l !== originalLayer) || '0';

  // 1. Execute ChangeLayerCommand
  const cmd = new ChangeLayerCommand([line.id], targetLayer);
  const { changeSet } = session.executeCommand(cmd);

  assert.ok(changeSet, 'Command execution must return changeSet');
  assert.equal(line.layerId, targetLayer, 'Entity layerId must be updated to targetLayer');
  assert.equal(session.commandHistory.canUndo, true, 'CommandHistory must be undoable');

  // Verify render model primitive reflected the change
  const prim = session.getRenderPrimitive(line.id);
  assert.ok(prim, 'Render primitive must exist');
  assert.equal(prim.layer || prim.layerId, targetLayer, 'Render primitive layer must reflect targetLayer');

  // 2. Undo
  session.undo();
  assert.equal(line.layerId, originalLayer, 'Undo must restore original entity layer');
  const primUndo = session.getRenderPrimitive(line.id);
  assert.equal(primUndo.layer || primUndo.layerId, originalLayer, 'Undo must restore render primitive layer');

  // 3. Redo
  session.redo();
  assert.equal(line.layerId, targetLayer, 'Redo must reapply modified layer');
  const primRedo = session.getRenderPrimitive(line.id);
  assert.equal(primRedo.layer || primRedo.layerId, targetLayer, 'Redo must reapply render primitive layer');
});

test('Mini-Phase 3: Multi-entity aggregation and cumulative measurements', (t) => {
  const line1 = new DxfEntity({
    id: 'ent:1',
    type: 'LINE',
    layerId: 'STRUCTURAL',
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 0, z: 0 } },
  });
  const line2 = new DxfEntity({
    id: 'ent:2',
    type: 'LINE',
    layerId: 'STRUCTURAL',
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 0, y: 50, z: 0 } },
  });
  const circle = new DxfEntity({
    id: 'ent:3',
    type: 'CIRCLE',
    layerId: 'PIPING',
    geometry: { center: { x: 200, y: 200, z: 0 }, radius: 10 },
  });

  const len1 = computeEntityLength(line1);
  const len2 = computeEntityLength(line2);
  const lenCircle = computeEntityLength(circle);
  const areaCircle = computeEntityArea(circle);

  assert.equal(len1, 100);
  assert.equal(len2, 50);
  assert.ok(Math.abs(lenCircle - (2 * Math.PI * 10)) < 1e-6);
  assert.ok(Math.abs(areaCircle - (Math.PI * 100)) < 1e-6);

  const sections = formatCadMultiEntitySections([line1, line2, circle]);
  assert.ok(Array.isArray(sections));

  const summary = sections.find((s) => s.title === 'Selection Summary');
  assert.ok(summary, 'Must contain Selection Summary section');

  const totalRow = summary.rows.find((r) => r.label === 'Total Entities');
  assert.equal(totalRow.value, '3');

  const typeRow = summary.rows.find((r) => r.label === 'Type Breakdown');
  assert.ok(typeRow.value.includes('LINE (2)'));
  assert.ok(typeRow.value.includes('CIRCLE (1)'));

  const layerRow = summary.rows.find((r) => r.label === 'Layer');
  assert.equal(layerRow.value, '*VARIES*', 'Mixed layers should display *VARIES*');

  const measurements = sections.find((s) => s.title === 'Cumulative Measurements');
  assert.ok(measurements, 'Must contain Cumulative Measurements section');

  const totalLenRow = measurements.rows.find((r) => r.label === 'Total Length');
  const expectedTotalLen = 100 + 50 + (2 * Math.PI * 10);
  assert.ok(totalLenRow.value.includes(expectedTotalLen.toFixed(3)));

  const totalAreaRow = measurements.rows.find((r) => r.label === 'Total Area');
  assert.ok(totalAreaRow.value.includes((Math.PI * 100).toFixed(3)));
});

test('Mini-Phase 3: Tabular property exporter (Records, CSV, JSON)', (t) => {
  const line = new DxfEntity({
    id: 'dxf:entity:line-test:handle:1A2',
    handle: '1A2',
    type: 'LINE',
    layerId: 'PROCESS_LINE',
    geometry: {
      start: { x: 10, y: 20, z: 0 },
      end: { x: 110, y: 20, z: 0 },
    },
  });

  const record = buildEntityPropertyRecord(line);
  assert.equal(record.handle, '1A2');
  assert.equal(record.type, 'LINE');
  assert.equal(record.layer, 'PROCESS_LINE');
  assert.equal(record.startX, '10.000');
  assert.equal(record.startY, '20.000');
  assert.equal(record.endX, '110.000');
  assert.equal(record.endY, '20.000');
  assert.equal(record.length, '100.000');

  // CSV export
  const csv = entitiesToCsvString([line]);
  assert.ok(typeof csv === 'string');
  const lines = csv.trim().split('\r\n').filter(Boolean);
  assert.equal(lines.length, 2, 'CSV must have header + 1 row');
  assert.ok(lines[0].startsWith('Handle,Type,Layer,Color'));
  assert.ok(lines[1].includes('1A2,LINE,PROCESS_LINE'));
  assert.ok(lines[1].includes('100.000'));

  // JSON export
  const jsonStr = entitiesToJsonString([line]);
  const parsed = JSON.parse(jsonStr);
  assert.equal(parsed.count, 1);
  assert.ok(Array.isArray(parsed.entities));
  assert.equal(parsed.entities[0].handle, '1A2');
  assert.equal(parsed.entities[0].type, 'LINE');
  assert.equal(parsed.entities[0].length, '100.000');
});

test('Mini-Phase 3: Batch layer modification on multiple entities with rollback', (t) => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const lines = cadDoc.entities.filter((e) => e.type === 'LINE').slice(0, 5);
  assert.equal(lines.length, 5, 'Must have at least 5 lines');

  const originalLayers = lines.map((l) => l.layerId || l.layer || '0');
  const allLayers = cadDoc.getAllLayers().map((l) => l.name);
  const targetLayer = allLayers.find((l) => !originalLayers.includes(l)) || allLayers[allLayers.length - 1];

  // Execute batch layer change
  const cmd = new ChangeLayerCommand(lines.map((l) => l.id), targetLayer);
  session.executeCommand(cmd);

  for (const l of lines) {
    assert.equal(l.layerId, targetLayer, `Entity ${l.id} layer must be ${targetLayer}`);
  }

  // Undo batch change
  session.undo();

  for (let i = 0; i < lines.length; i++) {
    assert.equal(lines[i].layerId, originalLayers[i], `Entity ${lines[i].id} must restore layer ${originalLayers[i]}`);
  }
});
