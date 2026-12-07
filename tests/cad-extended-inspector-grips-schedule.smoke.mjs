/**
 * tests/cad-extended-inspector-grips-schedule.smoke.mjs
 *
 * Smoke tests for Mini-Phase 22 (Extended Inspector, Grips & Schedule Export):
 * 1. EditGeometryCommand (ELLIPSE, SPLINE, LEADER, HATCH), EditTextCommand (DIMENSION override),
 *    and lossless DXF Writer -> Parser roundtrip after mutating native HATCH & LEADER.
 * 2. GripManager + GripEditCommand for ELLIPSE (center, major/minor quadrants), SPLINE (control points),
 *    and LEADER (vertices) with full Undo/Redo.
 * 3. Extended cad-area-math (ELLIPSE Simpson perimeter + pi*a*b area, HATCH outer-minus-hole area,
 *    LEADER length, SPLINE length) & computeEntityLength / computeEntityArea parity.
 * 4. CadInspectorController two-way DOM edits for ELLIPSE, HATCH, LEADER, SPLINE, DIMENSION.
 * 5. Enriched cad-property-exporter CSV/JSON/Summary + CadCommandBar SCHEDULE/EXPORTCSV/EXPORTJSON.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AddEntityCommand,
  EditGeometryCommand,
  EditTextCommand,
} from '../core/commands/cad/index.js';
import { GripManager } from '../core/grips/grip-manager.js';
import { GripRole } from '../core/grips/grip-point.js';
import { computeEntityAreaAndPerimeter } from '../core/geometry/cad-area-math.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';
import { DxfRenderAdapter } from '../formats/dxf/render/dxf-render-adapter.js';
import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import {
  formatCadInspectorSections,
  computeEntityLength,
  computeEntityArea,
} from '../js/ui/cad/cad-inspector-adapter.js';
import { CadInspectorController } from '../js/ui/cad/cad-inspector-controller.js';
import {
  buildEntityPropertyRecord,
  buildScheduleSummary,
  entitiesToCsvString,
  entitiesToJsonString,
} from '../js/ui/cad/cad-property-exporter.js';
import { CadCommandBar } from '../js/ui/cad/cad-command-bar.js';

function createFakeDomEnv() {
  const makeNode = (tag) => {
    const attrs = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      style: {},
      className: '',
      classList: { remove() {}, add() {}, contains: () => false },
      children: [],
      textContent: '',
      value: '',
      type: '',
      selected: false,
      setAttribute(k, v) { attrs.set(k, v); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      addEventListener() {},
      appendChild(child) {
        this.children.push(child);
        if (child.tagName === 'OPTION' && child.selected) {
          this.value = child.value;
        }
        return child;
      },
      set innerHTML(v) { if (v === '') this.children = []; },
    };
    return el;
  };
  const findByField = (node, field) => {
    if (!node) return null;
    if (node.getAttribute?.('data-cad-field') === field) return node;
    for (const c of node.children || []) {
      const hit = findByField(c, field);
      if (hit) return hit;
    }
    return null;
  };
  return { makeNode, findByField };
}

function buildAdvancedEntities(session) {
  const ellipse = new DxfEntity({
    type: 'ELLIPSE',
    layerId: '0',
    geometry: {
      center: { x: 100, y: 50, z: 0 },
      majorAxis: { x: 100, y: 0, z: 0 },
      ratio: 0.5,
      startParam: 0,
      endParam: Math.PI * 2,
    },
    state: { generated: true, modified: true },
  });
  const spline = new DxfEntity({
    type: 'SPLINE',
    layerId: '0',
    geometry: {
      degree: 3,
      knots: [0, 0, 0, 0, 1, 1, 1, 1],
      controlPoints: [
        { x: 0, y: 0, z: 0 },
        { x: 40, y: 80, z: 0 },
        { x: 80, y: 80, z: 0 },
        { x: 120, y: 0, z: 0 },
      ],
      fitPoints: [],
    },
    attributes: { flags: 0 },
    state: { generated: true, modified: true },
  });
  const leader = new DxfEntity({
    type: 'LEADER',
    layerId: '0',
    geometry: {
      vertices: [
        { x: 10, y: 10, z: 0 },
        { x: 40, y: 50, z: 0 },
        { x: 90, y: 50, z: 0 },
      ],
    },
    state: { generated: true, modified: true },
  });
  const hatch = new DxfEntity({
    type: 'HATCH',
    layerId: '0',
    geometry: {
      elevation: 0,
      boundaries: [
        { points: [{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }, { x: 100, y: 100, z: 0 }, { x: 0, y: 100, z: 0 }] },
        { points: [{ x: 30, y: 30, z: 0 }, { x: 70, y: 30, z: 0 }, { x: 70, y: 70, z: 0 }, { x: 30, y: 70, z: 0 }] },
      ],
    },
    attributes: { patternName: 'ANSI31', isSolid: false, scale: 1, angle: 45 },
    state: { generated: true, modified: true },
  });
  const dim = new DxfEntity({
    type: 'DIMENSION',
    layerId: '0',
    geometry: {
      defPoints: {
        p10: { x: 0, y: 30, z: 0 },
        p11: { x: 50, y: 30, z: 0 },
        p13: { x: 0, y: 0, z: 0 },
        p14: { x: 100, y: 0, z: 0 },
      },
    },
    attributes: { blockName: '', dimType: 0, text: '' },
    state: { generated: true, modified: true },
  });

  for (const ent of [ellipse, spline, leader, hatch, dim]) {
    session.executeCommand(new AddEntityCommand(ent));
  }
  return { ellipse, spline, leader, hatch, dim };
}

test('Mini-Phase 22: Area and perimeter math for ELLIPSE, HATCH (with island hole), LEADER & SPLINE', () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('math-22.dxf');
  const { ellipse, spline, leader, hatch } = buildAdvancedEntities(session);

  // Ellipse a=100, b=50
  const eMetrics = computeEntityAreaAndPerimeter(ellipse);
  assert.ok(Math.abs(eMetrics.areaMm2 - Math.PI * 100 * 50) < 1e-4);
  // Ramanujan perimeter approximation
  const a = 100, b = 50;
  const ramanujan = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  assert.ok(Math.abs(eMetrics.perimeterMm - ramanujan) < 0.05);
  assert.ok(Math.abs(computeEntityLength(ellipse) - eMetrics.perimeterMm) < 1e-6);
  assert.ok(Math.abs(computeEntityArea(ellipse) - eMetrics.areaMm2) < 1e-6);

  // Hatch outer 100x100 minus hole 40x40 => 8400 area, perimeter 400+160=560
  const hMetrics = computeEntityAreaAndPerimeter(hatch);
  assert.ok(Math.abs(hMetrics.areaMm2 - 8400) < 1e-6);
  assert.ok(Math.abs(hMetrics.perimeterMm - 560) < 1e-6);
  assert.ok(Math.abs(computeEntityArea(hatch) - 8400) < 1e-6);
  assert.ok(Math.abs(computeEntityLength(hatch) - 560) < 1e-6);

  // Leader 3-4-5 + 50 => 50 + 50 = 100
  assert.ok(Math.abs(computeEntityLength(leader) - 100) < 1e-6);
  assert.equal(computeEntityArea(leader), 0);

  // Spline curved length strictly positive and below control polygon length (hypot(40,80)*2 + 40 = 218.885)
  const spLen = computeEntityLength(spline);
  assert.ok(spLen > 120 && spLen < 220);
});

test('Mini-Phase 22: EditGeometryCommand, EditTextCommand (DIMENSION) & native DXF overlay roundtrip', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('roundtrip-22.dxf');
  const { ellipse, leader, hatch, dim } = buildAdvancedEntities(session);

  // First save creates native DXF bytes with committed handles
  const initialDxf = DxfDocumentWriter.write(doc);

  // Re-parse as a native source document so source spans exist
  const nativeSession = createCadDocumentSession();
  nativeSession.loadDxf(initialDxf, 'roundtrip-22.dxf');

  const nHatch = nativeSession.document.entities.find((e) => e.type === 'HATCH');
  const nLeader = nativeSession.document.entities.find((e) => e.type === 'LEADER');
  const nEllipse = nativeSession.document.entities.find((e) => e.type === 'ELLIPSE');
  const nDim = nativeSession.document.entities.find((e) => e.type === 'DIMENSION');

  nativeSession.executeCommand(new EditGeometryCommand(nHatch.id, { patternName: 'ANSI37', angle: 90, hatchScale: 2.5 }));
  assert.equal(nHatch.attributes.patternName, 'ANSI37');
  assert.equal(nHatch.attributes.angle, 90);
  assert.equal(nHatch.attributes.scale, 2.5);

  nativeSession.executeCommand(new EditGeometryCommand(nLeader.id, { end: { x: 150, y: 75 } }));
  assert.equal(nLeader.geometry.vertices.at(-1).x, 150);

  nativeSession.executeCommand(new EditGeometryCommand(nEllipse.id, { majorRadius: 150, ratio: 0.4, rotation: 30 }));
  assert.ok(Math.abs(Math.hypot(nEllipse.geometry.majorAxis.x, nEllipse.geometry.majorAxis.y) - 150) < 1e-6);
  assert.equal(nEllipse.geometry.ratio, 0.4);

  nDim.attributes.blockName = ''; // simulate override on dimension text
  nativeSession.executeCommand(new EditTextCommand(nDim.id, { text: '100 REF' }));
  assert.equal(nDim.attributes.text, '100 REF');

  // Verify lossless overlay writer saves modified HATCH / LEADER / ELLIPSE / DIMENSION without error
  const updatedDxf = DxfDocumentWriter.write(nativeSession.document);
  const reparsed = DxfDocumentParser.parse(updatedDxf, { fileName: 'roundtrip-22-re.dxf' });
  const rHatch = reparsed.entities.find((e) => e.type === 'HATCH');
  const rLeader = reparsed.entities.find((e) => e.type === 'LEADER');
  const rDim = reparsed.entities.find((e) => e.type === 'DIMENSION');
  assert.equal(rHatch.attributes.patternName, 'ANSI37');
  assert.equal(rHatch.attributes.angle, 90);
  assert.equal(rHatch.attributes.scale, 2.5);
  assert.equal(rLeader.geometry.vertices.at(-1).x, 150);
  assert.equal(rDim.attributes.text, '100 REF');

  // Verify Undo/Redo on HATCH edit
  nativeSession.undo();
  assert.equal(nDim.attributes.text, '');
  nativeSession.undo();
  assert.ok(Math.abs(Math.hypot(nEllipse.geometry.majorAxis.x, nEllipse.geometry.majorAxis.y) - 100) < 1e-6);
  nativeSession.redo();
  assert.ok(Math.abs(Math.hypot(nEllipse.geometry.majorAxis.x, nEllipse.geometry.majorAxis.y) - 150) < 1e-6);
});

test('Mini-Phase 22: GripManager & GripEditCommand for ELLIPSE, SPLINE & LEADER with Undo', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('grips-22.dxf');
  const { ellipse, spline, leader } = buildAdvancedEntities(session);

  const gm = new GripManager({ pickTolerance: 5 });

  // 1. ELLIPSE grips: 1 CENTER + 4 QUADRANT
  const eGrips = gm.updateGripsForEntities([ellipse], doc);
  assert.equal(eGrips.length, 5);
  const centerGrip = eGrips.find((g) => g.role === GripRole.CENTER);
  const majGrip = eGrips.find((g) => g.id.endsWith(':QUADRANT:0'));
  const minGrip = eGrips.find((g) => g.id.endsWith(':QUADRANT:2'));
  assert.ok(centerGrip && majGrip && minGrip);
  assert.ok(Math.abs(minGrip.point.x - 100) < 1e-6 && Math.abs(minGrip.point.y - 100) < 1e-6);

  session.executeCommand(gm.createGripEditCommand(majGrip, { x: 300, y: 50, z: 0 }));
  assert.equal(ellipse.geometry.majorAxis.x, 200);
  session.executeCommand(gm.createGripEditCommand(minGrip, { x: 100, y: 150, z: 0 }));
  assert.ok(Math.abs(ellipse.geometry.ratio - 0.5) < 1e-6);
  session.executeCommand(gm.createGripEditCommand(centerGrip, { x: 120, y: 70, z: 0 }));
  assert.equal(ellipse.geometry.center.x, 120);
  session.undo();
  assert.equal(ellipse.geometry.center.x, 100);

  // 2. SPLINE grips: 4 control points
  const spGrips = gm.updateGripsForEntities([spline], doc);
  assert.equal(spGrips.length, 4);
  session.executeCommand(gm.createGripEditCommand(spGrips[1], { x: 45, y: 110, z: 0 }));
  assert.equal(spline.geometry.controlPoints[1].y, 110);
  session.undo();
  assert.equal(spline.geometry.controlPoints[1].y, 80);

  // 3. LEADER grips: 3 vertices
  const lGrips = gm.updateGripsForEntities([leader], doc);
  assert.equal(lGrips.length, 3);
  session.executeCommand(gm.createGripEditCommand(lGrips[2], { x: 130, y: 50, z: 0 }));
  assert.equal(leader.geometry.vertices[2].x, 130);
  session.undo();
  assert.equal(leader.geometry.vertices[2].x, 90);
});

test('Mini-Phase 22: CadInspectorController edits, DIMENSION blockName clearing, Exporter & CadCommandBar', async () => {
  const { makeNode, findByField } = createFakeDomEnv();
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: makeNode };

  try {
    const session = createCadDocumentSession();
    const { document: doc } = session.createBlankDocument('inspector-22.dxf');
    const { ellipse, spline, leader, hatch, dim } = buildAdvancedEntities(session);
    dim.attributes.blockName = '';

    const container = makeNode('div');
    const inspector = new CadInspectorController({
      container,
      cadSession: session,
      renderer: {
        renderCadModel() {},
        highlightEntityIds() {},
      },
    });

    // ELLIPSE two-way ratio + majorRadius edit
    inspector.renderSelection([ellipse]);
    const ratioInput = findByField(container, 'ratio');
    assert.ok(ratioInput, 'ELLIPSE ratio input rendered');
    ratioInput.value = '0.75';
    await ratioInput.onchange();
    assert.equal(ellipse.geometry.ratio, 0.75);

    // HATCH pattern select + angle edit
    inspector.renderSelection([hatch]);
    const patternSelect = findByField(container, 'patternName');
    assert.ok(patternSelect, 'HATCH patternName select rendered');
    patternSelect.value = 'SOLID';
    await patternSelect.onchange();
    assert.equal(hatch.attributes.patternName, 'SOLID');

    // LEADER landing edit
    inspector.renderSelection([leader]);
    const endX = findByField(container, 'end.x');
    assert.ok(endX, 'LEADER end.x input rendered');
    endX.value = '140';
    await endX.onchange();
    assert.equal(leader.geometry.vertices.at(-1).x, 140);

    // SPLINE closed flag toggle
    inspector.renderSelection([spline]);
    const closedSelect = findByField(container, 'closed');
    assert.ok(closedSelect, 'SPLINE closed select rendered');
    closedSelect.value = 'true';
    await closedSelect.onchange();
    assert.equal(Boolean(spline.attributes.flags & 1), true);

    // DIMENSION override text edit
    inspector.renderSelection([dim]);
    const dimText = findByField(container, 'text');
    assert.ok(dimText, 'DIMENSION text override input rendered');
    dimText.value = '420 TYP';
    await dimText.onchange();
    assert.equal(dim.attributes.text, '420 TYP');

    // Enriched property exporter & summary
    const hRec = buildEntityPropertyRecord(hatch);
    assert.equal(hRec.patternOrBlock, 'SOLID');
    assert.equal(hRec.area, '8400.000');

    const csv = entitiesToCsvString(doc.entities);
    assert.ok(csv.includes('Pattern_Or_Block,Angle,Scale'));
    assert.ok(csv.includes('420 TYP'));

    const json = JSON.parse(entitiesToJsonString(doc.entities));
    assert.equal(json.count, 5);
    assert.ok(json.summary.totalAreaMm2 > 8400);
    assert.equal(json.summary.byType.ELLIPSE, 1);

    const summary = buildScheduleSummary(doc.entities);
    assert.equal(summary.totalEntities, 5);

    // CadCommandBar schedule triggers
    const inputEl = { value: '', addEventListener() {}, removeEventListener() {} };
    let statusMsg = '';
    const bar = new CadCommandBar({
      inputEl,
      coordinator: {
        hasDocument: () => true,
        cadSession: session,
        inspectorController: inspector,
      },
      setViewerStatus(msg) { statusMsg = msg; },
    });
    const schedRes = bar.submit('SCHEDULE');
    assert.equal(schedRes.ok, true);
    assert.equal(schedRes.mode, 'schedule-summary');
    assert.ok(statusMsg.includes('Schedule:'));

    const csvRes = bar.submit('EXPORTCSV');
    assert.equal(csvRes.ok, true);
    assert.equal(csvRes.mode, 'schedule-export-csv');
    assert.ok(csvRes.csv.includes('420 TYP'));
  } finally {
    globalThis.document = prevDoc;
  }
});
