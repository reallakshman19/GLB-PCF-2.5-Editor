import test from 'node:test';
import assert from 'node:assert/strict';
import { CadGripOverlay } from '../js/renderer/cad-grip-overlay.js';
import { CadGripController } from '../js/renderer/cad-grip-controller.js';
import { CadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { GripRole, GripState } from '../core/grips/grip-point.js';
import { CadSnapMode } from '../core/geometry/cad-snaps.js';

function createMockThree() {
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  }
  class BufferGeometry {
    constructor() { this.points = []; }
    setFromPoints(pts) { this.points = pts; return this; }
    dispose() {}
  }
  class PlaneGeometry {
    constructor(w, h) { this.w = w; this.h = h; }
    dispose() {}
  }
  class Material {
    constructor(opts = {}) { Object.assign(this, opts); }
    dispose() {}
  }
  class Group {
    constructor() {
      this.children = [];
      this.position = new Vector3();
      this.scale = new Vector3(1, 1, 1);
      this.visible = true;
    }
    add(...nodes) { this.children.push(...nodes); }
    remove(node) {
      const idx = this.children.indexOf(node);
      if (idx !== -1) this.children.splice(idx, 1);
    }
  }
  class Mesh {
    constructor(geometry, material) { this.geometry = geometry; this.material = material; this.visible = true; }
  }
  class Line {
    constructor(geometry, material) { this.geometry = geometry; this.material = material; this.visible = true; }
  }
  return { Vector3, BufferGeometry, PlaneGeometry, MeshBasicMaterial: Material, LineBasicMaterial: Material, Group, Mesh, Line };
}

function createMockEnv(dxfText = SAMPLE_DXF, snapController = null) {
  const session = new CadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfText, 'test.dxf');
  const mockThree = createMockThree();
  const overlay = new CadGripOverlay(mockThree);
  const traceLogs = [];
  let modelRenders = 0;

  const mockRenderer = {
    _camera: { isOrthographicCamera: true, top: 1000, bottom: -1000, zoom: 1 },
    _controls: { enabled: true },
    _isCadMode: true,
    lastSnapCandidate: null,
    pickPlane(ndcX, ndcY, planeZ) { return { x: ndcX * 1000, y: ndcY * 1000, z: planeZ || 0 }; },
    setSnapGlyph(cand) { this.lastSnapCandidate = cand; },
    clearSnapGlyph() { this.lastSnapCandidate = null; },
    renderCadModel() { modelRenders++; },
  };

  const mockContainer = {
    clientWidth: 800,
    clientHeight: 600,
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    addEventListener() {},
    removeEventListener() {},
    setPointerCapture() {},
    releasePointerCapture() {},
  };

  const controller = new CadGripController({
    container: mockContainer,
    renderer: mockRenderer,
    overlay,
    cadSession: session,
    snapController,
    emit: (name, payload) => traceLogs.push({ name, payload }),
  });

  return { session, cadDoc, overlay, mockRenderer, mockContainer, controller, traceLogs, getModelRenders: () => modelRenders };
}

const SAMPLE_DXF = `0
SECTION
2
ENTITIES
0
LINE
5
100
8
0
10
0.0
20
0.0
30
0.0
11
1000.0
21
0.0
31
0.0
0
LWPOLYLINE
5
101
8
0
90
3
70
0
10
0.0
20
0.0
10
500.0
20
500.0
10
1000.0
20
0.0
0
ENDSEC
0
EOF`;

