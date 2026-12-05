/**
 * tests/cad-spline-edit-hardening.smoke.mjs
 *
 * Smoke test for Mini-Phase 8:
 * 1. Native 2D SPLINE drafting (clamped uniform knots, non-approximate render, lossless DXF export, Undo/Redo).
 * 2. 2D ARC drafting angle bugfix (center.y typo fixed + normalized 0..360 DXF degrees).
 * 3. Hardened CadModifyController EXTEND & TRIM on full benchmark DXF (coplanar edge filtering + spatial-index pick fallback).
 * 4. Hardened CadModifyController try/catch error guards on parallel lines / invalid picks.
 * 5. Keyboard shortcuts (T, E, O, F, C) and +/- live parameter adjustments.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadDraftController, CadDraftTool, buildClampedUniformKnots } from '../js/renderer/cad-draft-controller.js';
import { CadModifyController, CadModifyTool } from '../js/renderer/cad-modify-controller.js';
import { AddEntityCommand } from '../core/commands/cad/index.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve(__dirname, '../test/benchmark-piping-rack.dxf');

test('Mini-Phase 8: Native 2D SPLINE drafting creates valid clamped B-spline & exports cleanly', async () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');
  const initialCount = cadDoc.entities.length;

  const draft = new CadDraftController({ cadSession: session });
  draft.activateTool(CadDraftTool.SPLINE);
  draft.handlePointClick({ x: 0, y: 0 });
  draft.handlePointClick({ x: 500, y: 800 });
  draft.handlePointClick({ x: 1200, y: -400 });
  draft.handlePointClick({ x: 2000, y: 300 });
  draft.commitActiveChain(false);

  assert.equal(cadDoc.entities.length, initialCount + 1, 'SPLINE must commit 1 entity');
  const spline = cadDoc.entities.at(-1);
  assert.equal(spline.type, 'SPLINE');
  assert.equal(spline.geometry.degree, 3);
  assert.equal(spline.geometry.controlPoints.length, 4);
  assert.deepEqual(spline.geometry.knots, buildClampedUniformKnots(4, 3));

  const prim = session.renderModel.primitives.find((p) => p.sourceEntityId === spline.id);
  assert.ok(prim && prim.type === 'spline' && prim.points.length > 4, 'RenderModel must sample smooth spline points');
  assert.equal(prim.approximate, false, 'Native SPLINE must sample without approximate fallback');

  // Verify DXF serialization writes 0 SPLINE cleanly
  const outDxf = DxfDocumentWriter.write(cadDoc);
  assert.ok(outDxf.includes('\nSPLINE\n') || outDxf.includes('\r\nSPLINE\r\n'), 'Exported DXF must contain SPLINE record');

  session.undo();
  assert.equal(cadDoc.entities.length, initialCount);
  session.redo();
  assert.equal(cadDoc.entities.length, initialCount + 1);
});

test('Mini-Phase 8: 2D ARC drafting uses exact center (x, y) and normalized DXF degrees', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const draft = new CadDraftController({ cadSession: session });
  draft.activateTool(CadDraftTool.ARC);
  // Center at (500, 300) — non-square so x != y catches the old anchorPoint.x typo!
  draft.handlePointClick({ x: 500, y: 300 });
  draft.handlePointClick({ x: 700, y: 300 }); // 0 deg, radius 200
  draft.handlePointClick({ x: 500, y: 500 }); // 90 deg

  const arc = cadDoc.entities.at(-1);
  assert.equal(arc.type, 'ARC');
  assert.equal(arc.geometry.radius, 200);
  assert.ok(Math.abs(arc.geometry.startAngle - 0) < 1e-4, `Expected startAngle 0°, got ${arc.geometry.startAngle}`);
  assert.ok(Math.abs(arc.geometry.endAngle - 90) < 1e-4, `Expected endAngle 90°, got ${arc.geometry.endAngle}`);
});

test('Mini-Phase 8: Hardened CadModifyController EXTEND & TRIM work on benchmark DXF with spatial fallback', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const modify = new CadModifyController({ cadSession: session });

  // Boundary + short line to extend, then crossing line to trim
  const boundary = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 1000, y: 0, z: 0 }, end: { x: 1000, y: 1000, z: 0 } } });
  const stub = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 500, z: 0 }, end: { x: 600, y: 500, z: 0 } } });
  const cutter = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 400, y: 0, z: 0 }, end: { x: 400, y: 1000, z: 0 } } });
  session.executeCommand(new AddEntityCommand(boundary));
  session.executeCommand(new AddEntityCommand(stub));
  session.executeCommand(new AddEntityCommand(cutter));

  // EXTEND with hitEntity=null (exercises spatial-index fallback + coplanar LINE boundary filtering on benchmark DXF)
  modify.activateTool(CadModifyTool.EXTEND);
  const extRes = modify.processAction(null, { x: 590, y: 505, z: 0 });
  assert.equal(extRes?.ok, true, `EXTEND must succeed on benchmark DXF without boundary-type error: ${extRes?.error}`);
  assert.ok(Math.abs(stub.geometry.end.x - 1000) < 1e-3, 'Stub must extend cleanly to x=1000 boundary');

  // TRIM overhang on left of cutter with spatial fallback
  modify.activateTool(CadModifyTool.TRIM);
  const trimRes = modify.processAction(null, { x: 150, y: 495, z: 0 });
  assert.equal(trimRes?.ok, true);
  assert.ok(Math.abs(stub.geometry.start.x - 400) < 1e-3, 'Stub start must trim cleanly to x=400 cutter');
});

test('Mini-Phase 8: Graceful try/catch error guards & T/E/O/F/C shortcuts + +/- param tuning', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const prompts = [];
  const modify = new CadModifyController({ cadSession: session, onPromptChange: (p) => prompts.push(p) });

  // Invalid OFFSET (e.g. negative or unsupported / missing side or error) or parallel FILLET shouldn't crash
  const p1 = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 0, z: 0 } } });
  const p2 = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 50, z: 0 }, end: { x: 100, y: 50, z: 0 } } });
  session.executeCommand(new AddEntityCommand(p1));
  session.executeCommand(new AddEntityCommand(p2));

  // Verify T, E, O, F, C keyboard activation & +/- tuning
  modify.handleKeyDown({ key: 't', preventDefault() {} });
  assert.equal(modify.activeTool, CadModifyTool.TRIM);
  modify.handleKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(modify.isToolActive(), false);

  modify.handleKeyDown({ key: 'f', preventDefault() {} });
  assert.equal(modify.activeTool, CadModifyTool.FILLET);
  const oldR = modify.params.filletRadius;
  modify.handleKeyDown({ key: '+', preventDefault() {} });
  assert.equal(modify.params.filletRadius, oldR + 10);

  // Parallel lines FILLET executes cleanly without crashing controller state
  modify.processAction(p1, { x: 50, y: 0 });
  const parRes = modify.processAction(p2, { x: 50, y: 50 });
  assert.equal(parRes.ok, true);
  assert.equal(modify.step, 1);

  // OFFSET on width-bearing curved bulge LWPOLYLINE rejects in validateEditing; controller catches gracefully
  modify.activateTool(CadModifyTool.OFFSET, { distance: 50 });
  const curvedPoly = new DxfEntity({
    type: 'LWPOLYLINE',
    layerId: '0',
    geometry: { vertices: [{ x: 0, y: 0, bulge: 1, startWidth: 2, endWidth: 2 }, { x: 100, y: 0, bulge: 0 }], closed: false, elevation: 0 },
  });
  session.executeCommand(new AddEntityCommand(curvedPoly));
  modify.processAction(curvedPoly, { x: 50, y: 0 });
  const offFail = modify.processAction(null, { x: 50, y: 50 });
  assert.equal(offFail.ok, false, 'Should catch OffsetCommand error gracefully instead of throwing');
  assert.ok(prompts.at(-1).includes('OFFSET error'), `Expected error prompt, got: ${prompts.at(-1)}`);
});
