/**
 * tests/cad-constraints-commandbar.smoke.mjs
 *
 * Smoke tests for Mini-Phase 17:
 * 1. Pure Ortho, Polar, and applyDraftingConstraints geometry math.
 * 2. CadSnapController Ortho/Polar/Shift-Ortho constraints & O-Snap precedence.
 * 3. CadDraftController pointer shiftKey constraint propagation.
 * 4. ViewerUiState Ortho/Polar mutual exclusion & HTML/contract wiring.
 * 5. Idle CadCommandBar single-token tool launcher, aid toggles & macro pass-through.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  constrainPointOrtho,
  constrainPointPolar,
  applyDraftingConstraints,
} from '../core/geometry/cad-constraints.js';
import { CadSnapController } from '../js/renderer/cad-snap-controller.js';
import { CadDraftController, CadDraftTool } from '../js/renderer/cad-draft-controller.js';
import { CadCommandBar } from '../js/ui/cad/cad-command-bar.js';
import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { VIEWER_UI_IDS } from '../js/ui/viewer-ui-contract.js';
import { VIEWER_UI_ACTIONS, createViewerUiStore } from '../js/ui/viewer-ui-state.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('Mini-Phase 17: pure Ortho and Polar constraint math', () => {
  const base = { x: 100, y: 200, z: 0 };

  const horiz = constrainPointOrtho({ x: 450, y: 260, z: 0 }, base);
  assert.equal(horiz.mode, 'ORTHO');
  assert.equal(horiz.axis, 'X');
  assert.deepEqual(horiz.point, { x: 450, y: 200, z: 0 });

  const vert = constrainPointOrtho({ x: 130, y: -150, z: 0 }, base);
  assert.equal(vert.axis, 'Y');
  assert.deepEqual(vert.point, { x: 100, y: -150, z: 0 });

  // 42 deg is within 6 deg of 45 deg ray
  const r = 1000;
  const near45 = {
    x: base.x + r * Math.cos((42 * Math.PI) / 180),
    y: base.y + r * Math.sin((42 * Math.PI) / 180),
    z: 0,
  };
  const polar = constrainPointPolar(near45, base, 45, 6);
  assert.equal(polar.isConstrained, true);
  assert.equal(polar.mode, 'POLAR');
  assert.equal(polar.angleDeg, 45);
  assert.ok(Math.abs((polar.point.x - base.x) - (polar.point.y - base.y)) < 1e-6);

  // 22 deg is outside 6 deg tolerance from 0/45 deg
  const unaligned = {
    x: base.x + r * Math.cos((22 * Math.PI) / 180),
    y: base.y + r * Math.sin((22 * Math.PI) / 180),
    z: 0,
  };
  const missed = constrainPointPolar(unaligned, base, 45, 6);
  assert.equal(missed.isConstrained, false);

  // Ortho takes priority when both enabled
  const combined = applyDraftingConstraints(near45, base, { ortho: true, polar: true });
  assert.equal(combined.mode, 'ORTHO');
});

test('Mini-Phase 17: CadSnapController integrates Ortho, Polar, Shift-Ortho & O-Snap precedence', () => {
  const line = {
    id: 'line-1',
    type: 'LINE',
    handle: 'H1',
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 1000, y: 0, z: 0 } },
  };
  const mockRenderer = {
    _lastCadModel: { document: { entities: [line] } },
    _camera: { isOrthographicCamera: true, top: 1000, bottom: -1000, zoom: 1 },
    _container: { clientHeight: 1000 },
  };
  const snap = new CadSnapController({ renderer: mockRenderer, tolerancePx: 20 });
  const base = { x: 0, y: 0, z: 0 };

  // 1. Ortho ON constrains cursor in open space
  snap.setOrthoEnabled(true);
  const orthoRes = snap.resolveSnap({ x: 640, y: 120, z: 0 }, base);
  assert.equal(orthoRes.mode, 'ORTHO');
  assert.equal(orthoRes.isConstrained, true);
  assert.deepEqual(orthoRes.point, { x: 640, y: 0, z: 0 });

  // 2. O-Snap END still wins over Ortho when near endpoint (1000, 0)
  const endRes = snap.resolveSnap({ x: 998, y: 4, z: 0 }, base);
  assert.equal(endRes.isObjectSnap, true);
  assert.equal(endRes.mode, 'END');
  assert.deepEqual(endRes.point, { x: 1000, y: 0, z: 0 });

  // 3. Holding Shift flips Ortho (Ortho ON + Shift => unconstrained Grid/Polar fallback)
  const shiftRelease = snap.resolveSnap({ x: 640, y: 240, z: 0 }, base, { shiftKey: true });
  assert.equal(shiftRelease.mode, 'GRID');

  // 4. Polar ON mutually excludes Ortho and snaps to 45 deg
  snap.setPolarEnabled(true);
  assert.equal(snap.isOrthoEnabled(), false);
  const polarRes = snap.resolveSnap({ x: 500, y: 520, z: 0 }, base);
  assert.equal(polarRes.mode, 'POLAR');
  assert.equal(polarRes.angleDeg, 45);

  // 5. Disabling Snap preserves active Polar/Ortho, then turns fully OFF when disabled
  snap.setSnapEnabled(false);
  const polarWhileSnapOff = snap.resolveSnap({ x: 500, y: 520, z: 0 }, base);
  assert.equal(polarWhileSnapOff.mode, 'POLAR');

  snap.setPolarEnabled(false);
  const offRes = snap.resolveSnap({ x: 512, y: 123, z: 0 }, base);
  assert.equal(offRes.mode, 'OFF');
  assert.deepEqual(offRes.point, { x: 512, y: 123, z: 0 });

  // Shift temporary Ortho works even with Snap + Ortho OFF
  const shiftTempOrtho = snap.resolveSnap({ x: 512, y: 123, z: 0 }, base, { shiftKey: true });
  assert.equal(shiftTempOrtho.mode, 'ORTHO');
  assert.deepEqual(shiftTempOrtho.point, { x: 512, y: 0, z: 0 });
});

test('Mini-Phase 17: CadDraftController propagates shiftKey into snap resolution', () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('draft-shift.dxf');
  const snap = new CadSnapController({ tolerancePx: 14 });
  snap.setSnapEnabled(false);

  const mockContainer = {
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }),
  };
  const mockRenderer = {
    pickPlane: (ndcX, ndcY) => ({ x: ndcX * 1000, y: ndcY * 1000, z: 0 }),
    setSnapGlyph() {},
    clearSnapGlyph() {},
    renderCadModel() {},
  };

  const draft = new CadDraftController({
    container: mockContainer,
    renderer: mockRenderer,
    cadSession: session,
    snapController: snap,
  });

  draft.activateTool(CadDraftTool.LINE);
  draft.handlePointClick({ x: 0, y: 0, z: 0 });
  // Trigger pointermove with shiftKey=true near horizontal (ndcX=0.5 -> 500, ndcY=0.1 -> 100)
  draft._onPointerMove({ clientX: 750, clientY: 450, shiftKey: true });
  assert.ok(Math.abs(draft.currentPreviewPoint.x - 500) < 1e-6);
  assert.equal(draft.currentPreviewPoint.y, 0);
  draft.destroy();
});

test('Mini-Phase 17: ViewerUI state, HTML snapbar toggles & Idle Command Bar tool launcher', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.ok(html.includes(`id="${VIEWER_UI_IDS.orthoMode}"`), 'index.html must include #hifi-ortho-mode');
  assert.ok(html.includes(`id="${VIEWER_UI_IDS.polarMode}"`), 'index.html must include #hifi-polar-mode');

  const store = createViewerUiStore();
  assert.equal(store.getState().orthoEnabled, false);
  assert.equal(store.getState().polarEnabled, false);
  store.dispatch({ type: VIEWER_UI_ACTIONS.toggleOrtho, enabled: true });
  assert.equal(store.getState().orthoEnabled, true);
  store.dispatch({ type: VIEWER_UI_ACTIONS.togglePolar, enabled: true, polarIncrementDeg: 30 });
  assert.equal(store.getState().polarEnabled, true);
  assert.equal(store.getState().orthoEnabled, false);
  assert.equal(store.getState().polarIncrementDeg, 30);

  const calls = [];
  const macroCalls = [];
  let orthoState = false;
  let polarState = false;
  let snapState = true;
  const mockCoordinator = {
    hasDocument: () => true,
    activateDraftTool: (t) => calls.push(['draft', t]),
    activateInsertTool: (t) => calls.push(['insert', t]),
    activateModifyTool: (t) => calls.push(['modify', t]),
    activateAnnotateTool: (t) => calls.push(['annotate', t]),
    setOrthoEnabled: (v) => { orthoState = v; calls.push(['ortho', v]); return v; },
    toggleOrtho: () => mockCoordinator.setOrthoEnabled(!orthoState),
    setPolarEnabled: (v, a) => { polarState = v; calls.push(['polar', v, a]); return v; },
    togglePolar: () => mockCoordinator.setPolarEnabled(!polarState),
    setSnapEnabled: (v) => { snapState = v; calls.push(['snap', v]); return v; },
    toggleSnap: () => mockCoordinator.setSnapEnabled(!snapState),
  };

  const bar = new CadCommandBar({
    coordinator: mockCoordinator,
    getMacroTerminal: () => ({ executeInputLine: (line) => { macroCalls.push(line); return { ok: true }; } }),
  });

  assert.equal(bar.submit('REC').tool, 'rectangle');
  assert.equal(bar.submit('CO').tool, 'COPY');
  assert.equal(bar.submit('DL').tool, 'dim_linear');
  assert.equal(bar.submit('ORTHO ON').enabled, true);
  assert.equal(bar.submit('POLAR 30').angleDeg, 30);
  assert.equal(bar.submit('SNAP OFF').enabled, false);
  assert.deepEqual(calls, [
    ['draft', 'rectangle'],
    ['modify', 'COPY'],
    ['annotate', 'dim_linear'],
    ['ortho', true],
    ['polar', true, 30],
    ['snap', false],
  ]);

  // Multi-token macro still forwards to MacroTerminal
  bar.submit('LINE 0,0 @1500,0');
  assert.deepEqual(macroCalls, ['LINE 0,0 @1500,0']);
  bar.destroy();
});