test('CadGripOverlay - Manages grip mesh pool, states, and screen scale', () => {
  const mockThree = createMockThree();
  const overlay = new CadGripOverlay(mockThree);
  assert.ok(overlay.group);
  assert.equal(overlay.group.name, 'CadGripOverlayGroup');

  const mockCamera = { isOrthographicCamera: true, top: 500, bottom: -500, zoom: 1 };
  const scale = overlay.calculateGripScale(mockCamera, 800);
  assert.equal(Math.round(scale * 100) / 100, 11.25);

  const grips = [
    { id: 'g1', point: { x: 0, y: 0, z: 0 }, state: GripState.COLD },
    { id: 'g2', point: { x: 500, y: 0, z: 0 }, state: GripState.WARM },
    { id: 'g3', point: { x: 1000, y: 0, z: 0 }, state: GripState.HOT },
  ];
  overlay.setGrips(grips, mockCamera, 800, true);
  assert.equal(overlay._activeGripCount, 3);
  assert.equal(overlay._meshPool.length, 3);
  assert.equal(overlay._meshPool[2].fillMesh.material, overlay._materials.hotFill);
  assert.equal(overlay._meshPool[1].fillMesh.material, overlay._materials.warmFill);
  assert.equal(overlay._meshPool[0].fillMesh.material, overlay._materials.coldFill);

  overlay.setPreviewStretch({ x: 0, y: 0, z: 0 }, { x: 200, y: 100, z: 0 });
  assert.ok(overlay._rubberbandMesh);
  assert.equal(overlay._rubberbandMesh.visible, true);

  overlay.clearPreviewStretch();
  assert.equal(overlay._rubberbandMesh.visible, false);
  overlay.clear();
  assert.equal(overlay._activeGripCount, 0);
  overlay.destroy();
  assert.equal(overlay._meshPool.length, 0);
});

test('CadGripController - Extracts grips for DXF entities and executes stretch command', () => {
  const { session, cadDoc, controller, mockRenderer, mockContainer, traceLogs, getModelRenders } = createMockEnv();
  const lineEntity = cadDoc.entities[0];
  assert.equal(lineEntity.type, 'LINE');

  controller.setSelectedEntity(lineEntity, cadDoc);
  const activeGrips = controller.getActiveGrips();
  assert.equal(activeGrips.length, 3);
  const endGrip = activeGrips.find((g) => g.role === GripRole.END);
  assert.ok(endGrip);

  // Pointer down on END grip at (1000, 0)
  controller.handlePointerDown({ button: 0, clientX: 800, clientY: 300, pointerId: 1, target: mockContainer, preventDefault() {}, stopPropagation() {} });
  assert.equal(controller.isDragging, true);
  assert.equal(controller.hotGrip.role, GripRole.END);
  assert.equal(mockRenderer._controls.enabled, false);

  // Move to stretch END grip to (1200, 400)
  controller.handlePointerMove({ clientX: 880, clientY: 180, pointerId: 1, target: mockContainer });
  assert.equal(Math.round(controller.hotGrip.point.x), 1200);
  assert.equal(Math.round(controller.hotGrip.point.y), 400);

  // Commit stretch
  controller.handlePointerUp({ clientX: 880, clientY: 180, pointerId: 1, target: mockContainer });
  assert.equal(controller.isDragging, false);
  assert.equal(mockRenderer._controls.enabled, true);
  assert.ok(getModelRenders() > 0);

  const updatedLine = session.getEntity(lineEntity.id);
  assert.equal(Math.round(updatedLine.geometry.end.x), 1200);
  assert.equal(Math.round(updatedLine.geometry.end.y), 400);

  const commitTrace = traceLogs.find((t) => t.payload?.event === 'GRIP_EDIT_COMMIT');
  assert.ok(commitTrace);

  // Undo via Ctrl+Z
  controller.handleKeyDown({ key: 'z', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, target: mockContainer, preventDefault() {}, stopPropagation() {} });
  const undoneLine = session.getEntity(lineEntity.id);
  assert.equal(Math.round(undoneLine.geometry.end.x), 1000);
  assert.equal(Math.round(undoneLine.geometry.end.y), 0);

  // Redo via Ctrl+Y
  controller.handleKeyDown({ key: 'y', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, target: mockContainer, preventDefault() {}, stopPropagation() {} });
  const redoneLine = session.getEntity(lineEntity.id);
  assert.equal(Math.round(redoneLine.geometry.end.x), 1200);
  assert.equal(Math.round(redoneLine.geometry.end.y), 400);
});

