import assert from 'node:assert/strict';
import { parseDraftCommandOrThrow, parseDraftCommand } from '../editor/draft-command-parser.js';
import { parseHudLineCommand } from '../hud/hud-line-command-parser.js';
import { executeMacro } from '../macro/macro-engine.js';
import { createRouteEngine } from '../editor/route-engine.js';

function almostEqual(a, b, eps = 1e-4) {
  return Math.abs(a - b) <= eps;
}

function assertPoint(point, expected, label) {
  assert.ok(almostEqual(point.x, expected.x), `${label}.x expected ${expected.x}, got ${point.x}`);
  assert.ok(almostEqual(point.y, expected.y), `${label}.y expected ${expected.y}, got ${point.y}`);
  assert.ok(almostEqual(point.z, expected.z), `${label}.z expected ${expected.z}, got ${point.z}`);
}

const from = { x: 0, y: 0, z: 0 };

const cases = [
  { token: 'X1000', expected: { x: 1000, y: 0, z: 0 } },
  { token: 'Y-750', expected: { x: 0, y: -750, z: 0 } },
  { token: 'R500', expected: { x: 0, y: 0, z: 500 } },
  { token: 'D500', expected: { x: 0, y: 0, z: -500 } },
  { token: '@1000,250,0', expected: { x: 1000, y: 250, z: 0 } },
  { token: '1000,2500,0', expected: { x: 1000, y: 2500, z: 0 } },
  // Trailing decimals and leading decimals
  { token: '1000.,-2500.,0', expected: { x: 1000, y: -2500, z: 0 } },
  { token: '.5,-.25,0', expected: { x: 0.5, y: -0.25, z: 0 } },
  // Scientific notation coordinates
  { token: '1e3,2.5e2,0', expected: { x: 1000, y: 250, z: 0 } },
  { token: 'X1.5e3', expected: { x: 1500, y: 0, z: 0 } },
];

for (const item of cases) {
  const parsed = parseDraftCommandOrThrow(item.token, from, { axisLock: 'X' });
  assertPoint(parsed.toPoint, item.expected, `draft:${item.token}`);
}

// Verify extreme scientific coordinates parse cleanly without crash/syntax error
const extremeParsed = parseDraftCommand('-4.242e+4,-94357.', from);
assert.equal(extremeParsed.ok, true, 'Extreme/trailing decimal coordinates should parse ok: true');
assert.ok(almostEqual(extremeParsed.toPoint.x, -42420), 'x parsed correctly from scientific');
assert.ok(almostEqual(extremeParsed.toPoint.y, -94357), 'y parsed correctly from trailing decimal');

const bearing = parseDraftCommandOrThrow('@1000<90', from, { axisLock: 'X' });
assert.ok(almostEqual(bearing.toPoint.x, 0), `bearing x should be 0, got ${bearing.toPoint.x}`);
assert.ok(almostEqual(bearing.toPoint.y, 1000), `bearing y should be 1000, got ${bearing.toPoint.y}`);
assert.ok(almostEqual(bearing.toPoint.z, 0), `bearing z should be 0, got ${bearing.toPoint.z}`);

const routeEngine = createRouteEngine();
const macroContext = { getRouteEngine: () => routeEngine };
executeMacro('ROUTE PIPELINE=L100', macroContext);
executeMacro('START 0,0,0', macroContext);
const macroLine = executeMacro('LINE X1000', macroContext);
assert.ok(macroLine.routeId, 'macro LINE should create a route');
assertPoint(macroLine.points[1], { x: 1000, y: 0, z: 0 }, 'macro:LINE X1000 endPoint');

console.log('Draft command parser smoke passed', {
  testedTokens: cases.length + 2,
  routeId: macroLine.routeId,
});
