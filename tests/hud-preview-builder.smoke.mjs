import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHudPreviewObject } from '../js/renderer/hud-preview-builder.js';

class MockVector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
}
class MockBufferGeometry {
  setFromPoints(pts) { this.points = pts; return this; }
  dispose() {}
}
class MockMaterial {
  dispose() {}
}
class MockObject3D {
  constructor(geometry, material) {
    this.geometry = geometry;
    this.material = material;
    this.renderOrder = 0;
  }
}
const mockTHREE = {
  Vector3: MockVector3,
  BufferGeometry: MockBufferGeometry,
  LineBasicMaterial: MockMaterial,
  Line: MockObject3D,
  LineSegments: MockObject3D,
};

test('buildHudPreviewObject - Line preview', () => {
  const hudState = {
    visible: true,
    mode: 'line-draw',
    draft: { anchorPoint: { x: 0, y: 0, z: 0 }, previewPoint: { x: 100, y: 0, z: 0 } },
  };
  const obj = buildHudPreviewObject(hudState, mockTHREE, true);
  assert.ok(obj);
  assert.equal(obj.geometry.points.length, 2);
  assert.equal(obj.renderOrder, 999);
});

test('buildHudPreviewObject - Circle preview ring', () => {
  const hudState = {
    visible: true,
    mode: 'circle-draw',
    draftPoints: [{ x: 500, y: 500, z: 0 }],
    currentPreviewPoint: { x: 600, y: 500, z: 0 }, // radius = 100
  };
  const obj = buildHudPreviewObject(hudState, mockTHREE, true);
  assert.ok(obj);
  assert.equal(obj.geometry.points.length, 37); // 36 segments + closing point
});

test('buildHudPreviewObject - Arc preview', () => {
  // Step 1: Center + EP1 baseline
  const hudStep1 = {
    visible: true,
    mode: 'arc-draw',
    draftPoints: [{ x: 0, y: 0, z: 0 }],
    currentPreviewPoint: { x: 100, y: 0, z: 0 },
  };
  const obj1 = buildHudPreviewObject(hudStep1, mockTHREE, true);
  assert.ok(obj1);
  assert.equal(obj1.geometry.points.length, 2);

  // Step 2: Center + EP1 + EP2 arc sweep
  const hudStep2 = {
    visible: true,
    mode: 'arc-draw',
    draftPoints: [{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }],
    currentPreviewPoint: { x: 0, y: 100, z: 0 },
  };
  const obj2 = buildHudPreviewObject(hudStep2, mockTHREE, true);
  assert.ok(obj2);
  assert.equal(obj2.geometry.points.length, 25); // 24 segments + 1
});

test('buildHudPreviewObject - Component Insert crosshair', () => {
  const hudState = {
    visible: true,
    mode: 'insert-component',
    insertContext: { point: { x: 1500, y: 2000, z: 0 } },
  };
  const obj = buildHudPreviewObject(hudState, mockTHREE, true);
  assert.ok(obj);
  assert.equal(obj.geometry.points.length, 4); // 4 points for crosshair segments
});
