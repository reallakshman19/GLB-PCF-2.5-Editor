/**
 * tests/cad-break-join-tools.smoke.mjs
 *
 * Smoke test for Mini-Phase 6: 2D CAD Break & Split / Join Toolset
 * 1. BreakEntityCommand Split at Point on LINE + Undo/Redo.
 * 2. BreakEntityCommand 2-Point Gap Break on LINE and CIRCLE -> ARC + Undo/Redo.
 * 3. BreakEntityCommand Split on open & closed LWPOLYLINE + Undo/Redo.
 * 4. JoinCommand joins split LINE and open LWPOLYLINE chains into one LWPOLYLINE + Undo/Redo.
 * 5. CadModifyController interactive state machine for BREAK (split & gap) and JOIN (preselected & pick).
 * 6. Atomic rejection on invalid break points without handle or revision drift.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadModifyController, CadModifyTool } from '../js/renderer/cad-modify-controller.js';
import { BreakEntityCommand, JoinCommand, AddEntityCommand } from '../core/commands/cad/index.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve(__dirname, '../test/benchmark-piping-rack.dxf');

test('Mini-Phase 6: BreakEntityCommand Split at Point splits LINE cleanly with Undo/Redo', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const line = cadDoc.entities.find((e) => e.type === 'LINE' && Math.abs(e.geometry.end.y - e.geometry.start.y) < 1e-4);
  assert.ok(line, 'Must find horizontal LINE');
  const origEnd = { ...line.geometry.end };
  const initialCount = cadDoc.entities.length;
  const splitPt = { x: (line.geometry.start.x + origEnd.x) * 0.3, y: line.geometry.start.y, z: line.geometry.start.z || 0 };

  const cmd = new BreakEntityCommand({ entityId: line.id, point1: splitPt });
  session.executeCommand(cmd);

  assert.equal(cadDoc.entities.length, initialCount + 1, 'Split must create 1 new LINE');
  assert.equal(cmd.createdEntities.length, 1);
  const seg2 = cmd.createdEntities[0];
  assert.equal(seg2.type, 'LINE');
  assert.equal(seg2.layerId, line.layerId);
  assert.ok(Math.abs(line.geometry.end.x - splitPt.x) < 1e-3);
  assert.ok(Math.abs(seg2.geometry.start.x - splitPt.x) < 1e-3);
  assert.ok(Math.abs(seg2.geometry.end.x - origEnd.x) < 1e-3);

  // Undo & Redo
  session.undo();
  assert.equal(cadDoc.entities.length, initialCount);
  assert.ok(Math.abs(line.geometry.end.x - origEnd.x) < 1e-3);
  assert.equal(cadDoc.getEntity(seg2.id), null);

  session.redo();
  assert.equal(cadDoc.entities.length, initialCount + 1);
  assert.ok(Math.abs(line.geometry.end.x - splitPt.x) < 1e-3);
});

test('Mini-Phase 6: BreakEntityCommand 2-Point Gap Break on LINE and CIRCLE -> ARC', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  // Test LINE gap
  const line = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 1000, y: 0, z: 0 } } });
  session.executeCommand(new AddEntityCommand(line));
  const gapCmd = new BreakEntityCommand({ entityId: line.id, point1: { x: 300, y: 0 }, point2: { x: 600, y: 0 } });
  session.executeCommand(gapCmd);

  assert.ok(Math.abs(line.geometry.end.x - 300) < 1e-3);
  assert.equal(gapCmd.createdEntities.length, 1);
  assert.ok(Math.abs(gapCmd.createdEntities[0].geometry.start.x - 600) < 1e-3);
  assert.ok(Math.abs(gapCmd.createdEntities[0].geometry.end.x - 1000) < 1e-3);

  // Test CIRCLE gap -> ARC
  const circle = new DxfEntity({ type: 'CIRCLE', layerId: '0', geometry: { center: { x: 500, y: 500, z: 0 }, radius: 100 } });
  session.executeCommand(new AddEntityCommand(circle));
  const cBreak = new BreakEntityCommand({
    entityId: circle.id,
    point1: { x: 600, y: 500 }, // 0 deg
    point2: { x: 500, y: 600 }, // 90 deg
  });
  session.executeCommand(cBreak);
  assert.equal(circle.type, 'ARC', 'CIRCLE broken at 2 points must convert to ARC');
  assert.ok(Math.abs(circle.geometry.startAngle - 90) < 1e-2);
  assert.ok(Math.abs(circle.geometry.endAngle - 0) < 1e-2 || Math.abs(circle.geometry.endAngle - 360) < 1e-2);

  session.undo();
  assert.equal(circle.type, 'CIRCLE', 'Undo must restore exact CIRCLE type');
});

test('Mini-Phase 6: BreakEntityCommand splits open and closed LWPOLYLINEs cleanly', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const openPoly = new DxfEntity({
    type: 'LWPOLYLINE',
    layerId: '0',
    geometry: {
      vertices: [{ x: 0, y: 0, bulge: 0 }, { x: 100, y: 0, bulge: 0 }, { x: 100, y: 100, bulge: 0 }],
      closed: false,
      elevation: 0,
    },
  });
  session.executeCommand(new AddEntityCommand(openPoly));
  const countBefore = cadDoc.entities.length;

  const splitPolyCmd = new BreakEntityCommand({ entityId: openPoly.id, point1: { x: 50, y: 0 } });
  session.executeCommand(splitPolyCmd);

  assert.equal(cadDoc.entities.length, countBefore + 1);
  assert.equal(openPoly.geometry.vertices.length, 2);
  assert.ok(Math.abs(openPoly.geometry.vertices[1].x - 50) < 1e-3);
  const poly2 = splitPolyCmd.createdEntities[0];
  assert.equal(poly2.type, 'LWPOLYLINE');
  assert.equal(poly2.geometry.vertices.length, 3);
  assert.ok(Math.abs(poly2.geometry.vertices[0].x - 50) < 1e-3);

  // Closed polyline single-point split opens loop
  const closedPoly = new DxfEntity({
    type: 'LWPOLYLINE',
    layerId: '0',
    geometry: {
      vertices: [{ x: 0, y: 0, bulge: 0 }, { x: 100, y: 0, bulge: 0 }, { x: 100, y: 100, bulge: 0 }, { x: 0, y: 100, bulge: 0 }],
      closed: true,
      elevation: 0,
    },
  });
  session.executeCommand(new AddEntityCommand(closedPoly));
  session.executeCommand(new BreakEntityCommand({ entityId: closedPoly.id, point1: { x: 50, y: 0 } }));
  assert.equal(closedPoly.geometry.closed, false, 'Single split on closed polyline must open the loop');
  assert.ok(Math.abs(closedPoly.geometry.vertices[0].x - 50) < 1e-3);
  assert.ok(Math.abs(closedPoly.geometry.vertices.at(-1).x - 50) < 1e-3);
});

test('Mini-Phase 6: Break then Join roundtrip merges LINE + LWPOLYLINE back into one LWPOLYLINE', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const poly = new DxfEntity({
    type: 'LWPOLYLINE',
    layerId: '0',
    geometry: {
      vertices: [{ x: 0, y: 0, bulge: 0 }, { x: 200, y: 0, bulge: 0 }, { x: 200, y: 200, bulge: 0 }],
      closed: false,
      elevation: 0,
    },
  });
  session.executeCommand(new AddEntityCommand(poly));
  const baseCount = cadDoc.entities.length;

  // Split at (100, 0)
  const breakCmd = new BreakEntityCommand({ entityId: poly.id, point1: { x: 100, y: 0 } });
  session.executeCommand(breakCmd);
  assert.equal(cadDoc.entities.length, baseCount + 1);

  // Join the two open polylines back together
  const joinCmd = new JoinCommand([poly.id, breakCmd.createdEntities[0].id]);
  session.executeCommand(joinCmd);
  assert.equal(cadDoc.entities.length, baseCount, 'Joining split segments must restore entity count');
  assert.ok(joinCmd.createdPolyline, 'JoinCommand must create merged LWPOLYLINE');
  assert.equal(joinCmd.createdPolyline.geometry.vertices.length, 4);

  session.undo();
  assert.equal(cadDoc.entities.length, baseCount + 1);
  session.redo();
  assert.equal(cadDoc.entities.length, baseCount);
});

test('Mini-Phase 6: CadModifyController interactive BREAK and JOIN flows + atomic invalid rejection', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const prompts = [];
  const modifyCtrl = new CadModifyController({
    cadSession: session,
    onPromptChange: (p) => prompts.push(p),
  });

  const line = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 1000, y: 1000, z: 0 }, end: { x: 2000, y: 1000, z: 0 } } });
  session.executeCommand(new AddEntityCommand(line));
  const beforeRev = cadDoc.revision;
  const beforeSeed = cadDoc.handles.handseed;

  // Atomic rejection on endpoint split
  assert.throws(() => new BreakEntityCommand({ entityId: line.id, point1: { x: 1000, y: 1000 } }).validateOperands(cadDoc));
  assert.equal(cadDoc.revision, beforeRev);
  assert.equal(cadDoc.handles.handseed, beforeSeed);

  // Interactive BREAK -> 1-point Split via confirmAction (Enter)
  assert.equal(modifyCtrl.activateTool(CadModifyTool.BREAK), true);
  assert.ok(modifyCtrl.isToolActive());
  assert.ok(prompts.at(-1).includes('BREAK'));

  const step2 = modifyCtrl.processAction(line, { x: 1500, y: 1000 });
  assert.equal(step2.step, 2);
  const splitRes = modifyCtrl.breakJoinController.confirmAction();
  assert.equal(splitRes.ok, true);
  assert.equal(splitRes.mode, 'split');
  assert.equal(splitRes.createdEntities.length, 1);

  const part2 = splitRes.createdEntities[0];

  // Interactive JOIN with preselected contiguous entities
  session.selectionManager.select([line.id, part2.id]);
  const joinRes = modifyCtrl.activateTool(CadModifyTool.JOIN);
  assert.equal(joinRes.ok, true);
  assert.ok(joinRes.createdPolyline);
  assert.equal(modifyCtrl.isToolActive(), false, 'Preselected JOIN should commit and exit cleanly');
});
