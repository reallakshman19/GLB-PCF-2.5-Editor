/**
 * tests/cad-transform-tools.smoke.mjs
 *
 * Smoke test for Mini-Phase 4:
 * 1. CopyEntitiesCommand displacement, handle allocation, undo & redo.
 * 2. RotateEntitiesCommand angular displacement around pivot base point.
 * 3. ScaleEntitiesCommand relative scaling of lengths and radii.
 * 4. Stretch state machine: crossing-window vertex filtering, shared vertex displacement, and outer pin.
 * 5. CadTransformController interactive prompt progression and command execution.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import {
  CadTransformController,
  CadTransformTool,
} from '../js/renderer/cad-transform-controller.js';
import {
  CopyEntitiesCommand,
  RotateEntitiesCommand,
  ScaleEntitiesCommand,
  MoveEntitiesCommand,
  CompositeCadCommand,
} from '../core/commands/cad/index.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve(__dirname, '../test/benchmark-piping-rack.dxf');

test('Mini-Phase 4: CopyEntitiesCommand allocates new handles, translates clones, and rolls back cleanly', (t) => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const line = cadDoc.entities.find((e) => e.type === 'LINE');
  assert.ok(line, 'Benchmark must contain a LINE');
  const initialEntityCount = cadDoc.entities.length;

  // Execute Copy
  const dx = 150;
  const dy = 250;
  const cmd = new CopyEntitiesCommand([line.id], dx, dy, 0);
  const { changeSet } = session.executeCommand(cmd);

  assert.ok(changeSet, 'Command must return changeSet');
  assert.equal(cadDoc.entities.length, initialEntityCount + 1, 'Entity count must increase by 1');

  const copy = cmd.createdEntities[0];
  assert.ok(copy, 'CopyEntitiesCommand must track created entity');
  assert.notEqual(copy.id, line.id, 'Copy must have a unique new ID');
  assert.notEqual(copy.handle, line.handle, 'Copy must have an allocated new handle');
  assert.equal(copy.geometry.start.x, line.geometry.start.x + dx);
  assert.equal(copy.geometry.start.y, line.geometry.start.y + dy);
  assert.equal(copy.geometry.end.x, line.geometry.end.x + dx);
  assert.equal(copy.geometry.end.y, line.geometry.end.y + dy);

  // Undo
  session.undo();
  assert.equal(cadDoc.entities.length, initialEntityCount, 'Undo must remove the copied entity');

  // Redo
  session.redo();
  assert.equal(cadDoc.entities.length, initialEntityCount + 1, 'Redo must re-add the copied entity');
});

test('Mini-Phase 4: RotateEntitiesCommand rotates coordinates around pivot base point with undo', (t) => {
  const session = createCadDocumentSession();
  const minimalDxf = `0\nSECTION\n2\nENTITIES\n` +
    `0\nLINE\n5\n100\n8\n0\n10\n100\n20\n100\n30\n0\n11\n200\n21\n100\n31\n0\n` +
    `0\nENDSEC\n0\nEOF`;
  const { document: cadDoc } = session.loadDxf(minimalDxf, 'test-rotate.dxf');

  const line = cadDoc.entities[0];
  assert.equal(line.geometry.start.x, 100);
  assert.equal(line.geometry.start.y, 100);
  assert.equal(line.geometry.end.x, 200);
  assert.equal(line.geometry.end.y, 100);

  // Rotate 90 degrees CCW around (100, 100)
  const cmd = new RotateEntitiesCommand([line.id], { x: 100, y: 100 }, 90);
  session.executeCommand(cmd);

  assert.ok(Math.abs(line.geometry.start.x - 100) < 1e-4);
  assert.ok(Math.abs(line.geometry.start.y - 100) < 1e-4);
  assert.ok(Math.abs(line.geometry.end.x - 100) < 1e-4, `Expected end.x = 100, got ${line.geometry.end.x}`);
  assert.ok(Math.abs(line.geometry.end.y - 200) < 1e-4, `Expected end.y = 200, got ${line.geometry.end.y}`);

  // Undo
  session.undo();
  assert.equal(line.geometry.end.x, 200);
  assert.equal(line.geometry.end.y, 100);
});

test('Mini-Phase 4: ScaleEntitiesCommand scales length and circle radius with undo', (t) => {
  const session = createCadDocumentSession();
  const minimalDxf = `0\nSECTION\n2\nENTITIES\n` +
    `0\nLINE\n5\n100\n8\n0\n10\n0\n20\n0\n30\n0\n11\n50\n21\n0\n31\n0\n` +
    `0\nCIRCLE\n5\n101\n8\n0\n10\n20\n20\n20\n30\n0\n40\n10\n` +
    `0\nENDSEC\n0\nEOF`;
  const { document: cadDoc } = session.loadDxf(minimalDxf, 'test-scale.dxf');

  const line = cadDoc.entities.find((e) => e.type === 'LINE');
  const circle = cadDoc.entities.find((e) => e.type === 'CIRCLE');

  // Scale 2x from (0, 0)
  const cmd = new ScaleEntitiesCommand([line.id, circle.id], { x: 0, y: 0 }, 2.0);
  session.executeCommand(cmd);

  assert.equal(line.geometry.end.x, 100, 'Line end should scale from 50 to 100');
  assert.equal(circle.geometry.center.x, 40, 'Circle center X should scale from 20 to 40');
  assert.equal(circle.geometry.center.y, 40, 'Circle center Y should scale from 20 to 40');
  assert.equal(circle.geometry.radius, 20, 'Circle radius should scale from 10 to 20');

  // Undo
  session.undo();
  assert.equal(line.geometry.end.x, 50);
  assert.equal(circle.geometry.center.x, 20);
  assert.equal(circle.geometry.radius, 10);
});

test('Mini-Phase 4: Stretch Tool crossing-window vertex filtering and zero-gap shared displacement', (t) => {
  const session = createCadDocumentSession();
  // Line 1: (0, 0) -> (100, 0)
  // Line 2: (100, 0) -> (100, 100) (connected at 100, 0)
  // Line 3: (500, 500) -> (600, 500) (isolated)
  const minimalDxf = `0\nSECTION\n2\nENTITIES\n` +
    `0\nLINE\n5\n10\n8\n0\n10\n0\n20\n0\n30\n0\n11\n100\n21\n0\n31\n0\n` +
    `0\nLINE\n5\n11\n8\n0\n10\n100\n20\n0\n30\n0\n11\n100\n21\n100\n31\n0\n` +
    `0\nLINE\n5\n12\n8\n0\n10\n500\n20\n500\n30\n0\n11\n600\n21\n500\n31\n0\n` +
    `0\nENDSEC\n0\nEOF`;
  const { document: cadDoc } = session.loadDxf(minimalDxf, 'test-stretch.dxf');

  const line1 = cadDoc.entities[0];
  const line2 = cadDoc.entities[1];
  const line3 = cadDoc.entities[2];

  // Crossing box enclosing the shared vertex (100, 0): [80..120, -20..20]
  const crossingBox = { minX: 80, maxX: 120, minY: -20, maxY: 20 };

  const controller = new CadTransformController({
    cadSession: session,
    autoAttach: false,
  });

  // Activate STRETCH with crossing box
  session.selectionManager.select([line1.id, line2.id, line3.id]);
  controller.activateTool(CadTransformTool.STRETCH, { crossingBox });

  // Simulate Base Point (100, 0) and Target Point (150, 40) -> delta dx=50, dy=40
  controller.basePoint = { x: 100, y: 0, z: 0 };
  const targetPt = { x: 150, y: 40, z: 0 };

  const res = controller._executeActiveTool(targetPt);
  assert.ok(res, 'Stretch execution must succeed');

  // Verify Line 1: Start (0,0) pinned, End moved from (100,0) to (150,40)
  assert.equal(line1.geometry.start.x, 0, 'Line 1 start must remain anchored at 0');
  assert.equal(line1.geometry.start.y, 0, 'Line 1 start must remain anchored at 0');
  assert.equal(line1.geometry.end.x, 150, 'Line 1 end must be stretched to 150');
  assert.equal(line1.geometry.end.y, 40, 'Line 1 end must be stretched to 40');

  // Verify Line 2: Start moved from (100,0) to (150,40), End (100,100) pinned
  assert.equal(line2.geometry.start.x, 150, 'Line 2 start must be stretched to 150');
  assert.equal(line2.geometry.start.y, 40, 'Line 2 start must be stretched to 40');
  assert.equal(line2.geometry.end.x, 100, 'Line 2 end must remain anchored at 100');
  assert.equal(line2.geometry.end.y, 100, 'Line 2 end must remain anchored at 100');

  // Verify Line 3: Untouched
  assert.equal(line3.geometry.start.x, 500);
  assert.equal(line3.geometry.end.x, 600);

  // Verify Undo restores both lines to (100, 0)
  session.undo();
  assert.equal(line1.geometry.end.x, 100);
  assert.equal(line1.geometry.end.y, 0);
  assert.equal(line2.geometry.start.x, 100);
  assert.equal(line2.geometry.start.y, 0);
});

test('Mini-Phase 4: CadTransformController interactive state progression and prompt telemetry', (t) => {
  const session = createCadDocumentSession();
  const minimalDxf = `0\nSECTION\n2\nENTITIES\n` +
    `0\nLINE\n5\n1\n8\n0\n10\n0\n20\n0\n30\n0\n11\n100\n21\n0\n31\n0\n` +
    `0\nENDSEC\n0\nEOF`;
  session.loadDxf(minimalDxf, 'test-prompt.dxf');

  let lastPrompt = '';
  const controller = new CadTransformController({
    cadSession: session,
    onPromptChange: (p) => { lastPrompt = p; },
    autoAttach: false,
  });

  // 1. Without prior selection
  session.selectionManager.clear();
  controller.activateTool(CadTransformTool.ROTATE);
  assert.equal(controller.step, 0);
  assert.ok(lastPrompt.includes('Select objects to rotate'));

  // 2. Select entity and advance to base point
  const line = session.document.entities[0];
  controller.processAction(line, { x: 0, y: 0 });
  assert.equal(controller.step, 1);
  assert.ok(lastPrompt.includes('Specify pivot base point'));

  // 3. Click base point -> advance to rotation angle
  controller.processAction(null, { x: 0, y: 0 });
  assert.equal(controller.step, 2);
  assert.ok(lastPrompt.includes('Specify rotation angle'));

  // 4. Click second point to commit
  controller.processAction(null, { x: 0, y: 50 });
  assert.equal(controller.activeTool, null, 'Tool must be reset after commit');

  // Verify line was rotated 90 degrees CCW
  assert.ok(Math.abs(line.geometry.end.x - 0) < 1e-4);
  assert.ok(Math.abs(line.geometry.end.y - 100) < 1e-4);
});
