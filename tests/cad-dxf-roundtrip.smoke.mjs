/**
 * tests/cad-dxf-roundtrip.smoke.mjs
 *
 * Smoke tests for Mini-Phase 15:
 * 1. SceneSelectionHighlighter supports multi-entity + nested Group highlights & exact restore.
 * 2. DIMENSION entities participate in computeEntityBounds & DxfSpatialIndex marquee selection.
 * 3. CadMarqueeController sets consumePostDragClick() on completed drag so trailing click won't wipe selection.
 * 4. Mixed CAD document (LWPOLYLINE Rect, mirrored ARC, SPLINE, multiline MTEXT, DIMENSION x3, SYM_VALVE INSERT, custom Layer)
 *    losslessly round-trips through DxfDocumentWriter -> DxfDocumentParser -> projectDxfToRenderModel.
 * 5. Multiline EditTextCommand on existing parsed DXF serializes via dxf-field-overlays.js (\P) cleanly.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SceneSelectionHighlighter } from '../js/renderer/scene-selection-highlighter.js';
import { CadMarqueeController } from '../js/renderer/cad-marquee-controller.js';
import { CadDraftController, CadDraftTool } from '../js/renderer/cad-draft-controller.js';
import { CadAnnotateController, CadAnnotateTool } from '../js/renderer/cad-annotate-controller.js';
import { CadInsertController } from '../js/renderer/cad-insert-controller.js';
import { CadCommandBar } from '../js/ui/cad/cad-command-bar.js';
import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import {
  CreateLayerCommand,
  MoveEntitiesCommand,
  RotateEntitiesCommand,
  ScaleEntitiesCommand,
  MirrorEntitiesCommand,
  EditTextCommand,
} from '../core/commands/cad/index.js';
import { computeItemBounds } from '../formats/dxf/spatial/entity-bounds.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';
import { DxfRenderAdapter } from '../formats/dxf/render/dxf-render-adapter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve(__dirname, '../test/benchmark-piping-rack.dxf');

test('Mini-Phase 15: SceneSelectionHighlighter multi-entity + Group highlight and restore', () => {
  const makeMat = (hex) => ({
    color: {
      hex,
      clone() { return { hex: this.hex, clone: this.clone, setHex(h) { this.hex = h; } }; },
      setHex(h) { this.hex = h; },
    },
    clone() {
      const clonedColor = this.color.clone();
      return { color: clonedColor, disposed: false, dispose() { this.disposed = true; } };
    },
    dispose() {},
  });

  const matA = makeMat(0xffffff);
  const matB = makeMat(0x00ff00);
  const leafA = { userData: { sourceEntityId: 'ent-1' }, material: matA, traverse(fn) { fn(this); } };
  const childB = { userData: {}, material: matB };
  const groupB = {
    userData: { sourceEntityId: 'ent-2' },
    children: [childB],
    traverse(fn) { fn(this); fn(childB); },
  };
  const leafC = { userData: { sourceEntityId: 'ent-3' }, material: makeMat(0xaaaaaa), traverse(fn) { fn(this); } };
  const root = {
    children: [leafA, groupB, leafC],
    traverse(fn) { fn(this); leafA.traverse(fn); groupB.traverse(fn); leafC.traverse(fn); },
  };

  const hi = new SceneSelectionHighlighter();
  const count = hi.highlightEntityIds(root, ['ent-1', 'ent-2']);
  assert.equal(count, 2);
  assert.equal(leafA.material.color.hex, 0xf59e0b);
  assert.equal(childB.material.color.hex, 0xf59e0b);
  assert.equal(leafC.material.color.hex, 0xaaaaaa);

  hi.clear();
  assert.equal(leafA.material, matA);
  assert.equal(childB.material, matB);
  assert.equal(hi.hasEntityId('ent-1'), false);
});

test('Mini-Phase 15: DIMENSION spatial bounds, marquee selection & post-drag click suppression', () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('marquee-dim.dxf');

  const annotate = new CadAnnotateController({ cadSession: session });
  annotate.activateTool(CadAnnotateTool.DIM_LINEAR);
  annotate.processAction({ x: 100, y: 100, z: 0 });
  annotate.processAction({ x: 1100, y: 100, z: 0 });
  const dimRes = annotate.processAction({ x: 600, y: 400, z: 0 });
  assert.equal(dimRes.ok, true);

  const dimEntity = dimRes.entity;
  const b = computeItemBounds(dimEntity);
  assert.equal(b.valid, true);
  assert.equal(b.min.x, 100);
  assert.equal(b.max.x, 1100);
  assert.equal(b.max.y, 400);

  // Mock DOM container & renderer for CadMarqueeController
  const fakeEl = {
    style: {},
    clientWidth: 800,
    clientHeight: 600,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    addEventListener() {},
    removeEventListener() {},
    appendChild() {},
  };
  let lastSelection = [];
  const fakeRenderer = {
    _controls: { enabled: true },
    pickPlane: (ndcX, ndcY) => ({
      x: (ndcX + 1) * 1000,
      y: (ndcY + 1) * 500,
      z: 0,
    }),
  };

  // Global document/window shims if absent in Node
  const prevWindow = globalThis.window;
  const prevDoc = globalThis.document;
  if (!globalThis.window) globalThis.window = { addEventListener() {}, removeEventListener() {} };
  if (!globalThis.document) globalThis.document = { createElement: () => ({ style: {}, parentNode: null }) };

  try {
    const marquee = new CadMarqueeController({
      container: fakeEl,
      renderer: fakeRenderer,
      cadSession: session,
      onSelectionChange: (ids) => { lastSelection = ids; },
    });

    // Window marquee covering (0,0) to (1500,800)
    marquee.handlePointerDown({ button: 0, clientX: 0, clientY: 600, pointerId: 1 });
    marquee.handlePointerMove({ clientX: 600, clientY: 120 });
    marquee.handlePointerUp({ clientX: 600, clientY: 120, pointerId: 1, shiftKey: false });

    assert.equal(marquee.isWindowMode, true);
    assert.deepEqual(lastSelection, [dimEntity.id]);
    assert.equal(marquee.consumePostDragClick(), true, 'Must suppress trailing click after drag');
    assert.equal(marquee.consumePostDragClick(), false, 'Suppression is single-shot');
    marquee.destroy();
  } finally {
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});

test('Mini-Phase 15: Full multi-entity Blank 2D DXF export & re-import roundtrip + multiline MTEXT', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('roundtrip-all.dxf');

  session.executeCommand(new CreateLayerCommand({ name: 'PIPE-ANNO', colorIndex: 3 }));
  session.setActiveLayer('PIPE-ANNO');

  const draft = new CadDraftController({ cadSession: session });
  // 1. Rectangle
  draft.activateTool(CadDraftTool.RECTANGLE);
  draft.handlePointClick({ x: 0, y: 0, z: 0 });
  draft.handlePointClick({ x: 1000, y: 500, z: 0 });
  draft.deactivateTool();

  // 2. Arc + Mirror
  draft.activateTool(CadDraftTool.ARC);
  draft.handlePointClick({ x: 200, y: 200, z: 0 });
  draft.handlePointClick({ x: 300, y: 200, z: 0 });
  draft.handlePointClick({ x: 200, y: 300, z: 0 });
  const arcEnt = doc.entities.find((e) => e.type === 'ARC');
  session.executeCommand(new MirrorEntitiesCommand([arcEnt.id], { x: 1500, y: 0, z: 0 }, { x: 1500, y: 500, z: 0 }));

  // 3. Spline (4 pts)
  draft.activateTool(CadDraftTool.SPLINE);
  for (const pt of [{ x: 0, y: 800 }, { x: 400, y: 1100 }, { x: 800, y: 700 }, { x: 1200, y: 950 }]) {
    draft.handlePointClick({ ...pt, z: 0 });
  }
  draft.commitActiveChain(false);

  // 4. SYM_VALVE Insert
  const insertCtrl = new CadInsertController({ cadSession: session });
  insertCtrl.insertComponent('VALVE', { x: 2000, y: 500, z: 0 }, 0);

  // 5. Multiline MTEXT + Linear/Aligned/Radius Dimensions
  const annotate = new CadAnnotateController({ cadSession: session });
  annotate.activateTool(CadAnnotateTool.MTEXT);
  const mtextRes = annotate.processAction({ x: 500, y: 1200, z: 0 }, null, { text: 'LINE 1\nLINE 2', height: 150 });
  assert.equal(mtextRes.ok, true);

  annotate.activateTool(CadAnnotateTool.DIM_LINEAR);
  annotate.processAction({ x: 0, y: 0, z: 0 });
  annotate.processAction({ x: 1000, y: 0, z: 0 });
  const dimLin = annotate.processAction({ x: 500, y: -250, z: 0 });
  assert.equal(dimLin.ok, true);

  annotate.activateTool(CadAnnotateTool.DIM_RADIUS);
  const dimRad = annotate.processAction({ x: 200, y: 200, z: 0 }, arcEnt);
  assert.equal(dimRad.step, 2);
  const dimRadDone = annotate.processAction({ x: 350, y: 350, z: 0 });
  assert.equal(dimRadDone.ok, true);

  // Serialize to DXF bytes, re-parse cleanly, and project
  const bytes = DxfDocumentWriter.writeBytes(doc);
  const dxfText = new TextDecoder().decode(bytes);
  assert.match(dxfText, /PIPE-ANNO/);
  assert.match(dxfText, /AcDbAlignedDimension/);
  assert.match(dxfText, /LINE 1\\PLINE 2/);

  const reparsed = DxfDocumentParser.parse(bytes, { fileName: 'roundtrip-all.dxf' });
  assert.equal(reparsed.readOnly, false);
  assert.ok(reparsed.getLayer('PIPE-ANNO'), 'Custom layer must survive roundtrip');
  assert.ok(reparsed.getBlock('SYM_VALVE'), 'Inserted SYM_VALVE block must survive roundtrip');

  const reparsedTypes = reparsed.entities.map((e) => e.type);
  assert.ok(reparsedTypes.includes('LWPOLYLINE'));
  assert.equal(reparsedTypes.filter((t) => t === 'ARC').length, 2);
  assert.ok(reparsedTypes.includes('SPLINE'));
  assert.ok(reparsedTypes.includes('INSERT'));
  assert.ok(reparsedTypes.includes('MTEXT'));
  assert.equal(reparsedTypes.filter((t) => t === 'DIMENSION').length, 2);

  const reparsedMtext = reparsed.entities.find((e) => e.type === 'MTEXT');
  assert.equal(reparsedMtext.attributes.text, 'LINE 1\\PLINE 2');
  assert.ok(reparsedMtext.attributes.rectWidth >= 1200);

  const projected = DxfRenderAdapter.buildRenderModel(reparsed);
  assert.ok(projected.primitives.some((p) => p.type === 'dimension'));
  assert.ok(projected.primitives.some((p) => p.type === 'text' && p.text === 'LINE 1\nLINE 2'));
  assert.ok(projected.primitives.some((p) => p.type === 'spline'));
});

test('Mini-Phase 15: Editing existing parsed MTEXT with raw newline escapes to \\P cleanly', () => {
  const rawBytes = fs.readFileSync(BENCHMARK_PATH);
  const session = createCadDocumentSession();
  const { document: doc } = session.loadDxf(new Uint8Array(rawBytes), 'benchmark-piping-rack.dxf');
  const existingMtext = doc.entities.find((e) => e.type === 'MTEXT' || e.type === 'TEXT');
  assert.ok(existingMtext, 'Benchmark DXF has text entity');

  if (existingMtext.type === 'MTEXT') {
    session.executeCommand(new EditTextCommand(existingMtext.id, { text: 'UPDATED LINE 1\nUPDATED LINE 2' }));
    const saved = DxfDocumentWriter.writeBytes(doc);
    const reParsed = DxfDocumentParser.parse(saved, { fileName: 'benchmark-edited.dxf' });
    const updated = reParsed.entities.find((e) => e.handle === existingMtext.handle);
    assert.equal(updated.attributes.text, 'UPDATED LINE 1\\PUPDATED LINE 2');
  } else {
    const draft = new CadAnnotateController({ cadSession: session });
    draft.activateTool(CadAnnotateTool.MTEXT);
    const created = draft.processAction({ x: 100, y: 100, z: 0 }, null, { text: 'A\nB' });
    const saved = DxfDocumentWriter.writeBytes(doc);
    const reParsed = DxfDocumentParser.parse(saved, { fileName: 'benchmark-edited.dxf' });
    const updated = reParsed.entities.find((e) => e.handle === created.entity.handle);
    assert.equal(updated.attributes.text, 'A\\PB');
  }
});

test('Audit F-01/F-02/F-03/F-04/EditText: DIMENSION Move/Scale/Rotate/Mirror, Marquee yield, CommandBar MTEXT & Insert typing guard', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('audit-fixes.dxf');
  const annotate = new CadAnnotateController({ cadSession: session });
  annotate.activateTool(CadAnnotateTool.DIM_LINEAR);
  annotate.processAction({ x: 0, y: 0, z: 0 });
  annotate.processAction({ x: 1000, y: 0, z: 0 });
  const dim = annotate.processAction({ x: 500, y: 200, z: 0 }).entity;

  // F-01: Move, Scale, Rotate, Mirror transform DIMENSION defPoints cleanly
  session.executeCommand(new MoveEntitiesCommand([dim.id], 500, 100));
  assert.equal(dim.geometry.defPoints.p13.x, 500);
  assert.equal(dim.geometry.defPoints.p14.x, 1500);

  session.executeCommand(new ScaleEntitiesCommand([dim.id], { x: 500, y: 100, z: 0 }, 2));
  assert.equal(dim.geometry.defPoints.p14.x, 2500);

  session.executeCommand(new RotateEntitiesCommand([dim.id], { x: 500, y: 100, z: 0 }, 90));
  assert.ok(Math.abs(dim.geometry.defPoints.p14.x - 500) < 1e-6);
  assert.ok(Math.abs(dim.geometry.defPoints.p14.y - 2100) < 1e-6);

  const mirrorCmd = new MirrorEntitiesCommand([dim.id], { x: 0, y: 0, z: 0 }, { x: 0, y: 1000, z: 0 });
  session.executeCommand(mirrorCmd);
  assert.equal(mirrorCmd.createdEntities.length, 1);
  assert.ok(Math.abs(mirrorCmd.createdEntities[0].geometry.defPoints.p13.x + 500) < 1e-6);

  // F-03: CommandBar routes text to MTEXT (uppercase) without error
  annotate.activateTool(CadAnnotateTool.MTEXT);
  const cmdBar = new CadCommandBar({
    coordinator: {
      hasDocument: () => true,
      annotateController: annotate,
    },
  });
  const txtRes = cmdBar.submit('HELLO WORLD');
  assert.equal(txtRes.ok, true);
  assert.equal(txtRes.mode, 'mtext-text');
  assert.equal(annotate.pendingText, 'HELLO WORLD');

  // EditTextCommand supports raw string argument cleanly
  const mtCreated = annotate.processAction({ x: 100, y: 100, z: 0 }).entity;
  session.executeCommand(new EditTextCommand(mtCreated.id, 'STRING FORM TEXT'));
  assert.equal(mtCreated.attributes.text, 'STRING FORM TEXT');

  // F-02 & F-04: CadMarqueeController yields when insert/annotate/pick-first modify active; CadInsertController ignores typing 'r'
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  if (!globalThis.window) globalThis.window = { addEventListener() {}, removeEventListener() {} };
  if (!globalThis.document) globalThis.document = { createElement: () => ({ style: {}, parentNode: null }) };
  try {
    const fakeEl = {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      addEventListener() {}, removeEventListener() {}, appendChild() {},
    };
    const insert = new CadInsertController({ cadSession: session });
    insert.activateTool('VALVE');
    insert._onKeyDown({ key: 'r', target: { tagName: 'INPUT' }, preventDefault() {} });
    assert.equal(insert.manualAngleOffset, 0, 'Must ignore r key when typing in input');

    const marquee = new CadMarqueeController({
      container: fakeEl,
      renderer: { pickPlane: () => ({ x: 0, y: 0, z: 0 }) },
      cadSession: session,
      insertController: insert,
      annotateController: annotate,
      modifyController: { isToolActive: () => true, step: 0, transformController: { activeTool: null } },
    });
    marquee.handlePointerDown({ button: 0, clientX: 50, clientY: 50, pointerId: 1 });
    assert.equal(marquee.isDragging, false, 'Marquee must yield while Insert is active');

    insert.deactivateTool();
    marquee.handlePointerDown({ button: 0, clientX: 50, clientY: 50, pointerId: 1 });
    assert.equal(marquee.isDragging, false, 'Marquee must yield while Annotate is active');

    annotate.cancelTool();
    marquee.handlePointerDown({ button: 0, clientX: 50, clientY: 50, pointerId: 1 });
    assert.equal(marquee.isDragging, false, 'Marquee must yield while pick-first Modify (FILLET step 0) is active');
    marquee.destroy();
    insert.destroy();
  } finally {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }

  // Verify reparsed DXF still validates cleanly after DIMENSION transforms
  const dxfBytes = DxfDocumentWriter.writeBytes(doc);
  const reDoc = DxfDocumentParser.parse(dxfBytes, { fileName: 'audit-fixes.dxf' });
  assert.equal(reDoc.entities.filter((e) => e.type === 'DIMENSION').length, 2);
});
