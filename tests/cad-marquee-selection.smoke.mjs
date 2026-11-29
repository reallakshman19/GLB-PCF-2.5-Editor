/**
 * tests/cad-marquee-selection.smoke.mjs
 *
 * Smoke test for Mini-Phase 2:
 * 1. Marquee Window vs Crossing selection via DxfSpatialIndex & SelectionManager.
 * 2. Multi-entity grip extraction & shared vertex grouping in CadGripController.
 * 3. Shared vertex coordinated stretch via CompositeCadCommand.
 * 4. MoveEntitiesCommand displacement, transaction undo, and redo.
 * 5. DeleteEntitiesCommand with transaction rollback.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadGripController } from '../js/renderer/cad-grip-controller.js';
import { CadGripOverlay } from '../js/renderer/cad-grip-overlay.js';
import { GripRole, GripState } from '../core/grips/grip-point.js';
import { SELECTION_MODES } from '../core/selection/selection-manager.js';
import { MoveEntitiesCommand, DeleteEntitiesCommand, CompositeCadCommand } from '../core/commands/cad/index.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve(__dirname, '../test/benchmark-piping-rack.dxf');

test('Mini-Phase 2: Marquee Window vs Crossing Selection on DXF', async (t) => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  assert.ok(session.hasDocument(), 'CAD session must have loaded DXF document');
  assert.ok(session.spatialIndex, 'Spatial index must be initialized');
  assert.ok(session.selectionManager, 'Selection manager must be initialized');

  // Find a line entity to test bounding boxes
  const line = cadDoc.entities.find((e) => e.type === 'LINE');
  assert.ok(line, 'Benchmark must contain a LINE');

  const b = session.spatialIndex.getEntityBounds(line.id);
  assert.ok(b, 'Line must have indexed bounding box');
  const minX = b.min?.x ?? b.minX;
  const maxX = b.max?.x ?? b.maxX;
  const minY = b.min?.y ?? b.minY;
  const maxY = b.max?.y ?? b.maxY;

  // 1. Fully enclosed window box
  const windowBox = {
    minX: minX - 10,
    maxX: maxX + 10,
    minY: minY - 10,
    maxY: maxY + 10,
  };
  const windowHits = session.spatialIndex.searchWindow(windowBox);
  assert.ok(windowHits.some((h) => (h.id || h) === line.id), 'Line must be inside enclosing window box');

  // 2. Crossing box cutting through the line
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const crossingBox = {
    minX: midX - 2,
    maxX: midX + 2,
    minY: midY - 2,
    maxY: midY + 2,
  };
  const crossingHits = session.spatialIndex.searchCrossing(crossingBox);
  assert.ok(crossingHits.some((h) => (h.id || h) === line.id), 'Line must intersect crossing box');

  // 3. SelectionManager selectWindow & selectCrossing
  session.selectionManager.selectWindow(windowBox, session.spatialIndex);
  assert.ok(session.selectionManager.has(line.id), 'SelectionManager must select line via selectWindow');

  session.selectionManager.clear();
  assert.equal(session.selectionManager.count, 0, 'Selection must clear');

  session.selectionManager.selectCrossing(crossingBox, session.spatialIndex);
  assert.ok(session.selectionManager.has(line.id), 'SelectionManager must select line via selectCrossing');
});

test('Mini-Phase 2: Multi-entity Grip Extraction & Shared Vertex Grouping', async (t) => {
  const session = createCadDocumentSession();
  // Create an empty document with 2 connected lines sharing vertex (100, 100)
  const line1 = new DxfEntity({
    id: 'test:line-1',
    type: 'LINE',
    layer: '0',
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 100, z: 0 } },
  });
  const line2 = new DxfEntity({
    id: 'test:line-2',
    type: 'LINE',
    layer: '0',
    geometry: { start: { x: 100, y: 100, z: 0 }, end: { x: 250, y: 100, z: 0 } },
  });

  // Mock doc
  const doc = {
    entities: [line1, line2],
    entityIndex: new Map([[line1.id, line1], [line2.id, line2]]),
    getEntity(id) { return this.entityIndex.get(id); },
  };
  session.document = doc;

  const gripController = new CadGripController({
    container: null,
    renderer: null,
    overlay: null,
    cadSession: session,
  });

  // Pass multiple entities to controller
  gripController.setSelectedEntities([line1, line2], doc);

  const activeGrips = gripController.getActiveGrips();
  // Each line has 3 grips: START, MID, END = 6 grips total
  assert.equal(activeGrips.length, 6, 'Should extract 6 grips for 2 lines');

  // Check shared vertex groups: line1.END and line2.START are both at (100, 100)
  const line1EndGrip = activeGrips.find((g) => g.entityId === line1.id && g.role === GripRole.END);
  const line2StartGrip = activeGrips.find((g) => g.entityId === line2.id && g.role === GripRole.START);

  assert.ok(line1EndGrip, 'line1 must have END grip');
  assert.ok(line2StartGrip, 'line2 must have START grip');

  const sharedGroup = gripController.sharedGripGroups.get(line1EndGrip.id);
  assert.ok(sharedGroup, 'line1 END grip must belong to a shared group');
  assert.equal(sharedGroup.length, 2, 'Shared group must contain exactly 2 grips');
  assert.ok(sharedGroup.some((g) => g.id === line2StartGrip.id), 'Shared group must include line2 START grip');
});

test('Mini-Phase 2: Shared Vertex Coordinated Stretch Execution', async (t) => {
  const session = createCadDocumentSession();
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  session.loadDxf(dxfContent, 'benchmark.dxf');

  // Add 2 connected lines into session document
  const lineA = new DxfEntity({
    type: 'LINE',
    layer: '0',
    geometry: { start: { x: 10, y: 10, z: 0 }, end: { x: 100, y: 50, z: 0 } },
  });
  const lineB = new DxfEntity({
    type: 'LINE',
    layer: '0',
    geometry: { start: { x: 100, y: 50, z: 0 }, end: { x: 200, y: 150, z: 0 } },
  });

  session.document.addEntity(lineA);
  session.document.addEntity(lineB);

  const gripController = new CadGripController({
    container: null,
    renderer: null,
    overlay: null,
    cadSession: session,
  });

  gripController.setSelectedEntities([lineA, lineB], session.document);
  const activeGrips = gripController.getActiveGrips();

  const gripAEnd = activeGrips.find((g) => g.entityId === lineA.id && g.role === GripRole.END);
  assert.ok(gripAEnd, 'Must find gripAEnd');

  const shared = gripController.sharedGripGroups.get(gripAEnd.id);
  assert.equal(shared.length, 2, 'Shared vertex must link both lines');

  // Simulate stretch to (120, 80)
  const targetPt = { x: 120, y: 80, z: 0 };
  const commands = shared.map((g) =>
    gripController.gripManager.createGripEditCommand(g, targetPt, gripAEnd.point)
  );

  const macroCmd = new CompositeCadCommand(commands, 'SHARED_VERTEX_STRETCH');
  session.executeCommand(macroCmd);

  // Both endpoints must now be at (120, 80)
  assert.equal(lineA.geometry.end.x, 120, 'Line A end.x must stretch to 120');
  assert.equal(lineA.geometry.end.y, 80, 'Line A end.y must stretch to 80');
  assert.equal(lineB.geometry.start.x, 120, 'Line B start.x must stretch to 120');
  assert.equal(lineB.geometry.start.y, 80, 'Line B start.y must stretch to 80');

  // Undo restores both to (100, 50)
  session.undo();
  assert.equal(lineA.geometry.end.x, 100, 'Undo must restore Line A end.x to 100');
  assert.equal(lineA.geometry.end.y, 50, 'Undo must restore Line A end.y to 50');
  assert.equal(lineB.geometry.start.x, 100, 'Undo must restore Line B start.x to 100');
  assert.equal(lineB.geometry.start.y, 50, 'Undo must restore Line B start.y to 50');
});

test('Mini-Phase 2: MoveEntitiesCommand Displacement & Full Undo/Redo', async (t) => {
  const session = createCadDocumentSession();
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  session.loadDxf(dxfContent, 'benchmark.dxf');

  const line = session.document.entities.find((e) => e.type === 'LINE');
  const startX = line.geometry.start.x;
  const startY = line.geometry.start.y;
  const endX = line.geometry.end.x;
  const endY = line.geometry.end.y;

  const moveCmd = new MoveEntitiesCommand([line.id], 45, -20, 0);
  session.executeCommand(moveCmd);

  assert.equal(line.geometry.start.x, startX + 45, 'start.x should displace by +45');
  assert.equal(line.geometry.start.y, startY - 20, 'start.y should displace by -20');
  assert.equal(line.geometry.end.x, endX + 45, 'end.x should displace by +45');
  assert.equal(line.geometry.end.y, endY - 20, 'end.y should displace by -20');

  // Undo
  session.undo();
  assert.equal(line.geometry.start.x, startX, 'Undo must restore start.x');
  assert.equal(line.geometry.start.y, startY, 'Undo must restore start.y');

  // Redo
  session.redo();
  assert.equal(line.geometry.start.x, startX + 45, 'Redo must re-apply start.x');
  assert.equal(line.geometry.start.y, startY - 20, 'Redo must re-apply start.y');
});

test('Mini-Phase 2: DeleteEntitiesCommand & Undo Restores Cleanly', async (t) => {
  const session = createCadDocumentSession();
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  session.loadDxf(dxfContent, 'benchmark.dxf');

  const initialCount = session.document.entities.length;
  const targetEntity = session.document.entities[0];
  const targetId = targetEntity.id;

  const deleteCmd = new DeleteEntitiesCommand([targetId]);
  session.executeCommand(deleteCmd);

  assert.equal(session.document.entities.length, initialCount - 1, 'Entities count should decrement by 1');
  assert.equal(session.getEntity(targetId), null, 'Entity should not be retrievable from document');

  // Undo
  session.undo();
  assert.equal(session.document.entities.length, initialCount, 'Undo should restore entity count');
  assert.ok(session.getEntity(targetId), 'Entity must be restored in document lookup');
});
