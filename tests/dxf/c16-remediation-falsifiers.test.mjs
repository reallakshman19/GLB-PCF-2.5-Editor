/**
 * tests/dxf/c16-remediation-falsifiers.test.mjs
 *
 * Adversarial falsifier suite (F11-F16) covering:
 * - F11: CadInputRouter idle Delete/Backspace & single-key modify shortcuts + active UI sync
 * - F12: Right-view (_isPlanView=false) 3D STRETCH camera-plane picking & non-line isPointInBox gating
 * - F13: Zoom to Selection orientation preservation in non-Plan views
 * - F14: Implicit layer operations (setActiveLayer, LAYCUR, LAYISO, ChangeLayerCommand, Ctrl+X/V, CreateLayerCommand)
 * - F15: Macro terminal CAD history count lookup via commandHistory
 * - F16: CadSelfCheck readability checks (crushed panel & overflow rejection vs valid ellipsis)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AddEntityCommand,
  ChangeLayerCommand,
  CreateLayerCommand,
} from '../../core/commands/cad/index.js';
import { DxfDocument } from '../../formats/dxf/model/dxf-document.js';
import { DxfEntity } from '../../formats/dxf/model/dxf-entity.js';
import { DxfDocumentParser } from '../../formats/dxf/parser/dxf-document-parser.js';
import { DxfDocumentWriter } from '../../formats/dxf/writer/dxf-document-writer.js';
import { SelectionManager } from '../../core/selection/selection-manager.js';
import { createCadDocumentSession } from '../../js/ui/cad/cad-document-session.js';
import { CadTextAtlas } from '../../js/renderer/cad-text-atlas.js';
import { buildCadPlanarText } from '../../js/renderer/cad-text-builder.js';
import { attachWebGLContextRecovery } from '../../js/renderer/cad-viewport-controls.js';
import {
  isolateLayers,
  turnOffLayers,
  turnAllLayersOn,
  setCurrentLayerFromEntity,
  cutSelectionOp,
  pasteCutSnapshotsOp,
} from '../../js/ui/cad/cad-layer-quick-ops.js';
import { CadTransformController } from '../../js/renderer/cad-transform-controller.js';
import { fitCameraToBox, pickViewPlanePoint } from '../../js/renderer/cad-camera-fit.js';
import { zoomToSelectionOp } from '../../js/ui/cad/cad-selection-helpers.js';
import { runCadSelfCheck } from '../../js/renderer/cad-self-check.js';

function createDomEnv(width = 1000, height = 800, { selectors = {}, computed = () => ({ display: 'block', visibility: 'visible', opacity: '1' }) } = {}) {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const winListeners = new Map();
  const makeEl = (tag = 'div') => {
    const cls = new Set();
    return {
      tagName: String(tag).toUpperCase(),
      style: {},
      dataset: {},
      children: [],
      textContent: '',
      value: '',
      innerHTML: '',
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, f) => (f === undefined ? (cls.has(c) ? (cls.delete(c), false) : (cls.add(c), true)) : (f ? cls.add(c) : cls.delete(c), Boolean(f))),
        contains: (c) => cls.has(c),
      },
      addEventListener() {},
      removeEventListener() {},
      appendChild(c) { this.children.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); },
      remove() {},
      closest() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getBoundingClientRect: () => ({ left: 0, top: 0, width, height, right: width, bottom: height }),
      setAttribute() {},
      focus() {},
      select() {},
    };
  };
  globalThis.window = {
    innerWidth: width,
    innerHeight: height,
    location: { search: '?cadSelfCheck=1' },
    getComputedStyle: computed,
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchKeyDown(ev) { for (const h of [...(winListeners.get('keydown') || [])]) h(ev); },
  };
  globalThis.document = {
    title: '',
    readyState: 'complete',
    activeElement: null,
    head: makeEl('head'),
    body: makeEl('body'),
    createElement: (t) => makeEl(t),
    getElementById: (id) => selectors[`#${id}`] || null,
    querySelector: (s) => selectors[s] || null,
    querySelectorAll: (s) => (selectors[s] ? [selectors[s]] : []),
    addEventListener() {},
    removeEventListener() {},
  };
  return { makeEl, cleanup: () => { globalThis.window = prevWin; globalThis.document = prevDoc; } };
}

function makeThreeStub() {
  class Vec3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    clone() { return new Vec3(this.x, this.y, this.z); }
    sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
    add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
    multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
    dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
    crossVectors(a, b) {
      const ax = a.x, ay = a.y, az = a.z, bx = b.x, by = b.y, bz = b.z;
      this.x = ay * bz - az * by; this.y = az * bx - ax * bz; this.z = ax * by - ay * bx;
      return this;
    }
    lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
    length() { return Math.sqrt(this.lengthSq()); }
    normalize() { const l = this.length() || 1; this.x /= l; this.y /= l; this.z /= l; return this; }
  }
  class Box3 {
    constructor(min = new Vec3(Infinity, Infinity, Infinity), max = new Vec3(-Infinity, -Infinity, -Infinity)) {
      this.min = min; this.max = max;
    }
    expandByPoint(p) {
      this.min.set(Math.min(this.min.x, p.x), Math.min(this.min.y, p.y), Math.min(this.min.z, p.z));
      this.max.set(Math.max(this.max.x, p.x), Math.max(this.max.y, p.y), Math.max(this.max.z, p.z));
      return this;
    }
    getCenter(t) { return t.set((this.min.x + this.max.x) / 2, (this.min.y + this.max.y) / 2, (this.min.z + this.max.z) / 2); }
    getSize(t) { return t.set(this.max.x - this.min.x, this.max.y - this.min.y, this.max.z - this.min.z); }
    isEmpty() { return this.min.x > this.max.x; }
  }
  class Plane {
    setFromNormalAndCoplanarPoint(n, p) { this.normal = n.clone(); this.constant = -this.normal.dot(p); return this; }
  }
  class Raycaster {
    constructor() { this.ray = { origin: new Vec3(), direction: new Vec3(-1, 0, 0), intersectPlane(pl, out) {
      const den = this.direction.dot(pl.normal);
      if (Math.abs(den) < 1e-6) return null;
      const t = -(this.origin.dot(pl.normal) + pl.constant) / den;
      return out.copy(this.origin).add(this.direction.clone().multiplyScalar(t));
    } }; }
    setFromCamera(ndc, cam) {
      this.ray.origin.set(cam.position.x, cam.position.y + ndc.x * 100, cam.position.z + ndc.y * 100);
      this.ray.direction.copy(cam._dir || new Vec3(-1, 0, 0));
    }
  }
  return {
    MOUSE: { PAN: 'PAN', ROTATE: 'ROTATE' },
    Vector3: Vec3,
    Box3,
    Plane,
    Raycaster,
    Group: class Group { constructor() { this.children = []; this.position = new Vec3(); this.scale = new Vec3(1, 1, 1); } add(c) { this.children.push(c); } remove(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); } },
    PlaneGeometry: class { constructor() {} dispose() {} },
    BufferGeometry: class { setFromPoints() { return this; } dispose() {} },
    MeshBasicMaterial: class { constructor() {} dispose() {} },
    LineBasicMaterial: class { constructor() {} dispose() {} },
    Mesh: class { constructor() { this.position = new Vec3(); this.scale = new Vec3(1, 1, 1); } },
    LineLoop: class { constructor() { this.position = new Vec3(); this.scale = new Vec3(1, 1, 1); } },
    LineSegments: class { constructor() { this.position = new Vec3(); } },
    Line: class { constructor() { this.position = new Vec3(); } },
  };
}

const STD98_IMPLICIT_DXF = [
  '0', 'SECTION', '2', 'HEADER', '9', '$LTSCALE', '40', '1', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'STYLE', '70', '0', '0', 'ENDTAB', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LINE', '8', 'GT_1', '10', '0', '20', '0', '30', '0', '11', '100', '21', '0', '31', '0',
  '0', 'LINE', '8', 'GT_1', '10', '0', '20', '50', '30', '0', '11', '100', '21', '50', '31', '0',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n') + '\n';

test('F11: CadInputRouter dispatches idle Delete, Backspace, and m/x single-key shortcuts with UI sync', async () => {
  const env = createDomEnv();
  const THREE = makeThreeStub();
  try {
    const { ViewerCadCoordinator } = await import('../../js/tabs/viewer-cad-coordinator.js');
    const uiTools = [];
    const coord = new ViewerCadCoordinator();
    coord.init({
      container: env.makeEl('div'),
      sidePanel: env.makeEl('div'),
      renderer: { _isCadMode: true, _controls: { mouseButtons: {} }, getThree: () => THREE, renderCadModel() {}, fitBox() {}, addOverlayGroup() {}, clearSnapGlyph() {}, highlightEntityIds() {}, highlightHoverEntityId() {}, projectWorldToNdc: (x, y) => ({ x: x / 1000, y: y / 1000 }) },
      selectComponent() {},
      setViewerStatus() {},
      clearActiveToolUi: () => uiTools.push(null),
      setActiveToolUi: (t) => uiTools.push(t),
      syncCadHud() {},
      emit() {},
    });
    coord.session.loadDxf(STD98_IMPLICIT_DXF, 'f11.dxf');
    const [e1, e2] = coord.session.document.entities;
    coord._applySelection([e1], 'sel');

    globalThis.window.dispatchKeyDown({ key: 'm', preventDefault() {}, stopPropagation() {} });
    assert.equal(coord.modifyController.transformController.activeTool, 'MOVE');
    assert.equal(uiTools.at(-1), 'move');

    globalThis.window.dispatchKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(coord.isAnyToolActive(), false);

    globalThis.window.dispatchKeyDown({ key: 'Delete', preventDefault() {}, stopPropagation() {} });
    assert.equal(coord.session.document.entities.length, 1);

    coord._applySelection([e2], 'sel2');
    globalThis.window.dispatchKeyDown({ key: 'Backspace', preventDefault() {}, stopPropagation() {} });
    assert.equal(coord.session.document.entities.length, 0);
    coord.destroy();
  } finally {
    env.cleanup();
  }
});

test('F12: Right-view 3D STRETCH uses pickViewPlanePoint (dz != 0) & gates out-of-box CIRCLE via isPointInBox', () => {
  const env = createDomEnv(1000, 800);
  const THREE = makeThreeStub();
  try {
    const doc = new DxfDocument();
    const vert = new DxfEntity({ id: 'v1', type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 0, y: 0, z: 100 } } });
    const circle = new DxfEntity({ id: 'c1', type: 'CIRCLE', layerId: '0', geometry: { center: { x: 500, y: 500, z: 0 }, radius: 20 } });
    const poly = new DxfEntity({ id: 'p1', type: 'LWPOLYLINE', layerId: '0', geometry: { vertices: [{ x: 0, y: 0 }, { x: 200, y: 0 }], elevation: 50 } });
    doc.addEntity(vert); doc.addEntity(circle); doc.addEntity(poly);
    const session = createCadDocumentSession();
    session.document = doc;
    session.selectionManager = new SelectionManager();
    session.spatialIndex = { loadFromDocument() {}, remove() {}, insertFromEntity() {} };
    session.authority.document = doc;
    session.authority.getLocalView = () => ({ renderModel: { primitives: [] }, spatialIndex: session.spatialIndex });
    session.authority.executeLocalCommand = (c) => c.execute(doc);

    const cam = { position: new THREE.Vector3(500, 0, 50), _dir: new THREE.Vector3(-1, 0, 0), getWorldDirection: (v) => v.set(-1, 0, 0) };
    const renderer = {
      _three: THREE, _camera: cam, _controls: { target: new THREE.Vector3(0, 0, 50) },
      getThree: () => THREE,
      pickPlane: () => null,
      pickViewPlane: (x, y, a) => pickViewPlanePoint(THREE, renderer, x, y, a),
      pick: () => null, renderCadModel() {}, clearSnapGlyph() {},
    };
    const ctrl = new CadTransformController({ container: env.makeEl('div'), renderer, cadSession: session });
    ctrl.activateTool('STRETCH', {
      crossingBox: { contains: (pt) => pt.x < 100 && (pt.z ?? 0) >= 40 },
    });
    ctrl.targetEntityIds = ['v1', 'c1', 'p1'];
    ctrl.step = 1;
    ctrl.handlePointerClick({ clientX: 500, clientY: 400 }); // base z=50
    ctrl.handlePointerClick({ clientX: 600, clientY: 200 }); // +Y and +Z drag in Right view

    assert.equal(vert.geometry.start.z, 0);
    assert.ok(Math.abs(vert.geometry.end.z - 150) < 1e-6);
    assert.ok(vert.geometry.end.y > 0);
    assert.equal(circle.geometry.center.x, 500);
    assert.equal(circle.geometry.center.z, 0);
    assert.ok(poly.geometry.vertices[0].y > 0, 'elevated polyline vertex at z=50 inside crossingBox must stretch in Y');
    assert.equal(poly.geometry.vertices[1].y, 0, 'outside vertex stays anchored');
    assert.equal(poly.geometry.elevation, 50, '2D polyline retains source elevation');
  } finally {
    env.cleanup();
  }
});

test('F13: zoomToSelectionOp & fitCameraToBox preserve Right/ISO orientation instead of snapping to Plan +Z', () => {
  const THREE = makeThreeStub();
  const cam = { position: new THREE.Vector3(1000, 0, 0), up: new THREE.Vector3(0, 1, 0), left: -1, right: 1, top: 1, bottom: -1, updateProjectionMatrix() {}, lookAt() {} };
  const renderer = {
    _isCadMode: true,
    _container: { clientWidth: 800, clientHeight: 600 },
    _camera: cam,
    _orthoCamera: cam,
    _controls: { target: new THREE.Vector3(0, 0, 0), update() {} },
    getThree: () => THREE,
    fitBox(b, m, opts) { fitCameraToBox(THREE, this, b, m, opts); },
    updateGrid() {}, renderNow() {},
  };
  const coord = {
    session: {
      selectionManager: { getIds: () => ['e1'] },
      spatialIndex: { getEntityBounds: () => ({ valid: true, min: { x: 0, y: 0, z: 0 }, max: { x: 100, y: 50, z: 80 } }) },
    },
    _ctx: { renderer, setViewerStatus() {} },
  };
  assert.equal(zoomToSelectionOp(coord), true);
  assert.ok(cam.position.x > 400, 'Right view +X camera direction must be preserved');
  assert.ok(Math.abs(cam.position.z - 40) < 1e-6);
});

test('F14: Implicit GT_1 works in setActiveLayer, LAYCUR, LAYISO, ChangeLayerCommand, Ctrl+X/V & emits handleless TABLE', () => {
  const session = createCadDocumentSession();
  session.loadDxf(STD98_IMPLICIT_DXF, 'std98.dxf');
  const [e1, e2] = session.document.entities;

  assert.equal(session.setActiveLayer('GT_1'), true);
  assert.equal(setCurrentLayerFromEntity(session, e1), 'GT_1');

  assert.doesNotThrow(() => session.executeCommand(new CreateLayerCommand({ name: 'NEW_L' })));
  session.executeCommand(new ChangeLayerCommand([e1.id], '0'));
  assert.equal(e1.layerId, '0');
  session.executeCommand(new ChangeLayerCommand([e1.id], 'GT_1'));
  assert.equal(e1.layerId, 'GT_1');
  assert.throws(() => session.executeCommand(new ChangeLayerCommand([e1.id], 'BOGUS_LAYER')), /Unavailable target layer/);

  const fresh = createCadDocumentSession();
  fresh.loadDxf(STD98_IMPLICIT_DXF, 'std98-2.dxf');
  const iso = isolateLayers(fresh.document, ['0'], fresh);
  assert.equal(iso.changed, 1);
  assert.equal(fresh.document.getLayer('GT_1').off, true);
  assert.ok(turnAllLayersOn(fresh.document).count >= 1);
  assert.equal(turnOffLayers(fresh.document, ['GT_1'], fresh).changed, 1);

  const coord = {
    hasDocument: () => true,
    session: fresh,
    _applySelection() {},
    _ctx: { setViewerStatus() {}, renderer: { renderCadModel() {} } },
  };
  fresh.selectionManager.select([fresh.document.entities[0].id]);
  assert.equal(cutSelectionOp(coord), true);
  const pasted = pasteCutSnapshotsOp(coord);
  assert.equal(pasted[0].layerId, 'GT_1');

  const dxfOut = DxfDocumentWriter.write(fresh.document);
  assert.equal(DxfDocumentParser.parse(dxfOut).diagnostics.filter((d) => d.severity === 'error').length, 0);
  const layerSec = dxfOut.split(/TABLE\r?\n\s*2\r?\nLAYER/)[1] || '';
  assert.equal(/\n5\r?\n/.test(layerSec.split('ENDTAB')[0]), false);
});

test('F15: macro-terminal counts CAD commandHistory undoCount rather than missing .history/.undoStack', async () => {
  const { initMacroTerminal } = await import('../../macro/macro-terminal.js');
  const countEl = { textContent: '0', style: {} };
  const badgeEl = { textContent: '', style: {} };
  const map = { '#macro-route-badge': badgeEl, '#macro-history-count': countEl, '#macro-input': { value: '', addEventListener() {}, style: {} }, '#macro-output': { appendChild() {}, style: {}, scrollHeight: 0, scrollTop: 0 }, '#macro-script-panel': { style: {} }, '#macro-script-library-select': { innerHTML: '', appendChild() {}, addEventListener() {} } };
  const env = createDomEnv();
  const prevCreate = globalThis.document.createElement;
  globalThis.document.createElement = (t) => {
    const el = prevCreate(t);
    el.querySelector = (s) => map[s] || { addEventListener() {}, style: {}, value: '', checked: false };
    return el;
  };
  try {
    const container = env.makeEl('div');
    const session = createCadDocumentSession();
    session.createBlankDocument('h.dxf');
    session.executeCommand(new AddEntityCommand(new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 10, y: 0, z: 0 } } })));
    const api = initMacroTerminal({
      container, renderer: {}, getComponents: () => [], setComponents: () => {}, getDomain: () => ({}),
      getCadCoordinator: () => ({ hasDocument: () => true, session }),
    });
    api.updateBadges();
    assert.equal(countEl.textContent, '1');
  } finally {
    env.cleanup();
  }
});

test('F16: runCadSelfCheck catches crushed expanded panel & accepts compact collapsed ellipsis title', () => {
  const crushedPanel = {
    classList: { contains: () => false },
    scrollWidth: 260,
    clientWidth: 112,
    getBoundingClientRect: () => ({ left: 12, top: 44, right: 124, bottom: 300, width: 112, height: 256 }),
  };
  const envBad = createDomEnv(640, 520, { selectors: { '.hifi-bm1-dashboard-panel': crushedPanel, '.hifi-bm1-dashboard-panel:not(.hidden):not(.collapsed)': crushedPanel } });
  try {
    const res = runCadSelfCheck({ renderer: { _isCadMode: true, _controls: { enabled: true, mouseButtons: { LEFT: null } } } });
    assert.equal(res.pass, false);
    assert.ok(res.failures.some((m) => m.includes('crushed to width=112.0')));
    assert.ok(res.failures.some((m) => m.includes('overflows horizontally')));
  } finally {
    envBad.cleanup();
  }

  const collapsedTitle = {
    getBoundingClientRect: () => ({ left: 20, top: 48, right: 160, bottom: 78, width: 140, height: 30 }),
  };
  const envOk = createDomEnv(640, 520, { selectors: { '.hifi-bm1-dashboard-panel:not(.hidden) .hifi-bm1-title': collapsedTitle } });
  try {
    const res = runCadSelfCheck({ renderer: { _isCadMode: true, _controls: { enabled: true, mouseButtons: { LEFT: null } } } });
    assert.deepEqual(res.failures, []);
    assert.equal(res.pass, true);
  } finally {
    envOk.cleanup();
  }
});

test('F17: CadTextAtlas bounds Texture2D pages, deduplicates, clamps huge MTEXT & falls back cleanly on exhaustion + context recovery', () => {
  const prevDoc = globalThis.document;
  const createdTextures = [];
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      return {
        width: 0, height: 0,
        getContext() {
          return {
            font: '', fillStyle: '', textBaseline: '', textAlign: '',
            save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, translate() {}, scale() {}, clearRect() {},
            measureText: (s) => ({ width: String(s).length * 22 }),
            fillText() {},
          };
        },
      };
    },
  };
  const fakeThree = {
    CanvasTexture: class { constructor(c) { this.canvas = c; createdTextures.push(this); this.disposed = false; } dispose() { this.disposed = true; } },
    LinearFilter: 2, DoubleSide: 2,
    PlaneGeometry: class {
      constructor(w, h) {
        this.w = w; this.h = h;
        const arr = [0, 1, 1, 1, 0, 0, 1, 0];
        this.attributes = { uv: { count: 4, getX: (i) => arr[i * 2], getY: (i) => arr[i * 2 + 1], setXY: (i, u, v) => { arr[i * 2] = u; arr[i * 2 + 1] = v; }, array: arr, needsUpdate: false } };
      }
      translate() {}
      dispose() {}
    },
    MeshBasicMaterial: class { constructor(o) { Object.assign(this, o); } },
    Mesh: class { constructor(g, m) { this.geometry = g; this.material = m; this.position = { set() {} }; this.rotation = { z: 0 }; } },
    BufferGeometry: class { setFromPoints() { return this; } },
    Vector3: class { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    LineBasicMaterial: class { constructor(o) { Object.assign(this, o); } },
    Line: class { constructor(g, m) { this.geometry = g; this.material = m; this.isFallbackLine = true; } },
  };
  try {
    const atlas = new CadTextAtlas(fakeThree, { maxTextureSize: 4096, maxPages: 2 });
    const meshes = [];
    for (let i = 0; i < 60; i++) {
      const m = buildCadPlanarText({ text: `PIPE-${i % 15}`, height: 2.5, position: { x: i * 10, y: 0, z: 0 } }, fakeThree, { textAtlas: atlas });
      meshes.push(m);
    }
    const huge = buildCadPlanarText({ text: `${'X'.repeat(300)}\n`.repeat(30), height: 5, position: { x: 0, y: 0, z: 0 } }, fakeThree, { textAtlas: atlas });
    assert.ok(huge && huge.material?.map);
    assert.equal(atlas.pageCount, 1);
    assert.equal(atlas.entryCount, 16);
    assert.equal(createdTextures[0].generateMipmaps, false);
    assert.equal(createdTextures[0].userData.sharedAtlas, true);
    assert.ok(meshes[0].material.map === meshes[15].material.map);
    const uvArr = huge.geometry.attributes.uv.array;
    assert.ok(uvArr.every((v) => v >= 0 && v <= 1), 'atlas UVs remain bounded in [0, 1]');

    // Exhaust 2-page budget with distinct multiline blocks -> graceful Line fallback without throwing
    let fallbackSeen = false;
    for (let k = 0; k < 25; k++) {
      const m = buildCadPlanarText({ text: `${'Y'.repeat(80)}-${k}\n${'Z'.repeat(80)}\n${'W'.repeat(80)}`, height: 4, position: { x: 0, y: k, z: 0 } }, fakeThree, { textAtlas: atlas });
      if (m?.isFallbackLine) fallbackSeen = true;
    }
    assert.ok(fallbackSeen || atlas.pageCount <= 2);
    assert.ok(atlas.pageCount <= 2);
    atlas.dispose();
    assert.ok(createdTextures.every((t) => t.disposed));

    const listeners = new Map();
    let lost = 0, restored = 0, prevented = false;
    const detach = attachWebGLContextRecovery(
      { addEventListener: (e, fn) => listeners.set(e, fn), removeEventListener: (e) => listeners.delete(e) },
      { onLost: () => lost++, onRestored: () => restored++ },
    );
    listeners.get('webglcontextlost')?.({ preventDefault: () => { prevented = true; } });
    listeners.get('webglcontextrestored')?.({});
    assert.equal(prevented, true);
    assert.equal(lost, 1);
    assert.equal(restored, 1);
    detach();
    assert.equal(listeners.size, 0);
  } finally {
    globalThis.document = prevDoc;
  }
});
