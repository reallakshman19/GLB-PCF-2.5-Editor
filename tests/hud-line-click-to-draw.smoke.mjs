import test from 'node:test';
import assert from 'node:assert/strict';
import { commitLineDraft, computePreviewPoint, getActiveRouteAnchor } from '../hud/hud-line-draw.js';

test('commitLineDraft synchronously commits and advances anchor without returning a promise', () => {
  const addedPoints = [];
  const fakeRoute = { id: 'route-test-1', nodes: [{ x: 100, y: 200, z: 0 }] };
  const mockShellApi = {
    getRouteEngine: () => ({
      getActiveRoute: () => fakeRoute,
    }),
    addRouteToPoint: (routeId, point, meta) => {
      addedPoints.push({ routeId, point, meta });
      fakeRoute.nodes.push({ ...point });
    },
  };

  const hudState = {
    draft: {
      routeId: 'route-test-1',
      anchorPoint: { x: 100, y: 200, z: 0 },
      commandText: '500,200,0',
      axis: 'X',
      sign: 1,
      lengthMm: 400,
    },
  };

  const result = commitLineDraft(hudState, mockShellApi);

  assert.equal(typeof result?.then, 'undefined', 'commitLineDraft must be synchronous');
  assert.equal(result.routeId, 'route-test-1');
  assert.deepEqual(result.anchorPoint, { x: 500, y: 200, z: 0 });
  assert.equal(result.lastLengthMm, 400);
  assert.equal(addedPoints.length, 1);
  assert.deepEqual(addedPoints[0].point, { x: 500, y: 200, z: 0 });
});

test('commitLineDraft starts route when no routeId exists', () => {
  let startedAt = null;
  const fakeRoute = { id: 'new-route-1', nodes: [] };
  const mockShellApi = {
    getRouteEngine: () => ({
      getActiveRoute: () => (fakeRoute.nodes.length ? fakeRoute : null),
    }),
    startRouteAt: (pt, spec, meta) => {
      startedAt = pt;
      fakeRoute.nodes.push({ ...pt });
      return fakeRoute.id;
    },
    addRouteToPoint: (routeId, point) => {
      fakeRoute.nodes.push({ ...point });
    },
  };

  const hudState = {
    draft: {
      anchorPoint: { x: 0, y: 0, z: 0 },
      commandText: 'X1000',
      axis: 'X',
      sign: 1,
      lengthMm: 1000,
    },
  };

  const result = commitLineDraft(hudState, mockShellApi);

  assert.equal(typeof result?.then, 'undefined');
  assert.equal(result.routeId, 'new-route-1');
  assert.deepEqual(startedAt, { x: 0, y: 0, z: 0 });
  assert.deepEqual(result.anchorPoint, { x: 1000, y: 0, z: 0 });
});
