/**
 * tests/cad-alpha-phase1.smoke.mjs
 *
 * Smoke tests for Alpha Phase 1 (P0 Stabilization):
 * 1. CadDocumentSession dirty tracking across execute/undo/redo/save + IncrementalUpdater parity.
 * 2. Viewer UI Bindings: exact-byte Uint8Array DXF file reading (ANSI_1252 codepage preserved),
 *    drag-and-drop DXF/GLB dispatch, dirty discard guard, and live canvas pointermove cursor coords.
 * 3. Multiline MTEXT rendering in buildCadPlanarText (\n line splits, dynamic canvas height, line alignment).
 * 4. SceneRenderer.pick() zoom-aware orthographic threshold contract.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { AddEntityCommand, MoveEntitiesCommand, CreateLayerCommand } from '../core/commands/cad/index.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';
import { createViewerUiStore } from '../js/ui/viewer-ui-state.js';
import { initViewerUiBindings } from '../js/ui/viewer-ui-bindings.js';
import { VIEWER_UI_IDS } from '../js/ui/viewer-ui-contract.js';
import { buildCadPlanarText } from '../js/renderer/cad-text-builder.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('Alpha Phase 1: CadDocumentSession dirty lifecycle & IncrementalUpdater reconciliation', () => {
  const session = createCadDocumentSession();
  const events = [];
  session.subscribe((ev) => events.push({ reason: ev.reason, dirty: Boolean(ev.dirty) }));

  session.createBlankDocument('alpha-test.dxf');
  assert.equal(session.isDirty(), false);

  const line = new DxfEntity({
    type: 'LINE',
    layerId: '0',
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 1000, y: 0, z: 0 } },
  });
  session.executeCommand(new AddEntityCommand(line));
  assert.equal(session.isDirty(), true);
  assert.equal(session.renderModel.primitives.length, 1);

  const addedId = line.id;
  session.executeCommand(new MoveEntitiesCommand([addedId], 250, 500));
  assert.equal(session.isDirty(), true);
  const movedPrim = session.getRenderPrimitive(addedId);
  assert.ok(movedPrim, 'IncrementalUpdater must retain moved primitive');
  assert.equal(movedPrim.start.x, 250);
  assert.equal(movedPrim.end.y, 500);

  // Spatial index reflects incremental move
  const hitsAfterMove = session.spatialIndex.searchPoint(750, 500, 20);
  assert.ok(hitsAfterMove.includes(addedId));

  // Save clears dirty flag; subsequent edit marks dirty again; undo back to save clears dirty
  session.saveDxf();
  assert.equal(session.isDirty(), false);

  session.executeCommand(new MoveEntitiesCommand([addedId], 50, 0));
  assert.equal(session.isDirty(), true);

  session.undo();
  assert.equal(session.isDirty(), false, 'Undo back to saved contentStateId clears dirty');

  session.redo();
  assert.equal(session.isDirty(), true, 'Redo away from saved state restores dirty');

  // Layer creation falls back cleanly without breaking renderModel/layerTables
  session.executeCommand(new CreateLayerCommand({ name: 'PIPING_A1', colorIndex: 3 }));
  assert.ok(session.document.getLayer('PIPING_A1'));
  assert.ok(events.some((e) => e.reason === 'save' && e.dirty === false));
});

test('Alpha Phase 1: Exact-byte DXF file input, drag-drop, dirty guard, and live cursor coords', async () => {
  const elements = new Map();
  const makeEl = (id) => {
    const listeners = new Map();
    const classes = new Set();
    const el = {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      checked: false,
      style: {},
      classList: {
        toggle(cls, force) {
          if (force === undefined) {
            if (classes.has(cls)) classes.delete(cls); else classes.add(cls);
          } else if (force) classes.add(cls);
          else classes.delete(cls);
          return classes.has(cls);
        },
        contains: (cls) => classes.has(cls),
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      async dispatchEvent(ev) {
        for (const fn of [...(listeners.get(ev.type) || [])]) {
          await fn(ev);
        }
      },
      getBoundingClientRect() {
        return { left: 100, top: 50, width: 400, height: 200 };
      },
      click() {},
    };
    elements.set(id, el);
    return el;
  };

  Object.values(VIEWER_UI_IDS).forEach((id) => makeEl(id));
  const winListeners = new Map();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  globalThis.document = {
    getElementById: (id) => elements.get(id) || null,
    querySelectorAll: () => [],
  };
  globalThis.window = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    confirm: () => false,
  };

  try {
    const opened = [];
    const cursorEvents = [];
    let dirtyFlag = false;
    let newCalled = 0;

    const store = createViewerUiStore();
    const bindings = initViewerUiBindings({
      store,
      isDirty: () => dirtyFlag,
      onNewDxf: () => { newCalled++; },
      onOpenTextModel: async (payload, name) => { opened.push({ payload, name }); },
      onPointerMoveCanvas: (ndcX, ndcY) => {
        cursorEvents.push({ ndcX, ndcY });
        bindings.setCursorPoint({ x: ndcX * 1000, y: ndcY * 500, z: 0 });
      },
    });

    // 1. Live cursor coordinate updates from canvas pointermove
    const canvasEl = elements.get(VIEWER_UI_IDS.canvas);
    await canvasEl.dispatchEvent({ type: 'pointermove', clientX: 300, clientY: 150 });
    assert.equal(cursorEvents.length, 1);
    assert.equal(cursorEvents[0].ndcX, 0);
    assert.equal(cursorEvents[0].ndcY, 0);
    await canvasEl.dispatchEvent({ type: 'pointermove', clientX: 500, clientY: 50 });
    assert.equal(elements.get(VIEWER_UI_IDS.cursorCoord).textContent, 'X 1000.0  Y 500.0  Z 0.0');

    // 2. Non-UTF-8 ANSI_1252 DXF preserves exact Uint8Array bytes on file change
    const asciiPart1 = '0\nSECTION\n2\nHEADER\n9\n$DWGCODEPAGE\n1\nANSI_1252\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nTEXT\n8\n0\n10\n0\n20\n0\n40\n10\n1\nCaf';
    const asciiPart2 = '\n0\nENDSEC\n0\nEOF\n';
    const latin1Bytes = new Uint8Array([
      ...Buffer.from(asciiPart1, 'latin1'),
      0xE9, // 'é' in Windows-1252 (invalid single byte in UTF-8)
      ...Buffer.from(asciiPart2, 'latin1'),
    ]);

    const pcfInput = elements.get(VIEWER_UI_IDS.pcfInput);
    await pcfInput.dispatchEvent({
      type: 'change',
      target: {
        value: 'C:\\fakepath\\legacy.dxf',
        files: [{
          name: 'legacy.dxf',
          async arrayBuffer() { return latin1Bytes.buffer; },
        }],
      },
    });
    assert.equal(opened.length, 1);
    assert.ok(opened[0].payload instanceof Uint8Array, 'DXF upload should preserve raw Uint8Array bytes');
    const parsed = DxfDocumentParser.parse(opened[0].payload, { fileName: opened[0].name });
    assert.equal(parsed.source.byteFidelity, 'exact-input-bytes');
    assert.equal(parsed.source.encoding, 'windows-1252');
    assert.equal(parsed.entities[0].attributes.text, 'Café');

    // 3. Dirty guard blocks New 2D when confirm returns false, allows when true
    dirtyFlag = true;
    await elements.get(VIEWER_UI_IDS.newDxf).dispatchEvent({ type: 'click' });
    assert.equal(newCalled, 0, 'Dirty guard should cancel New 2D when user declines confirm');

    let defaultPrevented = false;
    for (const fn of winListeners.get('beforeunload') || []) {
      fn({ preventDefault() { defaultPrevented = true; }, returnValue: undefined });
    }
    assert.equal(defaultPrevented, true, 'beforeunload should prevent unload while dirty');

    globalThis.window.confirm = () => true;
    await elements.get(VIEWER_UI_IDS.newDxf).dispatchEvent({ type: 'click' });
    assert.equal(newCalled, 1);

    // 4. Canvas drag-and-drop opens dropped .dxf as Uint8Array
    dirtyFlag = false;
    await canvasEl.dispatchEvent({
      type: 'drop',
      preventDefault() {},
      dataTransfer: {
        files: [{
          name: 'dropped.dxf',
          async arrayBuffer() { return latin1Bytes.buffer; },
        }],
      },
    });
    assert.equal(opened.length, 2);
    assert.equal(opened[1].name, 'dropped.dxf');
    assert.ok(opened[1].payload instanceof Uint8Array);

    bindings.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Alpha Phase 1: Multiline buildCadPlanarText renders multiple lines cleanly', () => {
  const drawCalls = [];
  let createdCanvas = null;
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      createdCanvas = {
        width: 0,
        height: 0,
        getContext() {
          return {
            font: '',
            fillStyle: '',
            textBaseline: '',
            textAlign: '',
            measureText: (s) => ({ width: String(s).length * 40 }),
            fillText: (str, x, y) => drawCalls.push({ str, x, y }),
          };
        },
      };
      return createdCanvas;
    },
  };

  class FakePlaneGeo {
    constructor(w, h) { this.w = w; this.h = h; this.translated = null; }
    translate(x, y, z) { this.translated = { x, y, z }; }
  }
  const fakeThree = {
    CanvasTexture: class { constructor(c) { this.canvas = c; } },
    LinearMipmapLinearFilter: 1,
    LinearFilter: 2,
    PlaneGeometry: FakePlaneGeo,
    MeshBasicMaterial: class { constructor(o) { Object.assign(this, o); } },
    DoubleSide: 2,
    Mesh: class {
      constructor(geometry, material) {
        this.geometry = geometry;
        this.material = material;
        this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
        this.rotation = { z: 0 };
      }
    },
  };

  try {
    const singleMesh = buildCadPlanarText({
      text: 'SINGLE LINE',
      height: 100,
      position: { x: 0, y: 0, z: 0 },
    }, fakeThree);
    const multiMesh = buildCadPlanarText({
      text: 'FIRST LINE\nSECOND LINE\nTHIRD LINE',
      height: 100,
      position: { x: 10, y: 20, z: 0 },
    }, fakeThree);

    assert.equal(drawCalls.length, 4);
    assert.deepEqual(drawCalls.slice(1).map((c) => c.str), ['FIRST LINE', 'SECOND LINE', 'THIRD LINE']);
    assert.ok(drawCalls[2].y > drawCalls[1].y && drawCalls[3].y > drawCalls[2].y);
    assert.ok(multiMesh.geometry.h > singleMesh.geometry.h * 2, 'Multiline text quad height scales across lines');
    assert.ok(createdCanvas.height >= 376);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Alpha Phase 1: SceneRenderer.pick scales orthographic threshold by camera zoom', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../js/renderer/scene-renderer.js'), 'utf8');
  assert.match(src, /this\._camera\?\.zoom\s*\|\|\s*1/);
  assert.match(src, /raycaster\.params\.Points\.threshold/);
});
