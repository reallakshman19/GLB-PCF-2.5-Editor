/**
 * tests/cad-insert-tools.smoke.mjs
 *
 * Smoke test for Mini-Phase 5:
 * 1. Standard 2D piping symbol definitions (VALVE, FLANGE, TEE, SUPPORT).
 * 2. ensureSymbolBlock registers reusable DxfBlock definitions in DxfDocument.
 * 3. computeAlignment automatically extracts pipe tangent angle (0°, 45°, 90°) and snaps to pipe.
 * 4. CadInsertController.insertComponent dispatches AddEntityCommand creating standard INSERT entity.
 * 5. DxfRenderAdapter projects inserted block into scene primitives.
 * 6. DxfSpatialIndex indexes inserted block for selection.
 * 7. Undo and Redo lifecycle cleanly removes and restores inserted component.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import {
  CadInsertController,
  CAD_SYMBOL_NAMES,
  getStandardSymbolDefinitions,
} from '../js/renderer/cad-insert-controller.js';
import { DxfRenderAdapter } from '../formats/dxf/render/dxf-render-adapter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve(__dirname, '../test/benchmark-piping-rack.dxf');

test('Mini-Phase 5: Standard symbol definitions contain valid 2D piping geometry', () => {
  const defs = getStandardSymbolDefinitions();
  const types = ['VALVE', 'FLANGE', 'TEE', 'SUPPORT'];

  for (const t of types) {
    assert.ok(defs[t], `Definition for ${t} must exist`);
    assert.ok(defs[t].blockName, `Block name for ${t} must exist`);
    const entities = defs[t].createEntities();
    assert.ok(entities.length >= 3, `${t} must contain multiple entities`);
    for (const ent of entities) {
      assert.equal(ent.layerId, '0', 'Block sub-entities must be on layer 0 for INSERT layer inheritance');
      assert.ok(['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE'].includes(ent.type), 'Entities must be standard CAD types');
    }
  }
});

test('Mini-Phase 5: ensureSymbolBlock creates and registers DxfBlock records in DxfDocument', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const controller = new CadInsertController({ cadSession: session });

  for (const comp of ['VALVE', 'FLANGE', 'TEE', 'SUPPORT']) {
    const blockName = controller.ensureSymbolBlock(cadDoc, comp);
    assert.ok(blockName, `Must return block name for ${comp}`);
    const block = cadDoc.getBlock(blockName);
    assert.ok(block, `Document must contain block record for ${blockName}`);
    assert.equal(block.name, blockName);
    assert.ok(block.entities.length >= 3, `Block ${blockName} must contain entities`);

    // Calling again should not duplicate
    const blockName2 = controller.ensureSymbolBlock(cadDoc, comp);
    assert.equal(blockName2, blockName);
  }
});

test('Mini-Phase 5: computeAlignment extracts tangent vectors and auto-aligns to pipeline angles', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const controller = new CadInsertController({ cadSession: session });

  // 1. Horizontal line test: (0, 0) to (50000, 0) -> angle 0°
  const lineH = cadDoc.entities.find((e) => e.type === 'LINE' && Math.abs(e.geometry.end.y - e.geometry.start.y) < 1e-4);
  assert.ok(lineH, 'Benchmark must contain a horizontal line');
  const ptH = { x: 10000, y: lineH.geometry.start.y };

  const alignH = controller.computeAlignment({ x: ptH.x, y: ptH.y + 2 }); // slight offset
  assert.equal(alignH.snappedEntityId, lineH.id, 'Must snap to horizontal line');
  assert.ok(Math.abs(alignH.angleDeg - 0) < 1e-2 || Math.abs(alignH.angleDeg - 180) < 1e-2, `Horizontal angle should be 0 or 180, got ${alignH.angleDeg}`);
  assert.ok(Math.abs(alignH.point.y - ptH.y) < 1e-2, 'Must snap point onto pipe centerline');

  // 2. Vertical line test: angle 90° or 270°
  const lineV = cadDoc.entities.find((e) => e.type === 'LINE' && Math.abs(e.geometry.end.x - e.geometry.start.x) < 1e-4);
  assert.ok(lineV, 'Benchmark must contain a vertical line');
  const ptV = { x: lineV.geometry.start.x, y: 3000 };

  const alignV = controller.computeAlignment({ x: ptV.x + 3, y: ptV.y });
  assert.equal(alignV.snappedEntityId, lineV.id, 'Must snap to vertical line');
  assert.ok(Math.abs(alignV.angleDeg - 90) < 1e-2 || Math.abs(alignV.angleDeg - 270) < 1e-2, `Vertical angle should be 90 or 270, got ${alignV.angleDeg}`);
  assert.ok(Math.abs(alignV.point.x - ptV.x) < 1e-2, 'Must snap point onto vertical pipe centerline');
});

test('Mini-Phase 5: insertComponent creates INSERT entity, expands primitives, and enables spatial selection', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const initialEntities = cadDoc.entities.length;
  const initialPrimitives = session.renderModel.primitives.length;

  const controller = new CadInsertController({ cadSession: session });
  controller.activateTool('VALVE');

  // Insert valve at (500, 250) rotated 45°
  const insertPt = { x: 500, y: 250, z: 0 };
  const ent = controller.insertComponent('VALVE', insertPt, 45);

  assert.ok(ent, 'Must return inserted entity');
  assert.equal(ent.type, 'INSERT', 'Entity must be of type INSERT');
  assert.equal(ent.attributes.blockName, CAD_SYMBOL_NAMES.VALVE);
  assert.equal(ent.geometry.insertionPoint.x, 500);
  assert.equal(ent.geometry.insertionPoint.y, 250);
  assert.equal(ent.geometry.rotation, 45);
  assert.equal(cadDoc.entities.length, initialEntities + 1, 'Document entity count must increase by 1');

  // Verify render adapter expands INSERT block into scene primitives
  assert.ok(session.renderModel.primitives.length > initialPrimitives, 'Primitive count must increase from block expansion');
  const expandedPrim = session.renderModel.primitives.find((p) => p.blockContext?.blockName === CAD_SYMBOL_NAMES.VALVE);
  assert.ok(expandedPrim, 'RenderModel must contain primitives with blockContext pointing to SYM_VALVE');

  // Verify spatial index search
  const foundIds = session.spatialIndex.searchPoint(500, 250, 10);
  assert.ok(foundIds.includes(ent.id), 'Spatial index must locate inserted component at its coordinates');

  // Verify selection
  const selected = session.selectionManager.getIds();
  assert.ok(selected.includes(ent.id), 'Inserted entity must be selected in SelectionManager');
});

test('Mini-Phase 5: Component insertion cleanly rolls back on Undo and restores on Redo', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const initialCount = cadDoc.entities.length;
  const initialPrimitives = session.renderModel.primitives.length;

  const controller = new CadInsertController({ cadSession: session });
  const ent = controller.insertComponent('FLANGE', { x: 300, y: 400, z: 0 }, 90);
  assert.ok(ent);
  assert.equal(cadDoc.entities.length, initialCount + 1);

  // Undo
  const undoRes = session.undo();
  assert.ok(undoRes, 'Undo must succeed');
  assert.equal(cadDoc.entities.length, initialCount, 'Entity count must restore to initial count after Undo');
  assert.equal(session.renderModel.primitives.length, initialPrimitives, 'Primitives must restore after Undo');
  assert.equal(cadDoc.getEntity(ent.id), null, 'Entity must no longer be in document index');

  // Redo
  const redoRes = session.redo();
  assert.ok(redoRes, 'Redo must succeed');
  assert.equal(cadDoc.entities.length, initialCount + 1, 'Entity count must increment after Redo');
  assert.ok(session.renderModel.primitives.length > initialPrimitives, 'Primitives must restore after Redo');
  const restored = cadDoc.getEntity(ent.id);
  assert.ok(restored, 'Entity must be restored in document index');
  assert.equal(restored.type, 'INSERT');
  assert.equal(restored.attributes.blockName, CAD_SYMBOL_NAMES.FLANGE);
});