test('CadGripController - Escape aborts in-flight stretch and restores original position', () => {
  const { session, cadDoc, controller, mockRenderer, mockContainer } = createMockEnv();
  const lineEntity = cadDoc.entities[0];

  controller.setSelectedEntity(lineEntity, cadDoc);
  controller.handlePointerDown({ button: 0, clientX: 800, clientY: 300, pointerId: 1, target: mockContainer, preventDefault() {}, stopPropagation() {} });
  assert.equal(controller.isDragging, true);

  controller.handlePointerMove({ clientX: 1000, clientY: 100, pointerId: 1, target: mockContainer });
  controller.handleKeyDown({ key: 'Escape', target: mockContainer, preventDefault() {}, stopPropagation() {} });

  assert.equal(controller.isDragging, false);
  assert.equal(mockRenderer._controls.enabled, true);
  const untouchedLine = session.getEntity(lineEntity.id);
  assert.equal(untouchedLine.geometry.end.x, 1000);

  let deselected = false;
  controller.onDeselect = () => { deselected = true; };
  controller.handleKeyDown({ key: 'Escape', target: mockContainer, preventDefault() {}, stopPropagation() {} });
  assert.equal(controller.getActiveGrips().length, 0);
  assert.equal(deselected, true);
});

test('CadGripController - Integrates with CadSnapController for O-Snap alignment during drag', () => {
  const mockSnapController = {
    enabled: true,
    isSnapEnabled() { return this.enabled; },
    resolveSnap(rawPt) {
      if (Math.abs(rawPt.x - 1050) < 50 && Math.abs(rawPt.y - 20) < 50) {
        return { point: { x: 1050, y: 20, z: 0 }, mode: CadSnapMode.END, isObjectSnap: true };
      }
      return null;
    },
  };
  const { session, cadDoc, controller, mockRenderer, mockContainer } = createMockEnv(SAMPLE_DXF, mockSnapController);
  const lineEntity = cadDoc.entities[0];

  controller.setSelectedEntity(lineEntity, cadDoc);
  controller.handlePointerDown({ button: 0, clientX: 800, clientY: 300, pointerId: 1, target: mockContainer, preventDefault() {}, stopPropagation() {} });
  controller.handlePointerMove({ clientX: 816, clientY: 295.5, pointerId: 1, target: mockContainer });

  assert.ok(mockRenderer.lastSnapCandidate);
  assert.equal(mockRenderer.lastSnapCandidate.mode, CadSnapMode.END);
  assert.equal(controller.hotGrip.point.x, 1050);
  assert.equal(controller.hotGrip.point.y, 20);

  controller.handlePointerUp({ clientX: 816, clientY: 295.5, pointerId: 1, target: mockContainer });
  const updatedLine = session.getEntity(lineEntity.id);
  assert.equal(updatedLine.geometry.end.x, 1050);
  assert.equal(updatedLine.geometry.end.y, 20);
});

test('CadGripController - Hover hit-testing sets WARM state and pointer cursor', () => {
  const { cadDoc, controller, mockContainer } = createMockEnv();
  const lineEntity = cadDoc.entities[0];

  controller.setSelectedEntity(lineEntity, cadDoc);
  const startGrip = controller.getActiveGrips().find((g) => g.role === GripRole.START);
  assert.equal(startGrip.state, GripState.COLD);

  controller.handlePointerMove({ clientX: 400, clientY: 300, pointerId: 1, target: mockContainer });
  assert.equal(startGrip.state, GripState.WARM);
  assert.equal(mockContainer.style.cursor, 'pointer');

  controller.handlePointerMove({ clientX: 720, clientY: 60, pointerId: 1, target: mockContainer });
  assert.equal(startGrip.state, GripState.COLD);
  assert.equal(mockContainer.style.cursor, '');
});

test('CadGripController - Manipulates LWPOLYLINE vertex grip losslessly', () => {
  const { session, cadDoc, controller, mockContainer } = createMockEnv();
  const polyEntity = cadDoc.entities.find((e) => e.type === 'LWPOLYLINE');
  assert.ok(polyEntity);

  controller.setSelectedEntity(polyEntity, cadDoc);
  assert.equal(controller.getActiveGrips().length, 5);

  controller.handlePointerDown({ button: 0, clientX: 600, clientY: 150, pointerId: 1, target: mockContainer, preventDefault() {}, stopPropagation() {} });
  assert.equal(controller.isDragging, true);

  controller.handlePointerMove({ clientX: 640, clientY: 90, pointerId: 1, target: mockContainer });
  controller.handlePointerUp({ clientX: 640, clientY: 90, pointerId: 1, target: mockContainer });

  const updatedPoly = session.getEntity(polyEntity.id);
  assert.equal(Math.round(updatedPoly.geometry.vertices[1].x), 600);
  assert.equal(Math.round(updatedPoly.geometry.vertices[1].y), 700);
});
