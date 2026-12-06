/**
 * tests/dxf/c15-hardening-falsifiers.test.mjs
 *
 * Adversarial falsifier suite (F1-F10) covering systemic DXF layer closure,
 * single CadInputRouter Escape/Tab priority, Shift+Click over grips, viewport
 * lock preservation, deferred Space-pan release, true 3D/Front projected picking
 * & marquee geometry, lifecycle leak resistance, and CadSelfCheck invariants.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AddEntityCommand,
  BreakEntityCommand,
  CopyEntitiesCommand,
  FilletCommand,
  OffsetCommand,
} from '../../core/commands/cad/index.js';
import { DxfDocument } from '../../formats/dxf/model/dxf-document.js';
import { DxfEntity } from '../../formats/dxf/model/dxf-entity.js';
import { DxfDocumentParser } from '../../formats/dxf/parser/dxf-document-parser.js';
import { DxfDocumentWriter } from '../../formats/dxf/writer/dxf-document-writer.js';
import { DxfSpatialIndex } from '../../formats/dxf/spatial/dxf-spatial-index.js';
import { SelectionManager } from '../../core/selection/selection-manager.js';
import { createCadDocumentSession } from '../../js/ui/cad/cad-document-session.js';
import { CadLayerManager } from '../../js/ui/cad/cad-layer-manager.js';
import { CadMarqueeController } from '../../js/renderer/cad-marquee-controller.js';
import { CadGripController } from '../../js/renderer/cad-grip-controller.js';
import { installSpacePanArbitrator } from '../../js/renderer/cad-viewport-controls.js';
import { runCadSelfCheck } from '../../js/renderer/cad-self-check.js';

function createDomEnv(width = 1000, height = 800) {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;

  const winListeners = new Map();
  const docListeners = new Map();
  const byIdMap = new Map();

  const makeEl = (tag = 'div', id = null) => {
    const cls = new Set();
    const el = {
      tagName: String(tag).toUpperCase(),
      id: id || '',
      style: {},
      dataset: {},
      children: [],
      parentElement: null,
      textContent: '',
      value: '',
      _listeners: new Map(),
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, force) => {
          const on = force !== undefined ? Boolean(force) : !cls.has(c);
          if (on) cls.add(c); else cls.delete(c);
          return on;
        },
        contains: (c) => cls.has(c),
      },
      addEventListener(type, fn, capture = false) {
        this._listeners.set(`${type}:${Boolean(capture)}`, fn);
      },
      removeEventListener(type, fn, capture = false) {
        if (this._listeners.get(`${type}:${Boolean(capture)}`) === fn) {
          this._listeners.delete(`${type}:${Boolean(capture)}`);
        }
      },
      appendChild(child) {
        if (child) {
          child.parentElement = this;
          this.children.push(child);
        }
        return child;
      },
      removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) {
          this.children.splice(i, 1);
          child.parentElement = null;
        }
        return child;
      },
      remove() {
        this.parentElement?.removeChild(this);
      },
      contains(node) {
        return node === this || this.children.some((c) => c.contains?.(node));
      },
      closest() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 0, top: 0, width, height, right: width, bottom: height }; },
      setPointerCapture() {},
      releasePointerCapture() {},
      setAttribute() {},
      focus() {},
      select() {},
    };
    if (id) byIdMap.set(id, el);
    return el;
  };

  globalThis.window = {
    innerWidth: width,
    innerHeight: height,
    addEventListener(type, handler, capture = false) {
      const k = `${type}:${Boolean(capture)}`;
      if (!winListeners.has(k)) winListeners.set(k, new Set());
      winListeners.get(k).add(handler);
    },
    removeEventListener(type, handler, capture = false) {
      winListeners.get(`${type}:${Boolean(capture)}`)?.delete(handler);
    },
    dispatchKeyDown(ev) {
      for (const h of [...(winListeners.get('keydown:false') || []), ...(winListeners.get('keydown:true') || [])]) {
        h(ev);
      }
    },
    listenerCount() {
      let n = 0;
      for (const s of winListeners.values()) n += s.size;
      return n;
    },
  };

  globalThis.document = {
    title: '',
    readyState: 'complete',
    activeElement: null,
    head: makeEl('head'),
    body: makeEl('body'),
    createElement: (tag) => makeEl(tag),
    getElementById: (id) => byIdMap.get(id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, handler, capture = false) {
      docListeners.set(`${type}:${Boolean(capture)}`, handler);
    },
    removeEventListener(type, handler, capture = false) {
      if (docListeners.get(`${type}:${Boolean(capture)}`) === handler) docListeners.delete(`${type}:${Boolean(capture)}`);
    },
  };

  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

  const cleanup = () => {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
  };

  return { makeEl, byIdMap, winListeners, cleanup };
}

function createMockRenderer({
  planView = true,
  locked = false,
  project = (x, y) => ({ x: x / 1000, y: y / 1000 }),
  pickPlane = null,
} = {}) {
  const dirZ = planView ? -1 : 0;
  const dirY = planView ? 0 : 1;
  const THREE = {
    MOUSE: { PAN: 'PAN', ROTATE: 'ROTATE', DOLLY: 'DOLLY' },
    Vector3: class Vector3 {
      constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
      set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    },
    Group: class Group {
      constructor() { this.children = []; this.visible = true; this.position = { set() {} }; this.scale = { set() {} }; }
      add(c) { this.children.push(c); }
      remove(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); }
    },
    PlaneGeometry: class PlaneGeometry { constructor() {} dispose() {} },
    BufferGeometry: class BufferGeometry { setFromPoints() { return this; } dispose() {} },
    MeshBasicMaterial: class MeshBasicMaterial { constructor() { this.color = { setHex() {} }; } dispose() {} },
    LineBasicMaterial: class LineBasicMaterial { constructor() {} dispose() {} },
    Mesh: class Mesh {
      constructor(g, m) { this.geometry = g; this.material = m; this.position = { set() {} }; this.scale = { set() {} }; this.userData = {}; }
    },
    LineLoop: class LineLoop {
      constructor(g, m) { this.geometry = g; this.material = m; this.position = { set() {} }; this.scale = { set() {} }; this.userData = {}; }
    },
    LineSegments: class LineSegments {
      constructor(g, m) { this.geometry = g; this.material = m; this.position = { set() {} }; this.userData = {}; }
    },
    Line: class Line {
      constructor(g, m) { this.geometry = g; this.material = m; this.position = { set() {} }; this.userData = {}; }
    },
  };
  const controls = {
    enabled: !locked,
    mouseButtons: { LEFT: null, MIDDLE: 'PAN', RIGHT: 'PAN' },
    target: { x: 0, y: 0, z: 0 },
    listeners: new Map(),
    addEventListener(t, f) { this.listeners.set(t, f); },
    removeEventListener(t, f) { if (this.listeners.get(t) === f) this.listeners.delete(t); },
  };
  return {
    _isCadMode: true,
    _viewLocked: locked,
    _spacePanning: false,
    _labelsVisible: true,
    _activeHeatmapField: 'none',
    _controls: controls,
    _camera: {
      isOrthographicCamera: true,
      top: 500, bottom: -500, zoom: 1,
      position: { x: 0, y: 0, z: 500, distanceTo: () => 500 },
      getWorldDirection(v) { v.x = 0; v.y = dirY; v.z = dirZ; return v; },
    },
    _three: THREE,
    getThree: () => THREE,
    setSpacePanning(active) {
      this._spacePanning = Boolean(active);
      controls.mouseButtons.LEFT = active ? THREE.MOUSE.PAN : null;
    },
    setLocked(v) {
      this._viewLocked = Boolean(v);
      controls.enabled = !this._viewLocked;
    },
    pickPlane(ndcX, ndcY) {
      if (pickPlane) return pickPlane(ndcX, ndcY);
      if (!planView) return null;
      return { x: ndcX * 1000, y: ndcY * 1000, z: 0 };
    },
    projectWorldToNdc: project,
    pick: () => null,
    highlightEntityIds: () => 0,
    highlightHoverEntityId: () => 0,
    renderCadModel: () => {},
    addOverlayGroup: () => {},
    clearSnapGlyph: () => {},
  };
}

const IMPLICIT_LAYER_DXF = [
  '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1015', '9', '$HANDSEED', '5', '100', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LINE', '5', '20', '8', 'GT_1', '10', '0', '20', '0', '30', '0', '11', '100', '21', '0', '31', '0',
  '0', 'LINE', '5', '21', '8', 'GT_1', '10', '50', '20', '-50', '30', '0', '11', '50', '21', '50', '31', '0',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n') + '\n';

test('F1: Implicit DXF layers materialize atomically across OFFSET, FILLET, COPY, BREAK & undo cleanly', () => {
  const session = createCadDocumentSession();
  session.loadDxf(IMPLICIT_LAYER_DXF, 'implicit.dxf');
  assert.equal(session.document.getAllLayers().length, 0);
  const [e1, e2] = session.document.entities;

  const lm = new CadLayerManager({ cadSession: session });
  assert.ok(lm.getLayers().some((l) => l.name === 'GT_1' && l.implicit === true));

  session.executeCommand(new OffsetCommand({ entityId: e1.id, distance: 15, sidePoint: { x: 50, y: 20 } }));
  session.executeCommand(new FilletCommand({ entity1Id: e1.id, entity2Id: e2.id, radius: 5 }));
  session.executeCommand(new CopyEntitiesCommand([e1.id], 0, 200, 0));
  const extraLine = session.document.entities.find((e) => e.state?.generated && e.type === 'LINE');
  session.executeCommand(new BreakEntityCommand({ entityId: extraLine.id, point1: { x: 50, y: 200, z: 0 } }));

  const outBytes = DxfDocumentWriter.write(session.document);
  const outText = Buffer.from(outBytes).toString('utf8');
  const reparsed = DxfDocumentParser.parse(outText);
  assert.ok(reparsed.getLayer('GT_1'));
  assert.equal(reparsed.diagnostics.filter((d) => d.severity === 'error').length, 0);

  while (session.undo()) {}
  assert.equal(session.document.getAllLayers().length, 0);
});

test('F2: Brand-new dangling generated layer still fails closed (A03)', () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('blank.dxf');
  const badLine = new DxfEntity({
    type: 'LINE',
    layerId: 'BOGUS_LAYER',
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 10, y: 0, z: 0 } },
  });
  session.executeCommand(new AddEntityCommand(badLine));
  assert.throws(
    () => DxfDocumentWriter.write(session.document),
    /Dangling generated layer reference/i
  );
});

test('F3: Single Escape cancels STRETCH with active grips while preserving selection; second Escape clears', async () => {
  const env = createDomEnv();
  try {
    const { ViewerCadCoordinator } = await import('../../js/tabs/viewer-cad-coordinator.js');
    const container = env.makeEl('div');
    const sidePanel = env.makeEl('div');
    const renderer = createMockRenderer();
    const coord = new ViewerCadCoordinator();
    coord.init({
      container,
      sidePanel,
      renderer,
      selectComponent: () => {},
      setViewerStatus: () => {},
      clearActiveToolUi: () => {},
      setActiveToolUi: () => {},
      syncCadHud: () => {},
      emit: () => {},
    });
    coord.session.loadDxf(IMPLICIT_LAYER_DXF, 'stretch-esc.dxf');
    const ids = coord.session.document.entities.map((e) => e.id);
    coord._applySelection(coord.session.document.entities, 'Selected 2');
    assert.ok(coord.gripController.activeGrips.length > 0);

    coord.activateModifyTool('STRETCH');
    assert.equal(coord.modifyController.isToolActive(), true);

    globalThis.window.dispatchKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(coord.modifyController.isToolActive(), false);
    assert.equal(coord.session.selectionManager.count, ids.length);

    globalThis.window.dispatchKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(coord.session.selectionManager.count, 0);
    coord.destroy();
  } finally {
    env.cleanup();
  }
});

test('F4: Shift+Click directly over midpoint grip toggles selection without activating hot grip', () => {
  const env = createDomEnv();
  try {
    const container = env.makeEl('div');
    const doc = new DxfDocument();
    const line = new DxfEntity({
      id: 'l1',
      type: 'LINE',
      layerId: '0',
      geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 400, y: 0, z: 0 } },
    });
    doc.addEntity(line);
    const session = createCadDocumentSession();
    session.document = doc;
    session.selectionManager = new SelectionManager();
    session.spatialIndex = new DxfSpatialIndex();
    session.spatialIndex.loadFromDocument(doc);
    session.selectionManager.select(['l1']);

    const renderer = createMockRenderer({ project: (x, y) => ({ x: x / 1000, y: y / 1000 }) });
    const gripCtrl = new CadGripController({
      container,
      renderer,
      cadSession: session,
      standaloneKeyEvents: false,
      tolerancePx: 14,
    });
    gripCtrl.setSelectedEntities([line], doc);
    const midGrip = gripCtrl.activeGrips.find((g) => Math.abs(g.point.x - 200) < 1e-6);
    assert.ok(midGrip);

    // Midpoint at NDC (0.2, 0) on 1000x800 => screen (600, 400)
    gripCtrl.handlePointerMove({ clientX: 600, clientY: 400 });
    assert.equal(gripCtrl.hoveredGrip?.id, midGrip.id);

    const marqueeCtrl = new CadMarqueeController({
      container,
      renderer,
      cadSession: session,
      gripController: gripCtrl,
      standaloneKeyEvents: false,
    });

    const evDown = { button: 0, shiftKey: true, altKey: false, clientX: 600, clientY: 400, pointerId: 1 };
    gripCtrl.handlePointerDown(evDown);
    assert.equal(gripCtrl.isDragging, false);
    assert.equal(gripCtrl.hotGrips.length, 0);

    marqueeCtrl.handlePointerDown(evDown);
    assert.equal(marqueeCtrl.isDragging, true);
    marqueeCtrl.handlePointerUp({ button: 0, shiftKey: true, altKey: false, clientX: 600, clientY: 400, pointerId: 1 });
    assert.equal(session.selectionManager.count, 0);
    marqueeCtrl.destroy();
    gripCtrl.destroy();
  } finally {
    env.cleanup();
  }
});

test('F5: Escape grip abort never unlocks a locked viewport', () => {
  const env = createDomEnv();
  try {
    const container = env.makeEl('div');
    const renderer = createMockRenderer({ locked: true });
    const gripCtrl = new CadGripController({ container, renderer, standaloneKeyEvents: false });
    gripCtrl.isDragging = true;
    gripCtrl.draggedGrip = { id: 'g1', point: { x: 0, y: 0, z: 0 } };
    gripCtrl.originalSnapshot = { point: { x: 0, y: 0, z: 0 } };

    gripCtrl.handleKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(renderer._viewLocked, true);
    assert.equal(renderer._controls.enabled, false);
    gripCtrl.destroy();
  } finally {
    env.cleanup();
  }
});

test('F6: Releasing Space before pointerup preserves active LEFT PAN until pointerup', () => {
  const env = createDomEnv();
  try {
    const container = env.makeEl('div');
    const doc = new DxfDocument();
    const session = createCadDocumentSession();
    session.document = doc;
    const renderer = createMockRenderer();
    const arb = installSpacePanArbitrator({ container, renderer, cadSession: session });

    const onKeyDown = [...env.winListeners.get('keydown:false')][0];
    const onKeyUp = [...env.winListeners.get('keyup:false')][0];
    const onDown = container._listeners.get('pointerdown:true') || container._listeners.get('pointerdown:false');
    const onUp = [...(env.winListeners.get('pointerup:true') || env.winListeners.get('pointerup:false') || [])][0];

    onKeyDown({ code: 'Space', preventDefault() {} });
    assert.equal(renderer._controls.mouseButtons.LEFT, 'PAN');

    onDown({ button: 0, clientX: 200, clientY: 200 });
    onKeyUp({ code: 'Space' });
    assert.equal(renderer._controls.mouseButtons.LEFT, 'PAN');

    onUp({ button: 0, clientX: 280, clientY: 240 });
    assert.equal(renderer._controls.mouseButtons.LEFT, null);
    arb.destroy();
  } finally {
    env.cleanup();
  }
});

test('F7: Diagonal 3D line does not falsely match off-curve AABB corner in searchProjectedBox', () => {
  const doc = new DxfDocument();
  const diag = new DxfEntity({
    id: 'diag1',
    type: 'LINE',
    layerId: '0',
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 100, z: 100 } },
  });
  doc.addEntity(diag);
  const sp = new DxfSpatialIndex();
  sp.loadFromDocument(doc);
  const project = (x, y) => ({ x: x / 100, y: y / 100 });

  assert.deepEqual(
    sp.searchProjectedBox({ minX: 0.05, maxX: 0.25, minY: 0.75, maxY: 0.95 }, project, false),
    []
  );
  assert.deepEqual(
    sp.searchProjectedBox({ minX: 0.4, maxX: 0.6, minY: 0.4, maxY: 0.6 }, project, false),
    ['diag1']
  );
});

test('F8: Front view edge-on click selects vertical line at Z!=0 when pickPlane returns null', () => {
  const env = createDomEnv(1000, 800);
  try {
    const container = env.makeEl('div');
    const doc = new DxfDocument();
    const outer = new DxfEntity({
      id: 'outer',
      type: 'LINE',
      layerId: '0',
      geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 200, y: 0, z: 50 } },
    });
    const smallVert = new DxfEntity({
      id: 'vert1',
      type: 'LINE',
      layerId: '0',
      geometry: { start: { x: 100, y: 0, z: 10 }, end: { x: 100, y: 0, z: 40 } },
    });
    doc.addEntity(outer);
    doc.addEntity(smallVert);
    const session = createCadDocumentSession();
    session.document = doc;
    session.selectionManager = new SelectionManager();
    session.spatialIndex = new DxfSpatialIndex();
    session.spatialIndex.loadFromDocument(doc);

    const renderer = createMockRenderer({
      planView: false,
      project: (x, _y, z) => ({ x: x / 200 - 0.5, y: z / 100 }),
      pickPlane: () => null,
    });
    const marquee = new CadMarqueeController({ container, renderer, cadSession: session, standaloneKeyEvents: false });

    // Click projected midpoint of (100, 0, 25) => NDC (0, 0.25) => screen (500, 300)
    marquee.handlePointerDown({ button: 0, shiftKey: false, altKey: false, clientX: 500, clientY: 300, pointerId: 1 });
    marquee.handlePointerUp({ button: 0, shiftKey: false, altKey: false, clientX: 500, clientY: 300, pointerId: 1 });
    assert.deepEqual(session.selectionManager.getIds(), ['vert1']);
    marquee.destroy();
  } finally {
    env.cleanup();
  }
});

test('F9: Multi-cycle ViewerCadCoordinator init/destroy leaves zero leaked listeners or DOM children', async () => {
  const env = createDomEnv();
  try {
    const { ViewerCadCoordinator } = await import('../../js/tabs/viewer-cad-coordinator.js');
    const container = env.makeEl('div');
    const sidePanel = env.makeEl('div');
    const baselineWinListeners = globalThis.window.listenerCount();
    const renderer = createMockRenderer();

    for (let i = 0; i < 3; i++) {
      const coord = new ViewerCadCoordinator();
      coord.init({
        container,
        sidePanel,
        renderer,
        selectComponent: () => {},
        setViewerStatus: () => {},
        clearActiveToolUi: () => {},
        setActiveToolUi: () => {},
        syncCadHud: () => {},
        emit: () => {},
      });
      coord.session.loadDxf(IMPLICIT_LAYER_DXF, `cycle-${i}.dxf`);
      coord.contextMenu?.openAt?.({ clientX: 100, clientY: 100, target: container });
      coord.destroy();
      assert.equal(container.children.length, 0);
    }
    assert.equal(globalThis.window.listenerCount(), baselineWinListeners);
  } finally {
    env.cleanup();
  }
});

test('F10: runCadSelfCheck flags mouse/lock/popover authority violations cleanly', () => {
  const rend = createMockRenderer({ locked: true });
  rend._controls.mouseButtons.LEFT = 'PAN';
  rend._controls.enabled = true;
  const res = runCadSelfCheck({ renderer: rend });
  assert.equal(res.pass, false);
  assert.ok(res.failures.some((m) => m.includes('CAD mouse authority')));
  assert.ok(res.failures.some((m) => m.includes('Lock authority')));
});
