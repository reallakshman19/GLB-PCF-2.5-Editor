import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createCadDocumentSession } from '../../js/ui/cad/cad-document-session.js';
import { DxfEntity } from '../../formats/dxf/model/dxf-entity.js';
import { CadDraftController, CadDraftTool } from '../../js/renderer/cad-draft-controller.js';
import { CadModifyController } from '../../js/renderer/cad-modify-controller.js';
import { CadAnnotateController } from '../../js/renderer/cad-annotate-controller.js';
import { CadInsertController } from '../../js/renderer/cad-insert-controller.js';
import { CadBreakJoinController } from '../../js/renderer/cad-break-join-controller.js';
import { CadRoutingModifyController } from '../../js/renderer/cad-routing-modify-controller.js';
import { buildHudPreviewObject } from '../../js/renderer/hud-preview-builder.js';
import { fitCameraToBox, syncOrthoFrustum } from '../../js/renderer/cad-camera-fit.js';
import { pickCadEntityAtEvent } from '../../js/renderer/cad-entity-pick.js';
import { installCadTextDblClickEditor } from '../../js/ui/cad/cad-text-edit-helper.js';
import { formatCadInspectorSections } from '../../js/ui/cad/cad-inspector-adapter.js';
import { CadInspectorController } from '../../js/ui/cad/cad-inspector-controller.js';
import { CadCommandBar } from '../../js/ui/cad/cad-command-bar.js';
import { executeHudCadAction } from '../../hud/hud-cad-actions.js';
import { patchHudRoot, renderCadSpecHtml } from '../../hud/hud-dom-patch.js';
import { runCadSelfCheck } from '../../js/renderer/cad-self-check.js';
import { createHudOrchestrator } from '../../hud/hud-orchestrator.js';
import { createHudCadBridge } from '../../hud/hud-cad-bridge.js';
import { buildCadToolViewSpec, formatToolMacroPreview } from '../../hud/hud-cad-schema.js';
import { executeMacroScriptReport } from '../../macro/macro-engine.js';
import { VIEWER_UI_IDS } from '../../js/ui/viewer-ui-contract.js';

function makeMinimalFakeThree() {
  class V3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
    add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
    multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
    subVectors(a, b) { this.x = a.x - b.x; this.y = a.y - b.y; this.z = a.z - b.z; return this; }
    addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
    lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
    length() { return Math.sqrt(this.lengthSq()); }
    normalize() { const l = this.length() || 1; this.x /= l; this.y /= l; this.z /= l; return this; }
    crossVectors(a, b) {
      return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
    }
    dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
    clone() { return new V3(this.x, this.y, this.z); }
  }
  class Group { constructor() { this.children = []; this.visible = true; } add(o) { this.children.push(o); } remove(o) { this.children = this.children.filter((c) => c !== o); } }
  class BufferGeometry { setFromPoints() { return this; } setAttribute() {} dispose() {} }
  class LineBasicMaterial { constructor(o = {}) { Object.assign(this, o); } dispose() {} }
  class Line { constructor(g, m) { this.geometry = g; this.material = m; } }
  class LineLoop extends Line {}
  class LineSegments extends Line {}
  class MeshBasicMaterial { constructor(o = {}) { Object.assign(this, o); } dispose() {} }
  class SphereGeometry { dispose() {} }
  class Mesh { constructor(g, m) { this.geometry = g; this.material = m; this.position = new V3(); this.rotation = { z: 0 }; } }
  class Box3 {
    constructor(min = new V3(Infinity, Infinity, Infinity), max = new V3(-Infinity, -Infinity, -Infinity)) { this.min = min; this.max = max; }
    isEmpty() { return this.min.x > this.max.x; }
    getCenter(t = new V3()) { return t.set((this.min.x + this.max.x) / 2, (this.min.y + this.max.y) / 2, (this.min.z + this.max.z) / 2); }
    getSize(t = new V3()) { return t.set(this.max.x - this.min.x, this.max.y - this.min.y, this.max.z - this.min.z); }
  }
  return { Vector3: V3, Box3, Group, BufferGeometry, Float32BufferAttribute: class {}, LineBasicMaterial, Line, LineLoop, LineSegments, MeshBasicMaterial, SphereGeometry, Mesh, DoubleSide: 2 };
}

