/**
 * tests/cad-auto-bend-tee.smoke.mjs
 *
 * Smoke test for Mini-Phase 7: 2D CAD Auto-Bend & Auto-Tee Junction Toolset
 * 1. AutoBendPolylineCommand converts LWPOLYLINE sharp corner into circular bulge elbow + Undo/Redo.
 * 2. AutoTeeCommand trims/extends branch onto header, splits interior header, and places oriented SYM_TEE INSERT.
 * 3. AutoTeeCommand orients SYM_TEE toward branch vector (+90° vs -90° branch sides).
 * 4. CadModifyController interactive AUTO_BEND (preselected pair, 1-click corner, LWPOLYLINE vertex).
 * 5. CadModifyController interactive AUTO_TEE (2-click Header+Branch & 1-click T-junction).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadModifyController, CadModifyTool } from '../js/renderer/cad-modify-controller.js';
import { AutoTeeCommand, AutoBendPolylineCommand, AddEntityCommand } from '../core/commands/cad/index.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve(__dirname, '../test/benchmark-piping-rack.dxf');

test('Mini-Phase 7: AutoBendPolylineCommand smooths LWPOLYLINE corner with exact bulge + Undo/Redo', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const poly = new DxfEntity({
    type: 'LWPOLYLINE',
    layerId: '0',
    geometry: {
      vertices: [
        { x: 0, y: 0, bulge: 0 },
        { x: 1000, y: 0, bulge: 0 },
        { x: 1000, y: 1000, bulge: 0 },
      ],
      closed: false,
      elevation: 0,
    },
  });
  session.executeCommand(new AddEntityCommand(poly));

  // Atomic rejection if radius exceeds segment length
  const beforeRev = cadDoc.revision;
  assert.throws(() => session.executeCommand(new AutoBendPolylineCommand({ entityId: poly.id, vertexIndex: 1, radius: 1500 })));
  assert.equal(cadDoc.revision, beforeRev, 'Failed validation must not advance revision');

  // Execute R=150 bend at vertex 1
  const cmd = new AutoBendPolylineCommand({ entityId: poly.id, vertexIndex: 1, radius: 150 });
  session.executeCommand(cmd);

  assert.equal(poly.geometry.vertices.length, 4, 'Filleted vertex splits into T1 and T2');
  assert.ok(Math.abs(poly.geometry.vertices[1].x - 850) < 1e-3);
  assert.ok(Math.abs(poly.geometry.vertices[1].y - 0) < 1e-3);
  assert.ok(Math.abs(poly.geometry.vertices[1].bulge - Math.tan(Math.PI / 8)) < 1e-5, 'CCW 90-deg turn bulge must equal +tan(pi/8)');
  assert.ok(Math.abs(poly.geometry.vertices[2].x - 1000) < 1e-3);
  assert.ok(Math.abs(poly.geometry.vertices[2].y - 150) < 1e-3);

  // Verify primitive tessellates the filleted bulge elbow smoothly
  const polyPrim = session.renderModel.primitives.find((p) => p.sourceEntityId === poly.id && p.type === 'polyline');
  assert.ok(polyPrim && polyPrim.points.length > 4, 'RenderModel must tessellate filleted bulge arc into >4 points');

  session.undo();
  assert.equal(poly.geometry.vertices.length, 3);
  assert.equal(poly.geometry.vertices[1].x, 1000);
  session.redo();
  assert.equal(poly.geometry.vertices.length, 4);
});

test('Mini-Phase 7: AutoTeeCommand trims/extends branch, splits interior header, and orients SYM_TEE', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const header = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 2000, y: 0, z: 0 } } });
  // Branch approaches from +Y with 100mm gap (starts at y=100, ends at y=800)
  const branchTop = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 1000, y: 100, z: 0 }, end: { x: 1000, y: 800, z: 0 } } });
  // Second header + branch from -Y to verify 180-deg flip orientation
  const header2 = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 2000, z: 0 }, end: { x: 2000, y: 2000, z: 0 } } });
  const branchBot = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 1000, y: 1950, z: 0 }, end: { x: 1000, y: 1200, z: 0 } } });

  session.executeCommand(new AddEntityCommand(header));
  session.executeCommand(new AddEntityCommand(branchTop));
  session.executeCommand(new AddEntityCommand(header2));
  session.executeCommand(new AddEntityCommand(branchBot));
  const countBefore = cadDoc.entities.length;

  const teeCmdTop = new AutoTeeCommand({ headerId: header.id, branchId: branchTop.id });
  session.executeCommand(teeCmdTop);

  // Branch endpoint snapped cleanly onto y=0
  assert.ok(Math.abs(branchTop.geometry.start.y - 0) < 1e-3, 'Branch must extend cleanly to y=0 header');
  // Header split + SYM_TEE INSERT added (+2 entities)
  assert.equal(cadDoc.entities.length, countBefore + 2);
  const insertTop = teeCmdTop.createdEntities.find((e) => e.type === 'INSERT');
  assert.ok(insertTop, 'Must create SYM_TEE INSERT');
  assert.equal(insertTop.attributes.blockName, 'SYM_TEE');
  assert.ok(Math.abs(insertTop.geometry.rotation - 0) < 1e-2, '+Y branch on +X header should orient SYM_TEE at 0°');

  // Verify bottom branch rotates SYM_TEE by 180° so branch leg points downward (-Y)
  const teeCmdBot = new AutoTeeCommand({ headerId: header2.id, branchId: branchBot.id });
  session.executeCommand(teeCmdBot);
  const insertBot = teeCmdBot.createdEntities.find((e) => e.type === 'INSERT');
  assert.ok(Math.abs(insertBot.geometry.rotation - 180) < 1e-2, '-Y branch on +X header should orient SYM_TEE at 180°');

  // Undo both cleanly
  session.undo();
  session.undo();
  assert.equal(cadDoc.entities.length, countBefore);
  assert.equal(branchTop.geometry.start.y, 100);
});

test('Mini-Phase 7: CadModifyController interactive AUTO_BEND (preselected, 1-click corner, polyline vertex)', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const modifyCtrl = new CadModifyController({ cadSession: session });

  // 1. Preselected 2-line pair immediate Auto-Bend
  const l1 = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 1000, y: 0, z: 0 } } });
  const l2 = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 1000, y: 0, z: 0 }, end: { x: 1000, y: 1000, z: 0 } } });
  session.executeCommand(new AddEntityCommand(l1));
  session.executeCommand(new AddEntityCommand(l2));
  session.selectionManager.select([l1.id, l2.id]);

  const preRes = modifyCtrl.activateTool(CadModifyTool.AUTO_BEND, { radius: 150 });
  assert.equal(preRes.ok, true);
  assert.equal(preRes.createdArc?.type, 'ARC');
  assert.equal(preRes.createdArc?.geometry.radius, 150);

  // 2. 1-click corner detection near shared endpoint
  const l3 = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 3000, y: 0, z: 0 }, end: { x: 4000, y: 0, z: 0 } } });
  const l4 = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 4000, y: 0, z: 0 }, end: { x: 4000, y: 1000, z: 0 } } });
  session.executeCommand(new AddEntityCommand(l3));
  session.executeCommand(new AddEntityCommand(l4));
  session.selectionManager.clear();

  modifyCtrl.activateTool(CadModifyTool.AUTO_BEND, { radius: 200 });
  const oneClickRes = modifyCtrl.processAction(null, { x: 4010, y: -10, z: 0 });
  assert.equal(oneClickRes.ok, true);
  assert.equal(oneClickRes.kind, 'line-fillet');
  assert.equal(oneClickRes.createdArc.geometry.radius, 200);

  // 3. 1-click LWPOLYLINE corner vertex
  const poly = new DxfEntity({
    type: 'LWPOLYLINE',
    layerId: '0',
    geometry: { vertices: [{ x: 6000, y: 0, bulge: 0 }, { x: 7000, y: 0, bulge: 0 }, { x: 7000, y: 1000, bulge: 0 }], closed: false, elevation: 0 },
  });
  session.executeCommand(new AddEntityCommand(poly));
  modifyCtrl.activateTool(CadModifyTool.AUTO_BEND, { radius: 150 });
  const polyRes = modifyCtrl.processAction(poly, { x: 7005, y: 5, z: 0 });
  assert.equal(polyRes.ok, true);
  assert.equal(polyRes.kind, 'polyline-bulge');
  assert.equal(poly.geometry.vertices.length, 4);
});

test('Mini-Phase 7: CadModifyController interactive AUTO_TEE (2-click & 1-click T-junction)', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const modifyCtrl = new CadModifyController({ cadSession: session });
  const h = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 5000, z: 0 }, end: { x: 2000, y: 5000, z: 0 } } });
  const b = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 800, y: 5050, z: 0 }, end: { x: 800, y: 5800, z: 0 } } });
  session.executeCommand(new AddEntityCommand(h));
  session.executeCommand(new AddEntityCommand(b));

  modifyCtrl.activateTool(CadModifyTool.AUTO_TEE);
  const s2 = modifyCtrl.processAction(h, { x: 400, y: 5000, z: 0 });
  assert.equal(s2.step, 2);
  const res = modifyCtrl.processAction(b, { x: 800, y: 5400, z: 0 });
  assert.equal(res.ok, true);
  assert.ok(Math.abs(res.junctionPoint.x - 800) < 1e-3);
  assert.ok(Math.abs(res.junctionPoint.y - 5000) < 1e-3);
  assert.ok(Math.abs(b.geometry.start.y - 5000) < 1e-3);
});
