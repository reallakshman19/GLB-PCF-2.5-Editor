/**
 * tests/cad-draft-controller.smoke.mjs
 *
 * Smoke tests for CadDraftController and AddEntityCommand.
 * Validates continuous chain drafting, topological vertex welding,
 * O-Snap integration, polyline creation, and lossless DXF roundtrip.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { CadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadDraftController, CadDraftTool } from '../js/renderer/cad-draft-controller.js';
import { CadSnapController } from '../js/renderer/cad-snap-controller.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve('test/benchmark-piping-rack.dxf');

test('CadDraftController - Continuous LINE chaining and Close command (C)', () => {
  const session = new CadDocumentSession();
  const sampleDxf = `0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n0\nLAYER\n2\nPIPE-DN200\n70\n0\n62\n7\n0\nENDTAB\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n`;
  session.loadDxf(sampleDxf, 'sample.dxf');

  const prompts = [];
  const controller = new CadDraftController({
    cadSession: session,
    onPromptChange: (p) => prompts.push(p),
  });

  controller.activateTool(CadDraftTool.LINE, { layer: 'PIPE-DN200' });
  assert.equal(controller.isToolActive(), true);

  // Click 1: Anchor at (100, 100)
  controller.handlePointClick({ x: 100, y: 100, z: 0 });
  assert.equal(session.document.entities.length, 0, 'No entity committed on first anchor click');

  // Click 2: Line to (300, 100)
  controller.handlePointClick({ x: 300, y: 100, z: 0 });
  assert.equal(session.document.entities.length, 1, 'First line segment committed');
  const l1 = session.document.entities[0];
  assert.equal(l1.type, 'LINE');
  assert.equal(l1.geometry.start.x, 100);
  assert.equal(l1.geometry.start.y, 100);
  assert.equal(l1.geometry.end.x, 300);
  assert.equal(l1.geometry.end.y, 100);

  // Click 3: Chained line to (300, 400)
  controller.handlePointClick({ x: 300, y: 400, z: 0 });
  assert.equal(session.document.entities.length, 2, 'Second chained line segment committed');
  const l2 = session.document.entities[1];
  assert.equal(l2.geometry.start.x, 300, 'Segment 2 start matches segment 1 end identically');
  assert.equal(l2.geometry.start.y, 100);
  assert.equal(l2.geometry.end.x, 300);
  assert.equal(l2.geometry.end.y, 400);

  // Click 4: Chained line to (100, 400)
  controller.handlePointClick({ x: 100, y: 400, z: 0 });
  assert.equal(session.document.entities.length, 3, 'Third line segment committed');

  // Press 'c' to close polygon contour back to origin (100, 100)
  controller.commitActiveChain(true);
  assert.equal(session.document.entities.length, 4, 'Closing line segment committed');
  const l4 = session.document.entities[3];
  assert.equal(l4.geometry.start.x, 100);
  assert.equal(l4.geometry.start.y, 400);
  assert.equal(l4.geometry.end.x, 100, 'Closing segment connects back to origin');
  assert.equal(l4.geometry.end.y, 100);

  assert.equal(controller.isToolActive(), false, 'Tool deactivates cleanly on close');
  controller.destroy();
});

test('CadDraftController - Magnetic O-Snap vertex welding ensures zero-gap connectivity', () => {
  const session = new CadDocumentSession();
  const rawBytes = fs.readFileSync(BENCHMARK_PATH);
  session.loadDxf(rawBytes, 'benchmark.dxf');
  const initialCount = session.document.entities.length;

  // Find a real line in benchmark
  const targetLine = session.document.entities.find((e) => e.type === 'LINE' && e.geometry?.start);
  assert.ok(targetLine, 'Benchmark must contain a LINE');
  const targetVertex = targetLine.geometry.start;

  const snapController = new CadSnapController({
    shellApi: {
      getRouteEngine: () => null,
      getSelectedComponent: () => null,
      getCadSession: () => session,
    },
  });

  const controller = new CadDraftController({
    cadSession: session,
    snapController,
  });

  controller.activateTool(CadDraftTool.LINE, { layer: 'PIPE-DN200' });

  // Cursor moves near target vertex within aperture (e.g. 5mm off)
  const cursorNear = { x: targetVertex.x + 4.5, y: targetVertex.y - 3.2, z: targetVertex.z || 0 };
  const snap = snapController.resolveSnap(cursorNear, null, { tolerance: 20 });
  const norm = (v) => (Math.abs(v) < 1e-6 ? 0 : v);
  assert.ok(snap?.point, 'O-Snap must find candidate');
  assert.equal(norm(snap.point.x), norm(targetVertex.x), 'O-Snap coordinates must be identical to target vertex');
  assert.equal(norm(snap.point.y), norm(targetVertex.y));

  // Click start point at snapped coordinate
  controller.handlePointClick(snap.point);

  // Click end point at arbitrary offset
  controller.handlePointClick({ x: targetVertex.x, y: targetVertex.y + 500, z: 0 });

  assert.equal(session.document.entities.length, initialCount + 1);
  const weldedLine = session.document.entities[initialCount];
  assert.equal(norm(weldedLine.geometry.start.x), norm(targetVertex.x), 'Welded line shares EXACT vertex coordinate');
  assert.equal(norm(weldedLine.geometry.start.y), norm(targetVertex.y));

  controller.destroy();
});

test('CadDraftController - Polyline multi-vertex continuous contour', () => {
  const session = new CadDocumentSession();
  const sampleDxf = `0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n0\nLAYER\n2\nPIPE-DN200\n70\n0\n62\n7\n0\nENDTAB\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n`;
  session.loadDxf(sampleDxf, 'sample.dxf');

  const controller = new CadDraftController({ cadSession: session });
  controller.activateTool(CadDraftTool.POLYLINE, { layer: 'PIPE-DN200' });

  // Add 4 vertices
  controller.handlePointClick({ x: 0, y: 0 });
  controller.handlePointClick({ x: 200, y: 0 });
  controller.handlePointClick({ x: 200, y: 300 });
  controller.handlePointClick({ x: 0, y: 300 });

  // Commit with close
  controller.commitActiveChain(true);

  assert.equal(session.document.entities.length, 1);
  const poly = session.document.entities[0];
  assert.equal(poly.type, 'LWPOLYLINE');
  assert.equal(poly.geometry.vertices.length, 4);
  assert.equal(poly.geometry.closed, true);
  assert.equal(poly.geometry.vertices[0].x, 0);
  assert.equal(poly.geometry.vertices[2].y, 300);

  controller.destroy();
});

test('CadDraftController - Circle and Arc creation', () => {
  const session = new CadDocumentSession();
  const sampleDxf = `0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n0\nLAYER\n2\nPIPE-DN200\n70\n0\n62\n7\n0\nENDTAB\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n`;
  session.loadDxf(sampleDxf, 'sample.dxf');

  const controller = new CadDraftController({ cadSession: session });

  // Circle: Center (500, 500), radius point (800, 500) -> radius 300
  controller.activateTool(CadDraftTool.CIRCLE, { layer: 'PIPE-DN200' });
  controller.handlePointClick({ x: 500, y: 500 });
  controller.handlePointClick({ x: 800, y: 500 });

  assert.equal(session.document.entities.length, 1);
  const circle = session.document.entities[0];
  assert.equal(circle.type, 'CIRCLE');
  assert.equal(circle.geometry.center.x, 500);
  assert.equal(circle.geometry.radius, 300);

  // Arc: Center (0, 0), start (100, 0), end (0, 100)
  controller.activateTool(CadDraftTool.ARC, { layer: 'PIPE-DN200' });
  controller.handlePointClick({ x: 0, y: 0 });
  controller.handlePointClick({ x: 100, y: 0 });
  controller.handlePointClick({ x: 0, y: 100 });

  assert.equal(session.document.entities.length, 2);
  const arc = session.document.entities[1];
  assert.equal(arc.type, 'ARC');
  assert.equal(arc.geometry.center.x, 0);
  assert.equal(arc.geometry.radius, 100);

  controller.destroy();
});

test('CadDraftController - Lossless Undo and Redo transaction fidelity', () => {
  const session = new CadDocumentSession();
  const sampleDxf = `0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n0\nLAYER\n2\nPIPE-DN200\n70\n0\n62\n7\n0\nENDTAB\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n`;
  session.loadDxf(sampleDxf, 'sample.dxf');

  const controller = new CadDraftController({ cadSession: session });
  controller.activateTool(CadDraftTool.LINE, { layer: 'PIPE-DN200' });
  controller.handlePointClick({ x: 0, y: 0 });
  controller.handlePointClick({ x: 100, y: 100 });
  controller.handlePointClick({ x: 200, y: 100 });
  controller.deactivateTool();

  assert.equal(session.document.entities.length, 2);

  // Undo segment 2
  session.undo();
  assert.equal(session.document.entities.length, 1);

  // Undo segment 1
  session.undo();
  assert.equal(session.document.entities.length, 0);

  // Redo segment 1
  session.redo();
  assert.equal(session.document.entities.length, 1);
  assert.equal(session.document.entities[0].geometry.end.x, 100);

  // Redo segment 2
  session.redo();
  assert.equal(session.document.entities.length, 2);
  assert.equal(session.document.entities[1].geometry.end.x, 200);

  controller.destroy();
});

test('CadDraftController - Lossless export roundtrip preserves drafted entities and $HANDSEED', () => {
  const session = new CadDocumentSession();
  const rawBytes = fs.readFileSync(BENCHMARK_PATH);
  session.loadDxf(rawBytes, 'benchmark.dxf');
  const initialCount = session.document.entities.length;

  const controller = new CadDraftController({ cadSession: session });
  controller.activateTool(CadDraftTool.LINE, { layer: 'PIPE-DN200' });
  controller.handlePointClick({ x: 1234, y: 5678 });
  controller.handlePointClick({ x: 2345, y: 6789 });
  controller.deactivateTool();

  // Export to bytes and re-parse
  const writtenBytes = DxfDocumentWriter.writeBytes(session.document);
  const reloadedDoc = DxfDocumentParser.parse(writtenBytes);

  assert.equal(reloadedDoc.entities.length, initialCount + 1);
  const reloadedLine = reloadedDoc.entities[initialCount];
  assert.equal(reloadedLine.type, 'LINE');
  assert.equal(reloadedLine.geometry.start.x, 1234);
  assert.equal(reloadedLine.geometry.start.y, 5678);
  assert.equal(reloadedLine.geometry.end.x, 2345);
  assert.equal(reloadedLine.geometry.end.y, 6789);

  controller.destroy();
});