test('F17: Draw click-1 preview, small-scale circle/arc, ellipse click-1 axis, SceneRenderer _animate & controller getThree()', () => {
  const srSrc = fs.readFileSync(path.resolve('js/renderer/scene-renderer.js'), 'utf8');
  assert.match(srSrc, /this\._previewOwner !== 'cad-draft'/, 'SceneRenderer._animate skips wiping cad-draft previews');
  assert.match(srSrc, /!\(this\._isCadMode && hudState\?\.mode === 'cad-tool'\)/, 'SceneRenderer._animate skips wiping cad-tool HUD state');

  const THREE = makeMinimalFakeThree();
  const smallCircle = buildHudPreviewObject({ visible: true, mode: 'circle-draw', draftPoints: [{ x: 0, y: 0, z: 0 }], currentPreviewPoint: { x: 0.4, y: 0, z: 0 } }, THREE, true);
  assert.ok(smallCircle, 'circle-draw radius=0.4 must render preview');
  const smallArc = buildHudPreviewObject({ visible: true, mode: 'arc-draw', draftPoints: [{ x: 0, y: 0, z: 0 }, { x: 0.4, y: 0, z: 0 }], currentPreviewPoint: { x: 0, y: 0.4, z: 0 } }, THREE, true);
  assert.ok(smallArc, 'arc-draw radius=0.4 must render preview');
  const elAxis = buildHudPreviewObject({ visible: true, mode: 'ellipse-draw', draftPoints: [{ x: 0, y: 0, z: 0 }], currentPreviewPoint: { x: 500, y: 0, z: 0 } }, THREE, true);
  assert.ok(elAxis, 'ellipse-draw axis line must render preview');

  const session = createCadDocumentSession();
  session.createBlankDocument('f17.dxf');
  const previews = [];
  const prompts = [];
  const mockRenderer = {
    getThree: () => THREE,
    addOverlayGroup: () => {},
    renderNow: () => {},
    renderCadModel: () => {},
    updateHudPreview: (st) => previews.push(st),
    clearSnapGlyph: () => {},
  };

  const draft = new CadDraftController({ cadSession: session, renderer: mockRenderer, onPromptChange: (p) => prompts.push(p), standaloneKeyEvents: false });
  draft.activateTool(CadDraftTool.ARC);
  draft.handlePointClick({ x: 0, y: 0, z: 0 });
  assert.equal(previews.at(-1)?.owner, 'cad-draft', 'First click emits cad-draft preview');
  draft.currentPreviewPoint = { x: 100, y: 0, z: 0 };
  draft._onPointerMove = draft._onPointerMove; // prompt verified in handlePointClick + move
  assert.match(prompts.at(-1), /start point/i);
  draft.handlePointClick({ x: 0, y: 0, z: 0 });
  assert.match(prompts.at(-1), /differ from center/i, 'ARC must guard coincident start point');

  draft.activateTool(CadDraftTool.POLYLINE);
  draft.handlePointClick({ x: 0, y: 0, z: 0 });
  draft.handlePointClick({ x: 500, y: 0, z: 0 });
  assert.equal(draft.commitActiveChain(false), true, 'commitActiveChain returns true when entity committed');
  assert.equal(draft.commitActiveChain(false), false, 'commitActiveChain returns false when inactive');

  const ann = new CadAnnotateController({ cadSession: session, renderer: mockRenderer, standaloneKeyEvents: false });
  const ins = new CadInsertController({ cadSession: session, renderer: mockRenderer, standaloneKeyEvents: false });
  const brk = new CadBreakJoinController({ cadSession: session, renderer: mockRenderer });
  const rmod = new CadRoutingModifyController({ cadSession: session, renderer: mockRenderer });
  for (const [name, c, key] of [['annotate', ann, '_previewGroup'], ['insert', ins, '_overlayGroup'], ['breakJoin', brk, '_markerGroup'], ['routingModify', rmod, '_markerGroup']]) {
    assert.ok(c.THREE, `${name} resolved THREE from renderer.getThree()`);
    assert.ok(c[key], `${name} built ${key}`);
  }
});

