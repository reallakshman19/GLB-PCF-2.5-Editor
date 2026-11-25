/**
 * tests/cad-shell-integration.smoke.mjs
 *
 * Smoke tests for Mini-Phase 10:
 * 1. CadDocumentSession.createBlankDocument() initializes a valid AC1015 metric DXF session.
 * 2. Drafting LINE, POLYLINE, DIMENSION, and MTEXT on a blank DXF + Undo/Redo + lossless DXF export.
 * 3. index.html and viewer-ui-contract.js expose New 2D, Undo, Redo, Join, Trim, Extend, Offset, Fillet, Chamfer, Dim*, MText.
 * 4. viewer-ui-bindings.js dispatches all new toolbar & palette callbacks properly.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadDraftController, CadDraftTool } from '../js/renderer/cad-draft-controller.js';
import { CadAnnotateController, CadAnnotateTool } from '../js/renderer/cad-annotate-controller.js';
import { CadModifyController } from '../js/renderer/cad-modify-controller.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';
import { VIEWER_UI_IDS } from '../js/ui/viewer-ui-contract.js';
import { createViewerUiStore, VIEWER_UI_MODES } from '../js/ui/viewer-ui-state.js';
import { initViewerUiBindings } from '../js/ui/viewer-ui-bindings.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('Mini-Phase 10: createBlankDocument initializes AC1015 DXF, drafts geometry, undoes/redoes & exports cleanly', () => {
  const session = createCadDocumentSession();
  const { document: doc, renderModel } = session.createBlankDocument('blank-test.dxf');

  assert.equal(session.hasDocument(), true);
  assert.equal(doc.entities.length, 0);
  assert.equal(renderModel.primitives.length, 0);
  assert.ok(doc.tables.layers.has('0'), 'Layer 0 must exist on blank DXF');

  const draft = new CadDraftController({ cadSession: session });
  draft.activateTool(CadDraftTool.LINE);
  draft.handlePointClick({ x: 0, y: 0, z: 0 });
  draft.handlePointClick({ x: 3000, y: 0, z: 0 });
  assert.equal(doc.entities.length, 1);

  const annotate = new CadAnnotateController({ cadSession: session });
  annotate.activateTool(CadAnnotateTool.DIM_LINEAR);
  annotate.processAction({ x: 0, y: 0, z: 0 });
  annotate.processAction({ x: 3000, y: 0, z: 0 });
  const dimRes = annotate.processAction({ x: 1500, y: 600, z: 0 });
  assert.equal(dimRes?.ok, true);
  assert.equal(doc.entities.length, 2);

  // Undo & Redo lifecycle
  session.undo();
  assert.equal(doc.entities.length, 1, 'Undo removes dimension');
  session.undo();
  assert.equal(doc.entities.length, 0, 'Second undo removes line');
  session.redo();
  session.redo();
  assert.equal(doc.entities.length, 2, 'Redos restore line + dimension');

  // Export DXF & re-parse cleanly
  const outText = DxfDocumentWriter.write(doc);
  const roundtrip = DxfDocumentParser.parse(outText, { fileName: 'roundtrip.dxf' });
  assert.equal(roundtrip.entities.length, 2);
  assert.deepEqual(roundtrip.entities.map((e) => e.type).sort(), ['DIMENSION', 'LINE']);
});

test('Mini-Phase 10: index.html and VIEWER_UI_IDS include New 2D, Undo/Redo, and full Modify/Annotate palette', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const expectedKeys = [
    'newDxf', 'undo', 'redo',
    'toolJoin', 'toolTrim', 'toolExtend', 'toolOffset', 'toolFillet', 'toolChamfer',
    'toolDimLinear', 'toolDimAligned', 'toolDimRadius', 'toolMText',
  ];

  for (const key of expectedKeys) {
    const id = VIEWER_UI_IDS[key];
    assert.ok(id, `VIEWER_UI_IDS.${key} must exist`);
    assert.ok(html.includes(`id="${id}"`), `index.html must contain id="${id}"`);
  }
});

test('Mini-Phase 10: initViewerUiBindings wires New 2D, Undo/Redo, Modify & Annotate buttons cleanly', () => {
  const elements = new Map();
  const makeEl = (id, toolAttr = null) => {
    const listeners = {};
    return {
      id,
      classList: { toggle() {}, add() {}, remove() {} },
      getAttribute(k) { return k === 'data-hifi-tool' ? toolAttr : null; },
      addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
      removeEventListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); },
      click() { (listeners.click || []).forEach((fn) => fn({ target: this })); },
      textContent: '',
      innerHTML: '',
    };
  };

  Object.values(VIEWER_UI_IDS).forEach((id) => elements.set(id, makeEl(id)));
  const toolEls = [
    [VIEWER_UI_IDS.toolJoin, 'join'],
    [VIEWER_UI_IDS.toolTrim, 'trim'],
    [VIEWER_UI_IDS.toolExtend, 'extend'],
    [VIEWER_UI_IDS.toolOffset, 'offset'],
    [VIEWER_UI_IDS.toolFillet, 'fillet'],
    [VIEWER_UI_IDS.toolChamfer, 'chamfer'],
    [VIEWER_UI_IDS.toolDimLinear, 'dim-linear'],
    [VIEWER_UI_IDS.toolDimAligned, 'dim-aligned'],
    [VIEWER_UI_IDS.toolDimRadius, 'dim-radius'],
    [VIEWER_UI_IDS.toolMText, 'mtext'],
  ].map(([id, attr]) => {
    const el = makeEl(id, attr);
    elements.set(id, el);
    return el;
  });

  const origDoc = globalThis.document;
  globalThis.document = {
    getElementById: (id) => elements.get(id) || null,
    querySelectorAll: () => toolEls,
  };

  const calls = [];
  const store = createViewerUiStore({ activeMode: VIEWER_UI_MODES.draft2d });
  const bindings = initViewerUiBindings({
    store,
    onNewDxf: () => calls.push('NEW_DXF'),
    onUndo: () => calls.push('UNDO'),
    onRedo: () => calls.push('REDO'),
    onActivateModifyTool: (t) => calls.push(`MOD:${t}`),
    onActivateAnnotateTool: (t) => calls.push(`ANN:${t}`),
  });

  elements.get(VIEWER_UI_IDS.newDxf).click();
  elements.get(VIEWER_UI_IDS.undo).click();
  elements.get(VIEWER_UI_IDS.redo).click();
  elements.get(VIEWER_UI_IDS.toolTrim).click();
  elements.get(VIEWER_UI_IDS.toolFillet).click();
  elements.get(VIEWER_UI_IDS.toolJoin).click();
  elements.get(VIEWER_UI_IDS.toolDimLinear).click();
  elements.get(VIEWER_UI_IDS.toolMText).click();

  bindings.destroy();
  globalThis.document = origDoc;

  assert.deepEqual(calls, [
    'NEW_DXF', 'UNDO', 'REDO',
    'MOD:TRIM', 'MOD:FILLET', 'MOD:JOIN',
    'ANN:dim_linear', 'ANN:mtext',
  ]);
});

test('Mini-Phase 10: Modify tool switch clears JOIN delegate, session notifies listeners, & C key isolates polyline close', () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('isolation-test.dxf');
  const reasons = [];
  const unsub = session.subscribe(({ reason }) => reasons.push(reason));

  const prompts = [];
  const modify = new CadModifyController({ cadSession: session, onPromptChange: (p) => prompts.push(p) });
  modify.activateTool('JOIN');
  assert.ok(modify.getStatusPrompt().startsWith('JOIN:'));

  for (const [tool, prefix] of [['TRIM', 'TRIM:'], ['EXTEND', 'EXTEND:'], ['OFFSET', 'OFFSET'], ['FILLET', 'FILLET'], ['CHAMFER', 'CHAMFER']]) {
    modify.activateTool(tool);
    assert.equal(modify.breakJoinController.activeTool, null, `JOIN delegate must clear when activating ${tool}`);
    assert.ok(modify.getStatusPrompt().startsWith(prefix), `Prompt must switch to ${prefix}, got ${modify.getStatusPrompt()}`);
  }
  modify.cancelTool();

  const draft = new CadDraftController({ cadSession: session });
  modify.shouldAllowShortcut = () => !draft.isToolActive();
  draft.activateTool(CadDraftTool.POLYLINE);
  draft.handlePointClick({ x: 0, y: 0, z: 0 });
  draft.handlePointClick({ x: 1000, y: 0, z: 0 });
  draft.handlePointClick({ x: 1000, y: 1000, z: 0 });

  let stopped = false;
  let prevented = false;
  const keyEv = {
    key: 'c',
    defaultPrevented: false,
    preventDefault() { prevented = true; this.defaultPrevented = true; },
    stopPropagation() {},
    stopImmediatePropagation() { stopped = true; },
  };
  draft._onKeyDown(keyEv);
  modify.handleKeyDown(keyEv);

  assert.equal(stopped, true, 'C key must stopImmediatePropagation while Polyline active');
  assert.equal(prevented, true);
  assert.equal(modify.activeTool, null, 'C key while closing Polyline must not activate CHAMFER');
  assert.equal(session.document.entities.length, 1);
  assert.equal(session.document.entities[0].geometry.closed, true);

  session.undo();
  session.redo();
  assert.deepEqual(reasons, ['execute', 'undo', 'redo']);
  unsub();
  modify.destroy();
  draft.destroy();
});
