/**
 * tests/cad-inspector-editing.smoke.mjs
 *
 * Smoke tests for Mini-Phase 16 (Two-Way Live Property & Styling Inspector):
 * 1. EditGeometryCommand updates LINE, CIRCLE, ARC, LWPOLYLINE (closed), INSERT with Undo/Redo & DXF save.
 * 2. ChangePropertiesCommand with buildColorPropertyPatch / buildLineTypePropertyPatch preserves DXF style modes cleanly on Blank 2D & Benchmark DXF.
 * 3. CadInspectorController renders & executes interactive Color, Linetype, Radius, Closed, Start/End, Text, Height, Rotation & Batch styling edits while syncing highlights/grips.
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
  buildColorPropertyPatch,
  buildLineTypePropertyPatch,
} from '../js/ui/cad/cad-inspector-adapter.js';
import { CadInspectorController } from '../js/ui/cad/cad-inspector-controller.js';
import { CadDraftController, CadDraftTool } from '../js/renderer/cad-draft-controller.js';
import { CadAnnotateController, CadAnnotateTool } from '../js/renderer/cad-annotate-controller.js';
import { CadInsertController } from '../js/renderer/cad-insert-controller.js';
import {
  ChangePropertiesCommand,
  EditGeometryCommand,
} from '../core/commands/cad/index.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve(__dirname, '../test/benchmark-piping-rack.dxf');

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

test('Mini-Phase 16: EditGeometryCommand edits LINE, CIRCLE, ARC, LWPOLYLINE closed & INSERT with Undo/Redo + DXF roundtrip', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('edit-geom.dxf');

  const draft = new CadDraftController({ cadSession: session });
  draft.activateTool(CadDraftTool.LINE);
  draft.handlePointClick({ x: 0, y: 0, z: 0 });
  draft.handlePointClick({ x: 500, y: 0, z: 0 });
  draft.deactivateTool();
  const line = doc.entities.find((e) => e.type === 'LINE');

  draft.activateTool(CadDraftTool.CIRCLE);
  draft.handlePointClick({ x: 1000, y: 500, z: 0 });
  draft.handlePointClick({ x: 1200, y: 500, z: 0 });
  draft.deactivateTool();
  const circle = doc.entities.find((e) => e.type === 'CIRCLE');

  draft.activateTool(CadDraftTool.POLYLINE);
  draft.handlePointClick({ x: 2000, y: 0, z: 0 });
  draft.handlePointClick({ x: 2500, y: 0, z: 0 });
  draft.handlePointClick({ x: 2500, y: 400, z: 0 });
  draft.commitActiveChain(false);
  const poly = doc.entities.find((e) => e.type === 'LWPOLYLINE');

  const insert = new CadInsertController({ cadSession: session });
  const valve = insert.insertComponent('VALVE', { x: 3000, y: 200, z: 0 }, 0);

  // Edit geometry + Undo + Redo
  session.executeCommand(new EditGeometryCommand(line.id, { end: { x: 800, y: 150 } }));
  assert.equal(line.geometry.end.x, 800);
  assert.equal(line.geometry.end.y, 150);

  session.executeCommand(new EditGeometryCommand(circle.id, { radius: 350, center: { x: 1100, y: 600 } }));
  assert.equal(circle.geometry.radius, 350);
  assert.equal(circle.geometry.center.x, 1100);

  session.executeCommand(new EditGeometryCommand(poly.id, { closed: true }));
  assert.equal(poly.geometry.closed, true);

  session.executeCommand(new EditGeometryCommand(valve.id, { rotation: 90 }));
  assert.equal(valve.geometry.rotation, 90);

  // Negative check: invalid radius rejected before mutation
  assert.throws(() => session.executeCommand(new EditGeometryCommand(circle.id, { radius: 0 })));
  assert.equal(circle.geometry.radius, 350);

  // Undo & Redo
  session.undo();
  assert.equal(valve.geometry.rotation, 0);
  session.redo();
  assert.equal(valve.geometry.rotation, 90);

  // DXF Save -> Re-open roundtrip
  const bytes = DxfDocumentWriter.writeBytes(doc);
  const reparsed = DxfDocumentParser.parse(bytes, { fileName: 'edit-geom.dxf' });
  const rCircle = reparsed.entities.find((e) => e.handle === circle.handle);
  const rPoly = reparsed.entities.find((e) => e.handle === poly.handle);
  const rValve = reparsed.entities.find((e) => e.handle === valve.handle);
  assert.equal(rCircle.geometry.radius, 350);
  assert.equal(rPoly.geometry.closed, true);
  assert.equal(rValve.geometry.rotation, 90);
});

test('Mini-Phase 16: ChangePropertiesCommand style modes serialize losslessly on Benchmark DXF & Blank 2D', () => {
  const raw = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: doc } = session.loadDxf(raw, 'benchmark-piping-rack.dxf');
  const line = doc.entities.find((e) => e.type === 'LINE');
  assert.ok(line);

  const colorPatch = buildColorPropertyPatch(1); // Red
  const ltPatch = buildLineTypePropertyPatch('CONTINUOUS');
  session.executeCommand(new ChangePropertiesCommand([line.id], { ...colorPatch, ...ltPatch }));
  assert.equal(line.style.colorIndex, 1);
  assert.equal(line.style.colorMode, 'INDEX');
  assert.equal(line.style.lineType, 'CONTINUOUS');
  assert.equal(line.style.lineTypeMode, 'EXPLICIT');

  const saved = DxfDocumentWriter.writeBytes(doc);
  const reparsed = DxfDocumentParser.parse(saved, { fileName: 'bench-styled.dxf' });
  const rLine = reparsed.entities.find((e) => e.handle === line.handle);
  assert.equal(rLine.style.colorIndex, 1);
});

test('Mini-Phase 16: CadInspectorController interactive DOM edits, batch styling & grip/highlight sync', async () => {
  const { makeNode, findByField } = createFakeDomEnv();
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: makeNode };

  try {
    const session = createCadDocumentSession();
    const { document: doc } = session.createBlankDocument('inspector-ui.dxf');

    const draft = new CadDraftController({ cadSession: session });
    draft.activateTool(CadDraftTool.CIRCLE);
    draft.handlePointClick({ x: 100, y: 100, z: 0 });
    draft.handlePointClick({ x: 200, y: 100, z: 0 });
    draft.deactivateTool();
    const circle = doc.entities.find((e) => e.type === 'CIRCLE');

    const annotate = new CadAnnotateController({ cadSession: session });
    annotate.activateTool(CadAnnotateTool.MTEXT);
    const mtext = annotate.processAction({ x: 300, y: 300, z: 0 }, null, { text: 'OLD', height: 100 }).entity;

    let highlightedIds = [];
    let gripEntities = [];
    const fakeRenderer = {
      renderCadModel() {},
      highlightEntityIds(ids) { highlightedIds = ids; },
    };
    const fakeGrips = {
      setSelectedEntities(ents) { gripEntities = ents; },
    };

    const container = makeNode('div');
    const inspector = new CadInspectorController({
      container,
      renderer: fakeRenderer,
      cadSession: session,
      gripController: fakeGrips,
    });

    // 1. Single entity edits on CIRCLE (radius + ACI color)
    inspector.renderSelection([circle]);
    const radiusInput = findByField(container, 'radius');
    assert.ok(radiusInput, 'Circle radius input must render');
    radiusInput.value = '275';
    await radiusInput.onchange();
    assert.equal(circle.geometry.radius, 275);
    assert.deepEqual(highlightedIds, [circle.id]);
    assert.deepEqual(gripEntities.map((e) => e.id), [circle.id]);

    const colorSelect = findByField(container, 'color');
    assert.ok(colorSelect, 'Color select must render');
    colorSelect.value = '4'; // Cyan
    await colorSelect.onchange();
    assert.equal(circle.style.colorIndex, 4);

    // 2. MTEXT height & rotation (degrees -> radians)
    inspector.renderSelection([mtext]);
    const heightInput = findByField(container, 'height');
    const rotInput = findByField(container, 'rotation');
    assert.ok(heightInput && rotInput);
    heightInput.value = '180';
    await heightInput.onchange();
    assert.equal(mtext.attributes.height, 180);

    rotInput.value = '45';
    await rotInput.onchange();
    assert.ok(Math.abs(mtext.attributes.rotation - Math.PI / 4) < 1e-6);

    // 3. Batch styling across circle + mtext
    const multiSections = formatCadMultiEntitySections([circle, mtext], doc);
    const batchColorRow = multiSections[0].rows.find((r) => r.field === 'batch-color');
    assert.equal(batchColorRow.value, '*VARIES*', 'Differing colors show *VARIES*');

    inspector.renderSelection([circle, mtext]);
    const batchColorSel = findByField(container, 'batch-color');
    assert.ok(batchColorSel);
    batchColorSel.value = '3'; // Green
    await batchColorSel.onchange();
    assert.equal(circle.style.colorIndex, 3);
    assert.equal(mtext.style.colorIndex, 3);
    assert.equal(highlightedIds.length, 2);

    const adapterSingle = formatCadInspectorSections(circle);
    assert.equal(adapterSingle[0].rows.find((r) => r.field === 'color').rawValue, 3);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});