test('F18: Camera zoom=1 reset, wheel damping flush & non-plan 3D frustum projection on Front/Right/Iso', () => {
  const THREE = makeMinimalFakeThree();
  const box = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1000, 500, 0));
  const orthoCam = { isOrthographicCamera: true, zoom: 3.42, left: -1, right: 1, top: 1, bottom: -1, near: 0.1, far: 1e6, position: new THREE.Vector3(0, 0, 5000), up: new THREE.Vector3(0, 1, 0), updateProjectionMatrix() {}, lookAt() {} };
  const controls = { target: new THREE.Vector3(), enableDamping: true, update() { this._updated = (this._updated || 0) + 1; } };
  const renderer = {
    _orthoCamera: orthoCam,
    _camera: orthoCam,
    _controls: controls,
    _perspectiveCamera: { fov: 45, position: new THREE.Vector3(0, -100, 5000), near: 0.1, far: 100, updateProjectionMatrix() {}, lookAt() {} },
    _container: { clientWidth: 1000, clientHeight: 800 },
    getThree: () => THREE,
    updateGrid() {},
    renderNow() {},
  };

  syncOrthoFrustum(renderer, 500);
  assert.equal(orthoCam.zoom, 1, 'syncOrthoFrustum resets stale ortho zoom to 1');

  orthoCam.zoom = 0.29;
  fitCameraToBox(THREE, renderer, box, 0.1);
  assert.equal(orthoCam.zoom, 1, 'fitCameraToBox resets zoom=1 and flushes controls');
  assert.ok(controls.enableDamping === true, 'enableDamping restored after settle');

  // Front view (camera on -Y axis looking +Y, Z-up): X span = 1000, Z span = 0 (clamped to >=1)
  orthoCam.position.set(500, -5000, 0);
  orthoCam.up.set(0, 0, 1);
  orthoCam.zoom = 11.7;
  fitCameraToBox(THREE, renderer, box, 0.1, { preserveOrientation: true });
  assert.equal(orthoCam.zoom, 1);
  assert.ok(orthoCam.right - orthoCam.left >= 1000 && orthoCam.top - orthoCam.bottom >= 1, 'Front view projects X and Z non-degenerately');
});

