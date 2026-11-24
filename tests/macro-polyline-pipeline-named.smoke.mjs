import test from 'node:test';
import assert from 'node:assert/strict';
import { executeMacro } from '../macro/macro-engine.js';

test('BUG-004: POLYLINE and SPLINE_GUIDE accept leading and trailing named parameters', () => {
  const polylineCalls = [];
  const guideCalls = [];

  const mockRouteEngine = {
    createPolyline(points, spec, meta) {
      polylineCalls.push({ points, spec, meta });
      return 'ROUTE-TEST-1';
    },
    createGuide(points, guideType, meta) {
      guideCalls.push({ points, guideType, meta });
      return 'GUIDE-TEST-1';
    },
    getRoutes() {
      return [{ id: 'ROUTE-TEST-1', segments: [] }];
    },
  };

  const ctx = {
    getRouteEngine: () => mockRouteEngine,
  };

  // Trailing named param
  const res1 = executeMacro('POLYLINE 0,0,0 1000,0,0 PIPELINE=MYLINE', ctx);
  assert.equal(res1.routeId, 'ROUTE-TEST-1');
  assert.equal(polylineCalls[0].points.length, 2);
  assert.deepEqual(polylineCalls[0].points[0], { x: 0, y: 0, z: 0 });
  assert.deepEqual(polylineCalls[0].points[1], { x: 1000, y: 0, z: 0 });
  assert.equal(polylineCalls[0].spec.pipelineRef, 'MYLINE');

  // Leading named param
  const res2 = executeMacro('POLYLINE PIPELINE=HEADLINE 100,200,0 300,400,0', ctx);
  assert.equal(res2.routeId, 'ROUTE-TEST-1');
  assert.equal(polylineCalls[1].spec.pipelineRef, 'HEADLINE');

  // Trailing named param on SPLINE_GUIDE
  const res3 = executeMacro('SPLINE_GUIDE 0,0,0 500,200,0 1000,0,0 PIPELINE=SP-LINE', ctx);
  assert.equal(res3.guideId, 'GUIDE-TEST-1');
  assert.equal(guideCalls[0].points.length, 3);
  assert.equal(guideCalls[0].meta.pipelineRef, 'SP-LINE');

  // Leading named param on SPLINE_GUIDE
  const res4 = executeMacro('SPLINE_GUIDE PIPELINE=SP-HEAD 0,0,0 500,200,0 1000,0,0', ctx);
  assert.equal(res4.guideId, 'GUIDE-TEST-1');
  assert.equal(guideCalls[1].meta.pipelineRef, 'SP-HEAD');
});

test('BUG-003: initMacroTerminal safely handles missing route engine', () => {
  const ctx = {
    getRouteEngine: () => null,
  };

  assert.throws(
    () => executeMacro('POLYLINE 0,0,0 1000,0,0', ctx),
    /ROUTE engine not initialized/
  );
  assert.throws(
    () => executeMacro('STRETCH N-1 10,0,0', ctx),
    /ROUTE engine not initialized/
  );
  assert.throws(
    () => executeMacro('MOVE N-1 10,0,0', ctx),
    /ROUTE engine not initialized/
  );
  assert.throws(
    () => executeMacro('BREAK S-1 500,0,0', ctx),
    /ROUTE engine not initialized/
  );
  assert.throws(
    () => executeMacro('DELETE S-1', ctx),
    /ROUTE engine not initialized/
  );
});
