import test from 'node:test';
import assert from 'node:assert/strict';
import { CadSnapController } from '../js/renderer/cad-snap-controller.js';
import { CadGridBuilder } from '../js/renderer/cad-grid-builder.js';
import { CadSnapOverlay } from '../js/renderer/cad-snap-overlay.js';

test('CadSnapController - Object Snap takes precedence over Grid Snap', () => {
  const line = {
    id: 'ent-1',
    type: 'LINE',
    handle: 'L1',
    geometry: { start: { x: 100, y: 100, z: 0 }, end: { x: 500, y: 100, z: 0 } },
  };

  const mockRenderer = {
    _lastCadModel: { document: { entities: [line] } },
    _camera: { isOrthographicCamera: true, top: 1000, bottom: -1000, zoom: 1 },
    _container: { clientHeight: 1000 },
  };

  const controller = new CadSnapController({ renderer: mockRenderer, tolerancePx: 20 });
  controller.setGridStep(100);

  // 1. Cursor is at (102, 101) - within tolerance of endpoint (100, 100)
  const snapEnd = controller.resolveSnap({ x: 102, y: 101, z: 0 });
  assert.ok(snapEnd);
  assert.equal(snapEnd.isObjectSnap, true);
  assert.equal(snapEnd.mode, 'END');
  assert.deepEqual(snapEnd.point, { x: 100, y: 100, z: 0 });

  // 2. Cursor is at (301, 102) - within tolerance of midpoint (300, 100)
  const snapMid = controller.resolveSnap({ x: 301, y: 102, z: 0 });
  assert.ok(snapMid);
  assert.equal(snapMid.isObjectSnap, true);
  assert.equal(snapMid.mode, 'MID');
  assert.deepEqual(snapMid.point, { x: 300, y: 100, z: 0 });

  // 3. Cursor is at (250, 430) - far from line, should fall back to grid snap (step = 100)
  const snapGrid = controller.resolveSnap({ x: 250, y: 430, z: 0 });
  assert.ok(snapGrid);
  assert.equal(snapGrid.isObjectSnap, false);
  assert.equal(snapGrid.mode, 'GRID');
  assert.deepEqual(snapGrid.point, { x: 300, y: 400, z: 0 });

  // 4. Snapping disabled
  controller.setSnapEnabled(false);
  const snapOff = controller.resolveSnap({ x: 102, y: 101, z: 0 });
  assert.ok(snapOff);
  assert.equal(snapOff.mode, 'OFF');
  assert.deepEqual(snapOff.point, { x: 102, y: 101, z: 0 });
});

test('CadSnapController - Snaps to active piping route segments', () => {
  const fakeRoute = {
    id: 'pipe-route-1',
    nodes: [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 2000, z: 0 },
    ],
  };

  const mockShellApi = {
    getRouteEngine: () => ({
      getRoutes: () => [fakeRoute],
    }),
  };

  const mockRenderer = {
    _camera: { isOrthographicCamera: true, top: 1000, bottom: -1000, zoom: 1 },
    _container: { clientHeight: 1000 },
  };

  const controller = new CadSnapController({ shellApi: mockShellApi, renderer: mockRenderer, tolerancePx: 20 });

  // Cursor near route end (0, 2000, 0)
  const snapRouteEnd = controller.resolveSnap({ x: 5, y: 1995, z: 0 });
  assert.ok(snapRouteEnd);
  assert.equal(snapRouteEnd.isObjectSnap, true);
  assert.equal(snapRouteEnd.mode, 'END');
  assert.deepEqual(snapRouteEnd.point, { x: 0, y: 2000, z: 0 });
});

test('CadSnapController - Snaps to DXF RenderModel onboard IR primitives', () => {
  const linePrim = {
    type: 'line',
    primitiveId: 'prim-line-1',
    start: { x: 500, y: 500, z: 0 },
    end: { x: 1500, y: 500, z: 0 },
  };
  const circlePrim = {
    type: 'circle',
    primitiveId: 'prim-circ-1',
    center: { x: 2000, y: 2000, z: 0 },
    radius: 100,
  };

  const mockRenderer = {
    _lastCadModel: {
      primitives: [linePrim, circlePrim],
    },
    _camera: { isOrthographicCamera: true, top: 1000, bottom: -1000, zoom: 1 },
    _container: { clientHeight: 1000 },
  };

  const controller = new CadSnapController({ renderer: mockRenderer, tolerancePx: 20 });

  // Snap to center of onboard IR circle
  const snapCen = controller.resolveSnap({ x: 2005, y: 1998, z: 0 });
  assert.ok(snapCen);
  assert.equal(snapCen.isObjectSnap, true);
  assert.equal(snapCen.mode, 'CEN');
  assert.deepEqual(snapCen.point, { x: 2000, y: 2000, z: 0 });

  // Snap to midpoint of onboard IR line
  const snapMid = controller.resolveSnap({ x: 1002, y: 501, z: 0 });
  assert.ok(snapMid);
  assert.equal(snapMid.isObjectSnap, true);
  assert.equal(snapMid.mode, 'MID');
  assert.deepEqual(snapMid.point, { x: 1000, y: 500, z: 0 });
});

test('CadGridBuilder & CadSnapOverlay lifecycle', () => {
  class MockVector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; }
  }
  class MockBufferGeometry {
    setFromPoints(pts) { this.pts = pts; return this; }
    dispose() {}
  }
  class MockMaterial {
    dispose() {}
  }
  class MockObject3D {
    constructor() {
      this.children = [];
      this.scale = new MockVector3(1, 1, 1);
      this.position = new MockVector3(0, 0, 0);
      this.visible = true;
    }
    add(c) { this.children.push(c); }
    remove(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); }
    clear() { this.children = []; }
  }
  const mockThree = {
    Vector3: MockVector3,
    BufferGeometry: MockBufferGeometry,
    LineBasicMaterial: MockMaterial,
    Group: MockObject3D,
    LineSegments: MockObject3D,
    Line: MockObject3D,
  };

  const grid = new CadGridBuilder(mockThree);
  assert.ok(grid.group);
  grid.update({ minX: -1000, maxX: 1000, minY: -1000, maxY: 1000 }, 'NavisDark', true);
  assert.ok(grid.group.children.length > 0);
  grid.destroy();

  const overlay = new CadSnapOverlay(mockThree);
  assert.ok(overlay.group);
  overlay.setSnapGlyph({ point: { x: 10, y: 20, z: 0 }, mode: 'END' });
  assert.ok(overlay.group.children.length > 0);
  overlay.clear();
  overlay.destroy();
});