test('F19: Double-click MTEXT inline editor & Inspector RAY/XLINE + single-entity Delete Selected', () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('f19.dxf');
  const ray = new DxfEntity({ type: 'RAY', layerId: '0', geometry: { point: { x: 1, y: 2, z: 0 }, direction: { x: 1, y: 0, z: 0 } } });
  const mtext = new DxfEntity({ type: 'MTEXT', layerId: '0', geometry: { insertionPoint: { x: 50, y: 60, z: 0 } }, attributes: { text: 'OLD TEXT', height: 220 } });
  session.document.addEntity(ray);
  session.document.addEntity(mtext);
  session.spatialIndex.loadFromDocument(session.document);

  const raySections = formatCadInspectorSections(ray, null, session.document);
  assert.ok(raySections.flatMap((s) => s.rows || []).some((r) => r.label === 'Origin'), 'Inspector formats RAY without ReferenceError: g is not defined');

  const hit = pickCadEntityAtEvent({
    ev: { clientX: 50, clientY: 60 },
    container: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }) },
    cadSession: session,
    renderer: { _isPlanView: true, pickPlane: () => ({ x: 50, y: 60, z: 0 }) },
  });
  assert.equal(hit?.id, mtext.id, 'pickCadEntityAtEvent resolves MTEXT in plan view');

  const dblListeners = new Map();
  let promptOpened = null;
  const mockContainer = { addEventListener: (t, fn) => dblListeners.set(t, fn), removeEventListener: (t) => dblListeners.delete(t), getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }) };
  const coord = {
    hasDocument: () => true,
    session,
    isAnyToolActive: () => false,
    modifyController: { cancelTool() {} },
    hoverController: null,
    _textEditPrompt: { open: (opts) => { promptOpened = opts; }, close() {} },
    _applySelection() {},
    _ctx: { container: mockContainer, renderer: { _isPlanView: true, pickPlane: () => ({ x: 50, y: 60, z: 0 }), renderCadModel() {}, highlightEntityIds() {} }, setViewerStatus() {} },
  };
  const detach = installCadTextDblClickEditor({ container: mockContainer, coordinator: coord, renderer: coord._ctx.renderer });
  dblListeners.get('dblclick')({ button: 0, clientX: 50, clientY: 60, target: {}, preventDefault() {}, stopPropagation() {} });
  assert.equal(promptOpened?.initialText, 'OLD TEXT');
  promptOpened.onCommit('NEW TEXT');
  assert.equal(session.getEntity(mtext.id).attributes.text, 'NEW TEXT', 'Double-click inline commit mutates MTEXT');
  detach();

  // Inspector single-entity Delete Selected button
  const appended = [];
  const makeNode = (tag) => ({
    tagName: String(tag).toUpperCase(), style: {}, className: '', classList: { add() {}, remove() {}, toggle() {} },
    children: [], textContent: '', value: '', type: '', selected: false,
    setAttribute() {}, getAttribute: () => null, addEventListener() {}, appendChild(c) { this.children.push(c); return c; },
  });
  const fakeContainer = { innerHTML: '', classList: { add() {}, remove() {}, toggle() {} }, appendChild: (el) => { appended.push(el); return el; }, querySelectorAll: () => [] };
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: makeNode };
  try {
    const ctrl = new CadInspectorController({ container: fakeContainer, cadSession: session });
    ctrl.renderSelection([mtext]);
    const btns = [];
    const walkBtns = (n) => { if (!n) return; if (n.tagName === 'BUTTON') btns.push(n); for (const c of n.children || []) walkBtns(c); };
    appended.forEach(walkBtns);
    assert.ok(btns.some((b) => String(b.textContent).includes('Delete Selected')), 'Single-entity inspector shows Delete Selected');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('F20 & F21: Delete sync, Command Bar E=EXTEND/B=BREAK/D=DELETE, HUD non-CAD reset, RAY/XLINE/STRETCH macros', () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('f20.dxf');
  const l1 = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 500, y: 0, z: 0 } } });
  const cOut = new DxfEntity({ type: 'CIRCLE', layerId: '0', geometry: { center: { x: -500, y: -500, z: 0 }, radius: 100 } });
  session.document.addEntity(l1);
  session.document.addEntity(cOut);
  session.spatialIndex.loadFromDocument(session.document);

  let highlighted = ['stale'];
  let clearedSnap = 0;
  const mod = new CadModifyController({ cadSession: session, renderer: { renderCadModel() {}, highlightEntityIds: (ids) => { highlighted = ids; }, clearSnapGlyph: () => { clearedSnap++; } } });
  session.selectionManager.select([l1.id]);
  const delRes = mod.deleteSelection();
  assert.equal(delRes?.ok, true);
  assert.deepEqual(highlighted, [], 'deleteSelection clears renderer highlightEntityIds');
  assert.ok(clearedSnap >= 1, 'deleteSelection clears snap glyph');

  const toolCalls = [];
  const bar = new CadCommandBar({ coordinator: { hasDocument: () => true, activateModifyTool: (t) => toolCalls.push(t) } });
  bar.submit('E'); bar.submit('B'); bar.submit('D');
  assert.deepEqual(toolCalls, ['EXTEND', 'BREAK', 'DELETE']);
  bar.destroy();

  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.ok(html.includes(`id="${VIEWER_UI_IDS.toolBlock}"`), 'index.html restores #hifi-tool-block');
  assert.ok(html.includes('data-hifi-tool="auto-bend"'), 'Auto bend has data-hifi-tool');

  // Non-CAD -> CAD reset via hud-orchestrator setCadStatus
  const fakeWinListeners = {};
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  globalThis.window = { addEventListener: (k, f) => { fakeWinListeners[k] = f; }, removeEventListener() {} };
  globalThis.document = {
    createElement: () => ({ style: {}, className: '', dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {}, remove() {}, contains: () => false, querySelector: () => null, querySelectorAll: () => [] }),
    addEventListener() {}, removeEventListener() {},
  };
  try {
    const hud = createHudOrchestrator({ container: { appendChild() {}, addEventListener() {}, removeEventListener() {} }, shellApi: { renderer: { clearSnapGlyph() {} }, getRouteEngine: () => null } });
    hud.activateModifyTool('DELETE');
    assert.equal(hud.getState().mode, 'modify-tool');
    hud.setCadStatus('', null);
    assert.equal(hud.getState().mode, 'idle', 'Entering CAD clears stale non-CAD modify-tool HUD state');
    hud.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }

  // Macro fixes: RAY, XLINE, MTEXT H= before coord, STRETCH BOX skips out-of-box circle
  const report = executeMacroScriptReport([
    'RAY 0,0 1000,0',
    'XLINE 0,50 100,50',
    'MTEXT H=240 20,30 "TAG=A1"',
  ].join('\n'), { workingOrigin: { x: 0, y: 0, z: 0 }, lastPoint: null, lastEntities: [], cadSession: session });
  assert.equal(report.ok, true, `Macro failed: ${JSON.stringify(report.results)}`);
  assert.ok(session.document.entities.some((e) => e.type === 'RAY'));
  assert.ok(session.document.entities.some((e) => e.type === 'XLINE'));
  const mt = session.document.entities.find((e) => e.type === 'MTEXT');
  assert.equal(mt.attributes.text, 'TAG=A1');

  session.selectionManager.select([cOut.id]);
  const stretchFail = executeMacroScriptReport('STRETCH 100,0 BOX=900,900,1200,1200', { cadSession: session });
  assert.equal(stretchFail.ok, false, 'Out-of-box circle must NOT be moved by STRETCH BOX');
  assert.equal(cOut.geometry.center.x, -500);
});

