/**
 * tests/dxf/c14-select-and-audit-fixes.test.mjs
 *
 * Regression & verification tests for:
 * - CAD SelectionManager mode normalization ({ mode } unwrap)
 * - DxfSpatialIndex preferSmallest tie-breaker & searchProjectedBox
 * - CadMarqueeController capture-phase pointerdown, Space-pan guard, Alt-remove, Esc clear
 * - Viewport mouse button mappings & safe blob download helper
 * - Document-aware unit formatting, ORTHO vs O-Snap precedence, EXPLODE type guard, and CAD heatmap
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { CadSnapController } from '../../js/renderer/cad-snap-controller.js';
import { CadModifyController, CadModifyTool } from '../../js/renderer/cad-modify-controller.js';
import { CadAnnotateController, CadAnnotateTool } from '../../js/renderer/cad-annotate-controller.js';
import { readFileSync } from 'node:fs';
import { DxfDocument } from '../../formats/dxf/model/dxf-document.js';
import { DxfEntity } from '../../formats/dxf/model/dxf-entity.js';
import { SelectionManager, SELECTION_MODES } from '../../core/selection/selection-manager.js';
import { DxfSpatialIndex } from '../../formats/dxf/spatial/dxf-spatial-index.js';
import { CadMarqueeController } from '../../js/renderer/cad-marquee-controller.js';
import { applyCadMouseMapping, setViewportLocked, triggerSafeBlobDownload } from '../../js/renderer/cad-viewport-controls.js';
import { getDocumentUnitLabel, formatDocLength } from '../../core/geometry/cad-unit-format.js';
import { CadUtilityToolsController, CadUtilityTool } from '../../js/renderer/cad-utility-tools-controller.js';

function createMockContainer() {
  const listeners = new Map();
  return {
    style: {},
    listeners,
    addEventListener(type, fn, capture = false) {
      listeners.set(`${type}:${Boolean(capture)}`, fn);
    },
    removeEventListener(type, fn, capture = false) {
      if (listeners.get(`${type}:${Boolean(capture)}`) === fn) {
        listeners.delete(`${type}:${Boolean(capture)}`);
      }
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 1000, height: 800 };
    },
    setPointerCapture() {},
    releasePointerCapture() {},
    appendChild() {},
    removeChild() {},
  };
}

function withMockWindow(fn) {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const winListeners = new Map();
  globalThis.window = {
    addEventListener(type, handler) { winListeners.set(type, handler); },
    removeEventListener(type, handler) {
      if (winListeners.get(type) === handler) winListeners.delete(type);
    },
  };
  globalThis.document = {
    activeElement: null,
    createElement() {
      return { style: {}, dataset: {}, appendChild() {}, removeChild() {} };
    },
  };
  try {
    return fn(winListeners);
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
}

test('SelectionManager unwraps { mode } objects without throwing Unsupported selection mode', () => {
  const sel = new SelectionManager();
  assert.equal(sel.select(['e1'], { mode: SELECTION_MODES.SET }), true);
  assert.deepEqual(sel.getIds(), ['e1']);

  assert.equal(sel.select(['e2'], { mode: SELECTION_MODES.ADD }), true);
  assert.deepEqual(sel.getIds(), ['e1', 'e2']);

  assert.equal(sel.select(['e1'], { mode: SELECTION_MODES.REMOVE }), true);
  assert.deepEqual(sel.getIds(), ['e2']);

  assert.equal(sel.select(['e2', 'e3'], { mode: SELECTION_MODES.TOGGLE }), true);
  assert.deepEqual(sel.getIds(), ['e3']);
});

test('DxfSpatialIndex searchPoint preferSmallest picks small circle inside large frame', () => {
  const doc = new DxfDocument();
  const bigBorder = new DxfEntity({
    id: 'border',
    type: 'LINE',
    layerId: '0',
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 1000, y: 0, z: 0 } },
  });
  const smallDot = new DxfEntity({
    id: 'small-line',
    type: 'LINE',
    layerId: '0',
    geometry: { start: { x: 495, y: 0, z: 0 }, end: { x: 505, y: 0, z: 0 } },
  });
  doc.addEntity(bigBorder);
  doc.addEntity(smallDot);

  const idx = new DxfSpatialIndex();
  idx.loadFromDocument(doc);
  const hits = idx.searchPoint(500, 0, 5, { preferSmallest: true });
  assert.equal(hits[0], 'small-line');
});

test('DxfSpatialIndex searchProjectedBox filters window vs crossing in Front/3D projections', () => {
  const doc = new DxfDocument();
  doc.addEntity(new DxfEntity({
    id: 'front-short',
    type: 'LINE',
    layerId: '0',
    geometry: { start: { x: 10, y: 0, z: 0 }, end: { x: 20, y: 0, z: 10 } },
  }));
  doc.addEntity(new DxfEntity({
    id: 'front-wide',
    type: 'LINE',
    layerId: '0',
    geometry: { start: { x: -50, y: 0, z: 0 }, end: { x: 50, y: 0, z: 10 } },
  }));

  const idx = new DxfSpatialIndex();
  idx.loadFromDocument(doc);
  const projectFront = (x, _y, z) => ({ x: x / 100, y: z / 100 });
  const rect = { minX: 0.05, minY: -0.1, maxX: 0.25, maxY: 0.2 };

  assert.deepEqual(idx.searchProjectedBox(rect, projectFront, true), ['front-short']);
  const cross = idx.searchProjectedBox(rect, projectFront, false).sort();
  assert.deepEqual(cross, ['front-short', 'front-wide']);
});

test('CadMarqueeController locks OrbitControls during capture-phase left-drag and handles Space pan + Alt subtract + Esc clear', () => {
  withMockWindow((winListeners) => {
    const doc = new DxfDocument();
    doc.addEntity(new DxfEntity({
      id: 'l1',
      type: 'LINE',
      layerId: '0',
      geometry: { start: { x: 10, y: 10, z: 0 }, end: { x: 50, y: 10, z: 0 } },
    }));
    doc.addEntity(new DxfEntity({
      id: 'l2',
      type: 'LINE',
      layerId: '0',
      geometry: { start: { x: 10, y: 20, z: 0 }, end: { x: 50, y: 20, z: 0 } },
    }));
    const spatialIndex = new DxfSpatialIndex();
    spatialIndex.loadFromDocument(doc);
    const selectionManager = new SelectionManager();
    const controls = { enabled: true };
    const renderer = {
      _controls: controls,
      _viewLocked: false,
      pickPlane(nx, ny) { return { x: nx * 100, y: ny * 100, z: 0 }; },
    };
    let spacePanning = false;
    const container = createMockContainer();

    const ctrl = new CadMarqueeController({
      container,
      renderer,
      cadSession: { hasDocument: () => true, document: doc, selectionManager, spatialIndex, getEntity: (id) => doc.getEntity(id) },
      isSpacePanning: () => spacePanning,
    });

    // Ensure capture-phase registration
    assert.ok(container.listeners.has('pointerdown:true'));

    // 1. Space pan active -> left pointerdown yields to OrbitControls pan
    spacePanning = true;
    ctrl.handlePointerDown({ button: 0, clientX: 500, clientY: 400 });
    assert.equal(ctrl.isDragging, false);
    assert.equal(controls.enabled, true);

    // 2. Normal left-drag -> locks controls & stops propagation, then selects window
    spacePanning = false;
    let stopped = false;
    ctrl.handlePointerDown({ button: 0, clientX: 500, clientY: 400, stopPropagation() { stopped = true; } });
    assert.equal(stopped, true);
    assert.equal(ctrl.isDragging, true);
    assert.equal(controls.enabled, false);

    ctrl.handlePointerMove({ clientX: 900, clientY: 200 });
    ctrl.handlePointerUp({ button: 0, clientX: 900, clientY: 200, shiftKey: false, altKey: false });
    assert.equal(controls.enabled, true);
    assert.deepEqual(selectionManager.getIds().sort(), ['l1', 'l2']);

    // 3. Alt + Window click/drag subtracts l2 (y=20) while keeping l1 (y=10)
    ctrl.handlePointerDown({ button: 0, clientX: 500, clientY: 340 });
    ctrl.handlePointerMove({ clientX: 900, clientY: 260, altKey: true });
    ctrl.handlePointerUp({ button: 0, clientX: 900, clientY: 260, altKey: true });
    assert.deepEqual(selectionManager.getIds(), ['l1']);

    // 4. Esc clears idle selection
    const escHandler = winListeners.get('keydown');
    escHandler?.({ key: 'Escape', preventDefault() {} });
    assert.equal(selectionManager.count, 0);
    ctrl.destroy();
  });
});

test('CadViewportControls assigns LEFT=null in CAD modes, PAN when Space held, and delays Blob URL revocation', () => {
  const MOUSE = { LEFT: 0, MIDDLE: 1, RIGHT: 2, ROTATE: 0, DOLLY: 1, PAN: 2 };
  const fakeThree = { MOUSE };
  const controls = { mouseButtons: {} };

  applyCadMouseMapping(controls, fakeThree, { profileName: 'draft2d', isCadMode: true, spacePanning: false });
  assert.equal(controls.mouseButtons.LEFT, null);
  assert.equal(controls.mouseButtons.MIDDLE, MOUSE.PAN);
  assert.equal(controls.mouseButtons.RIGHT, MOUSE.PAN);

  applyCadMouseMapping(controls, fakeThree, { profileName: 'draft2d', isCadMode: true, spacePanning: true });
  assert.equal(controls.mouseButtons.LEFT, MOUSE.PAN);

  applyCadMouseMapping(controls, fakeThree, { profileName: '3d', isCadMode: true, spacePanning: false });
  assert.equal(controls.mouseButtons.LEFT, null);
  assert.equal(controls.mouseButtons.MIDDLE, MOUSE.ROTATE);
  assert.equal(controls.mouseButtons.RIGHT, MOUSE.PAN);

  let statusMsg = '';
  assert.equal(setViewportLocked(controls, true, (m) => { statusMsg = m; }), true);
  assert.equal(controls.enabled, false);
  assert.equal(statusMsg, 'View locked');

  let clicked = false;
  let revoked = false;
  const prevUrl = globalThis.URL;
  const prevDoc = globalThis.document;
  globalThis.URL = { createObjectURL: () => 'blob:test', revokeObjectURL: () => { revoked = true; } };
  globalThis.document = {
    body: { appendChild() {}, removeChild() {} },
    createElement: () => ({ click() { clicked = true; }, style: {} }),
  };
  try {
    const out = triggerSafeBlobDownload(new Blob(['glb']), 'scene.glb');
    assert.equal(out, true);
    assert.equal(clicked, true);
    assert.equal(revoked, false);
  } finally {
    globalThis.URL = prevUrl;
    globalThis.document = prevDoc;
  }
});

test('cad-unit-format reports Imperial in when units.insunits=1 and mm by default', () => {
  const doc = new DxfDocument({ units: { insunits: 1 } });
  assert.equal(getDocumentUnitLabel(doc), 'in');
  assert.equal(formatDocLength(12.5, doc, 2), '12.50 in');
  assert.equal(getDocumentUnitLabel(null), 'mm');
});

test('EXPLODE filters non-explodable entities cleanly without uncaught errors', () => {
  const doc = new DxfDocument();
  const line = new DxfEntity({
    id: 'plain-line',
    type: 'LINE',
    layerId: '0',
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 0, z: 0 } },
  });
  doc.addEntity(line);
  const prompts = [];
  const selectionManager = new SelectionManager();
  const util = new CadUtilityToolsController({
    cadSession: {
      hasDocument: () => true,
      document: doc,
      selectionManager,
      getEntity: (id) => doc.getEntity(id),
    },
    onPromptChange: (p) => prompts.push(p),
  });
  util.activateTool(CadUtilityTool.EXPLODE);
  const res = util.processAction(line, { x: 50, y: 0, z: 0 });
  assert.equal(res.ok, false);
  assert.match(prompts.at(-1), /already primitive|Polyline or Block Insert/i);
});

test('CadSnapController enforces ORTHO axis projection even when an off-axis O-Snap hits', () => {
  const snapDoc = new DxfDocument();
  snapDoc.addEntity(new DxfEntity({
    id: 'diag',
    type: 'LINE',
    layerId: '0',
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 30, z: 0 } },
  }));
  const snapCtrl = new CadSnapController({
    shellApi: { getDomain: () => ({ document: snapDoc }) },
  });
  snapCtrl.setSnapEnabled(true);
  snapCtrl.setOrthoEnabled(true);

  const res = snapCtrl.resolveSnap(
    { x: 99, y: 29, z: 0 },
    { x: 0, y: 0, z: 0 },
    { tolerance: 10 },
  );
  assert.ok(res);
  assert.equal(res.point.y, 0);
  assert.equal(res.point.x, 100);
  assert.match(res.mode, /ORTHO/);
});

test('CadModifyController DELETE enters interactive click-to-erase when empty and surfaces delete errors cleanly', () => {
  const doc = new DxfDocument();
  const selectionManager = new SelectionManager();
  const prompts = [];
  const mod = new CadModifyController({
    cadSession: {
      hasDocument: () => true,
      document: doc,
      selectionManager,
      executeCommand() { throw new Error('Protected layer'); },
    },
    onPromptChange: (p) => prompts.push(p),
  });

  // Empty selection -> enters interactive DELETE pick mode instead of failing silently
  assert.equal(mod.activateTool(CadModifyTool.DELETE), true);
  assert.equal(mod.activeTool, CadModifyTool.DELETE);
  assert.match(prompts.at(-1), /DELETE: Click entity to erase/i);
  mod.cancelTool();

  // Pre-selected entity whose delete fails -> returns error object instead of crashing
  selectionManager.select(['missing-or-protected']);
  const res = mod.deleteSelection();
  assert.equal(res.ok, false);
  assert.match(prompts.at(-1), /DELETE error/i);
});

test('CadAnnotateController isolates MTEXT and LEADER pending text and formats Imperial doc units', () => {
  const doc = new DxfDocument({ units: { insunits: 1 } });
  const prompts = [];
  const ann = new CadAnnotateController({
    cadSession: {
      hasDocument: () => true,
      document: doc,
      selectionManager: new SelectionManager(),
    },
    onPromptChange: (p) => prompts.push(p),
  });
  ann.setPendingText(CadAnnotateTool.MTEXT, 'PIPE NOTE');
  ann.setPendingText(CadAnnotateTool.LEADER, 'VALVE CALLOUT');
  assert.equal(ann.mtextText, 'PIPE NOTE');
  assert.equal(ann.leaderText, 'VALVE CALLOUT');
  assert.equal(ann._docUnit(), 'in');
  ann.activateTool(CadAnnotateTool.DIM_LINEAR);
  assert.match(prompts.at(-1), /DIM_LINEAR/i);
});

test('heatmap.js supports CAD line and point primitives alongside 3D meshes', () => {
  const src = readFileSync('js/ui/heatmap.js', 'utf8');
  assert.match(src, /export function applyCadHeatmap/);
  assert.match(src, /obj\.isLine.*obj\.isPoints/);
});