test('F22 & F23 & F24: Audited Dynamic CAD HUD fixes + SC-1..SC-6 runCadSelfCheck contracts', () => {
  // H-02 & H-03: JOIN macro preview clean, ARC/ROTATE 0 angle preserved
  assert.equal(formatToolMacroPreview({ family: 'modify', tool: 'JOIN', pickedCount: 3 }), 'JOIN');
  assert.match(formatToolMacroPreview({ family: 'draft', tool: 'arc', anchorPoint: { x: 0, y: 0 }, inputs: { radius: 200, startAngle: 90, endAngle: 0 } }), /END=0$/);
  assert.match(formatToolMacroPreview({ family: 'modify', tool: 'ROTATE', inputs: { angle: 0, pivot: '0,0' } }), /^ROTATE 0 /);
  const scaleSpec = buildCadToolViewSpec({ family: 'modify', tool: 'SCALE', inputs: { scaleMode: 'XYZ', sx: 2, sy: 1, sz: 1, basePt: '10,20' } });
  assert.ok(scaleSpec.rows.flat().some((f) => f.id === 'basePt'), 'SCALE XYZ preserves Base (x,y) field');

  // H-01 & H-03: clearField + STRETCH HUD uses _executeStretch (not MoveEntitiesCommand)
  const session = createCadDocumentSession();
  session.createBlankDocument('f22.dxf');
  const line = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 1000, y: 0, z: 0 } } });
  session.document.addEntity(line);
  session.selectionManager.select([line.id]);
  const mod = new CadModifyController({ cadSession: session, renderer: { renderCadModel() {}, clearSnapGlyph() {} } });
  const macroExecs = [];
  let hudVisible = false;
  const bridge = createHudCadBridge({
    coordinator: {
      hasDocument: () => true, session, modifyController: mod,
      _ctx: { renderer: { highlightEntityIds() {} }, syncCadTree() {}, clearActiveToolUi() {} },
      commandBar: { submit: (raw) => { macroExecs.push(raw); return { ok: true, result: { message: 'ok' } }; } },
      clearSelection: () => session.selectionManager.clear(),
    },
    hudApi: { getState: () => ({ cadPrompt: '' }), setCadToolState: (_s, _p, o) => { hudVisible = o.visible; } },
    getMacroTerminal: () => ({ recordCadMacro() {} }),
    setViewerStatus() {},
  });
  bridge.init();
  assert.equal(hudVisible, false);
  bridge.updateField('cmdInput', 'LINE 0,0 100,0');
  bridge.handleAction('cad-cmd-run');
  assert.equal(macroExecs.length, 1, 'cad-cmd-run must never double-execute commands');
  assert.equal(bridge.getSnapshot().inputs.cmdInput, '', 'cad-cmd-run clears persisted cmdInput');

  mod.activateTool('STRETCH', { crossingBox: { minX: 900, minY: -50, maxX: 1100, maxY: 50 } });
  bridge.updateField('dx', '250');
  bridge.handleAction('cad-mod-apply');
  assert.equal(line.geometry.start.x, 0, 'STRETCH HUD leaves out-of-box start vertex anchored');
  assert.equal(line.geometry.end.x, 1250, 'STRETCH HUD stretches in-box end vertex');

  // Canvas-picked pivot in ROTATE is NOT shadowed by default '0,0'
  session.selectionManager.select([line.id]);
  mod.activateTool('ROTATE');
  mod.transformController.basePoint = { x: 100, y: 200, z: 0 };
  mod.transformController.step = 2;
  assert.match(formatToolMacroPreview(bridge.getSnapshot()), /^ROTATE 90 100,200$/);
  mod.cancelTool();

  // patchHudRoot clears focused input DOM value when spec field resets to '' on Enter commit
  const coordCtrl = { dataset: { field: 'coordInput' }, value: '@500,0' };
  const fakeDoc = { activeElement: coordCtrl };
  const prevDoc2 = globalThis.document;
  globalThis.document = fakeDoc;
  try {
    const root = {
      dataset: { hudStructureKey: 'k1' },
      contains: (el) => el === coordCtrl,
      querySelector: (s) => (s === '[data-field="coordInput"]' ? coordCtrl : null),
      querySelectorAll: () => [],
    };
    const clearedSpec = buildCadToolViewSpec({ family: 'draft', tool: 'line', inputs: { axis: 'X', sign: 1, length: 1000, coordInput: '' } });
    patchHudRoot(root, 'k1', () => renderCadSpecHtml(clearedSpec), clearedSpec, []);
    assert.equal(coordCtrl.value, '', 'Focused input must clear visually when cleared on commit');
  } finally {
    globalThis.document = prevDoc2;
  }

  // F23/F24: runCadSelfCheck catches missing THREE, deleted selection, and invalid zoom
  const bad = runCadSelfCheck({
    coordinator: {
      hasDocument: () => true, session,
      annotateController: { THREE: null, _previewGroup: null },
      gripOverlay: { group: null },
    },
    renderer: { _isCadMode: true, getThree: () => ({}), _orthoCamera: { zoom: 0 }, _selectedEntityIds: ['deleted-missing'] },
  });
  assert.equal(bad.pass, false);
  assert.ok(bad.failures.some((f) => f.includes('SC-1')));
  assert.ok(bad.failures.some((f) => f.includes('SC-3')));
  assert.ok(bad.failures.some((f) => f.includes('SC-4')));
});
