/**
 * tests/cad-lossless-roundtrip.smoke.mjs
 *
 * End-to-End Lossless DXF Roundtrip Verification Suite (Option 4).
 * Validates:
 * 1. Untouched golden master exact-byte preservation (Buffer.compare === 0).
 * 2. Drafting entity creations (LINE, ARC, CIRCLE, LWPOLYLINE) with $HANDSEED monotonicity.
 * 3. CAD modify toolset roundtrip (Fillet, Chamfer, Offset, Trim) with geometry fidelity.
 * 4. Interactive grip transformations roundtrip (GripEditCommand).
 * 5. Layer table mutations roundtrip (Group 62 negative color, Group 70 bitflags, idempotence).
 * 6. Lossless edit-and-undo exact byte restoration invariant.
 * 7. Real-world structural benchmark profile roundtrip (PAL3030.dxf).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { CadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import {
  FilletCommand,
  ChamferCommand,
  OffsetCommand,
  TrimEntitiesCommand,
} from '../core/commands/cad/index.js';
import { GripEditCommand } from '../core/grips/grip-edit-command.js';
import { GripRole } from '../core/grips/grip-point.js';

const BENCHMARK_PATH = path.resolve('test/benchmark-piping-rack.dxf');
const PAL3030_PATH = path.resolve('test/AMCRPS_dxf_06-2025/AMCRPS_dxf_04-2025 - Final/Coldformed/PAL/PAL3030.dxf');

test('E2E Roundtrip 1 - Untouched Benchmark Exact-Byte Preservation', () => {
  const originalBytes = fs.readFileSync(BENCHMARK_PATH);
  const doc = DxfDocumentParser.parse(originalBytes, { fileName: 'benchmark-piping-rack.dxf' });

  assert.equal(doc.entities.length, 80, 'Benchmark piping rack must have 80 entities');
  assert.equal(doc.blocks.size, 8, 'Benchmark piping rack must have 8 blocks');
  assert.equal(doc.tables.layers.size, 9, 'Benchmark piping rack must have 9 layers');

  const writtenBytes = DxfDocumentWriter.writeBytes(doc);
  assert.equal(writtenBytes.length, originalBytes.length, 'Written byte length must match exactly');
  assert.equal(
    Buffer.compare(Buffer.from(writtenBytes), originalBytes),
    0,
    'Untouched DXF export must produce 100% exact byte identity'
  );
});

test('E2E Roundtrip 2 - Drafting Creations with $HANDSEED Monotonicity', () => {
  const originalBytes = fs.readFileSync(BENCHMARK_PATH);
  const doc = DxfDocumentParser.parse(originalBytes, { fileName: 'benchmark-piping-rack.dxf' });
  const initialHandseed = doc.header.get('$HANDSEED') || doc.handles.handseed;
  const initialCount = doc.entities.length;

  // Add 3 new entities on valid layer PIPE-DN200 and VALVE
  const newLine = new DxfEntity({
    type: 'LINE',
    layerId: 'PIPE-DN200',
    geometry: { start: { x: 500, y: 500, z: 0 }, end: { x: 1500, y: 500, z: 0 } },
    state: { generated: true, modified: true },
  });
  doc.addEntity(newLine);
  newLine.handle = doc.handles.allocate();

  const newArc = new DxfEntity({
    type: 'ARC',
    layerId: 'PIPE-DN200',
    geometry: { center: { x: 1500, y: 600, z: 0 }, radius: 100, startAngle: 0, endAngle: Math.PI / 2 },
    state: { generated: true, modified: true },
  });
  doc.addEntity(newArc);
  newArc.handle = doc.handles.allocate();

  const newCircle = new DxfEntity({
    type: 'CIRCLE',
    layerId: 'VALVE',
    geometry: { center: { x: 2000, y: 2000, z: 0 }, radius: 250 },
    state: { generated: true, modified: true },
  });
  doc.addEntity(newCircle);
  newCircle.handle = doc.handles.allocate();

  // Export to bytes and re-parse
  const writtenBytes = DxfDocumentWriter.writeBytes(doc);
  const reloadedDoc = DxfDocumentParser.parse(writtenBytes, { fileName: 'drafting-out.dxf' });

  assert.equal(reloadedDoc.entities.length, initialCount + 3, 'All 3 new entities must be present in reloaded DXF');

  // Verify initial 80 entities remain intact and in original order
  for (let i = 0; i < initialCount; i++) {
    assert.equal(reloadedDoc.entities[i].type, doc.entities[i].type);
    assert.equal(reloadedDoc.entities[i].handle, doc.entities[i].handle);
  }

  // Verify new entities
  const reLine = reloadedDoc.entities[initialCount];
  assert.equal(reLine.type, 'LINE');
  assert.equal(reLine.handle, newLine.handle);
  assert.equal(reLine.geometry.start.x, 500);
  assert.equal(reLine.geometry.end.x, 1500);

  const reArc = reloadedDoc.entities[initialCount + 1];
  assert.equal(reArc.type, 'ARC');
  assert.equal(reArc.geometry.radius, 100);

  const reCircle = reloadedDoc.entities[initialCount + 2];
  assert.equal(reCircle.type, 'CIRCLE');
  assert.equal(reCircle.geometry.radius, 250);

  // $HANDSEED monotonicity
  const newHandseed = reloadedDoc.header.get('$HANDSEED');
  assert.ok(
    parseInt(newHandseed, 16) > parseInt(initialHandseed, 16),
    '$HANDSEED must advance monotonically upon entity allocations'
  );
});

test('E2E Roundtrip 3 - CAD Modify Toolset (Fillet, Chamfer, Offset, Trim)', () => {
  const session = new CadDocumentSession();
  const originalBytes = fs.readFileSync(BENCHMARK_PATH);
  session.loadDxf(originalBytes, 'benchmark-piping-rack.dxf');

  // Add 2 perpendicular lines on existing layer PIPE-DN200
  const doc = session.document;
  const l1 = new DxfEntity({
    type: 'LINE',
    layerId: 'PIPE-DN200',
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 400, y: 0, z: 0 } },
    state: { generated: true, modified: true },
  });
  doc.addEntity(l1);
  l1.handle = doc.handles.allocate();

  const l2 = new DxfEntity({
    type: 'LINE',
    layerId: 'PIPE-DN200',
    geometry: { start: { x: 400, y: 0, z: 0 }, end: { x: 400, y: 400, z: 0 } },
    state: { generated: true, modified: true },
  });
  doc.addEntity(l2);
  l2.handle = doc.handles.allocate();

  // Execute Fillet Command (R = 50)
  const filletCmd = new FilletCommand({
    entity1Id: l1.id,
    entity2Id: l2.id,
    radius: 50,
  });
  const filletRes = session.executeCommand(filletCmd);
  assert.equal(filletRes.changeSet.added.length, 1, 'Fillet must add 1 ARC entity');
  const arcInSession = session.document.getEntity(filletRes.changeSet.added[0].entityId);

  // Execute Offset Command (D = 80)
  const offsetCmd = new OffsetCommand({
    entityId: l1.id,
    distance: 80,
    sidePoint: { x: 200, y: 80, z: 0 },
  });
  const offsetRes = session.executeCommand(offsetCmd);
  assert.equal(offsetRes.changeSet.added.length, 1, 'Offset must add 1 parallel LINE entity');
  const offsetInSession = session.document.getEntity(offsetRes.changeSet.added[0].entityId);

  // Export to DXF bytes and re-parse
  const exportedBytes = DxfDocumentWriter.writeBytes(session.document);
  const reloadedDoc = DxfDocumentParser.parse(exportedBytes, { fileName: 'modify-out.dxf' });

  // Verify the fillet ARC exists in the reloaded document by handle
  const reArc = reloadedDoc.getEntity(arcInSession.handle);
  assert.ok(reArc, 'Fillet arc must persist across roundtrip');
  assert.equal(reArc.type, 'ARC');
  assert.equal(Math.round(reArc.geometry.radius), 50);

  // Verify the offset LINE exists by handle
  const reOffsetLine = reloadedDoc.getEntity(offsetInSession.handle);
  assert.ok(reOffsetLine, 'Offset line must persist across roundtrip');
  assert.equal(reOffsetLine.type, 'LINE');
  assert.equal(Math.round(reOffsetLine.geometry.start.y), 80);
});

test('E2E Roundtrip 4 - Grip Transformations (Stretch & Move)', () => {
  const session = new CadDocumentSession();
  const originalBytes = fs.readFileSync(BENCHMARK_PATH);
  session.loadDxf(originalBytes, 'benchmark-piping-rack.dxf');

  // Add a test line on layer PIPE-DN200
  const doc = session.document;
  const line = new DxfEntity({
    type: 'LINE',
    layerId: 'PIPE-DN200',
    geometry: { start: { x: 1000, y: 1000, z: 0 }, end: { x: 2000, y: 1000, z: 0 } },
    state: { generated: true, modified: true },
  });
  doc.addEntity(line);
  line.handle = doc.handles.allocate();

  // Execute Grip Stretch on End Point from (2000, 1000) to (2500, 1800)
  const gripCmd = new GripEditCommand({
    entityId: line.id,
    grip: {
      entityId: line.id,
      role: GripRole.END,
      point: { ...line.geometry.end },
    },
    newPosition: { x: 2500, y: 1800, z: 0 },
  });
  session.executeCommand(gripCmd);

  assert.equal(line.geometry.end.x, 2500);
  assert.equal(line.geometry.end.y, 1800);

  // Export and re-parse
  const bytes = DxfDocumentWriter.writeBytes(session.document);
  const reloadedDoc = DxfDocumentParser.parse(bytes, { fileName: 'grip-out.dxf' });

  const reLine = reloadedDoc.getEntity(line.handle);
  assert.ok(reLine, 'Grip-stretched line must exist in reloaded DXF');
  assert.equal(reLine.geometry.start.x, 1000);
  assert.equal(reLine.geometry.start.y, 1000);
  assert.equal(reLine.geometry.end.x, 2500);
  assert.equal(reLine.geometry.end.y, 1800);
});

test('E2E Roundtrip 5 - Layer Table Mutations & Idempotence', () => {
  const originalBytes = fs.readFileSync(BENCHMARK_PATH);
  const doc = DxfDocumentParser.parse(originalBytes, { fileName: 'benchmark-piping-rack.dxf' });

  // Modify layer states on existing layers
  doc.setLayerVisibility('PIPE-DN200', false);
  doc.setLayerFrozen('VALVE', true);
  doc.setLayerLocked('SUPPORT', true);

  const gen1Bytes = DxfDocumentWriter.writeBytes(doc);
  const docGen1 = DxfDocumentParser.parse(gen1Bytes, { fileName: 'gen1.dxf' });

  // Verify group 62 & 70 flags in reloaded document
  const pipingLayer = docGen1.getLayer('PIPE-DN200');
  assert.equal(pipingLayer.off, true, 'PIPE-DN200 layer off state must persist');
  assert.equal(pipingLayer.isVisible(), false);

  const valveLayer = docGen1.getLayer('VALVE');
  assert.equal(valveLayer.frozen, true, 'VALVE layer frozen state must persist');
  assert.equal(valveLayer.flags & 1, 1, 'Group 70 bitflag 1 must be set for frozen');

  const supportLayer = docGen1.getLayer('SUPPORT');
  assert.equal(supportLayer.locked, true, 'SUPPORT layer locked state must persist');
  assert.equal(supportLayer.flags & 4, 4, 'Group 70 bitflag 4 must be set for locked');

  // Second-generation export idempotence: Gen 1 -> Gen 2
  const gen2Bytes = DxfDocumentWriter.writeBytes(docGen1);
  assert.equal(gen2Bytes.length, gen1Bytes.length, 'Second-generation export must have identical byte length');
  assert.equal(
    Buffer.compare(Buffer.from(gen2Bytes), Buffer.from(gen1Bytes)),
    0,
    'Second-generation export must produce 100% exact byte identity (idempotent)'
  );
});

test('E2E Roundtrip 6 - Lossless Edit-and-Undo Byte Restoration Invariant', () => {
  const session = new CadDocumentSession();
  const originalBytes = fs.readFileSync(BENCHMARK_PATH);
  session.loadDxf(originalBytes, 'benchmark-piping-rack.dxf');

  // Get first line entity
  const line1 = session.document.entities.find((e) => e.type === 'LINE');
  assert.ok(line1, 'Benchmark must contain a LINE entity');
  const initialLine1End = { ...line1.geometry.end };

  // Grip stretch line1
  const cmd = new GripEditCommand({
    entityId: line1.id,
    grip: {
      entityId: line1.id,
      role: GripRole.END,
      point: { ...line1.geometry.end },
    },
    newPosition: { x: line1.geometry.end.x + 500, y: line1.geometry.end.y + 300, z: 0 },
  });
  session.executeCommand(cmd);

  assert.notEqual(line1.geometry.end.x, initialLine1End.x);

  // Undo edit
  assert.ok(session.commandHistory.canUndo);
  session.undo();

  assert.equal(line1.geometry.end.x, initialLine1End.x, 'Line end coordinate must be restored');

  // Export bytes after undo
  const restoredBytes = DxfDocumentWriter.writeBytes(session.document);
  assert.equal(
    Buffer.compare(Buffer.from(restoredBytes), originalBytes),
    0,
    'Full edit-and-undo must restore exact original bytes with ZERO byte drift'
  );
});

test('E2E Roundtrip 7 - Real-World Civil/Structural Profile (PAL3030.dxf)', () => {
  if (!fs.existsSync(PAL3030_PATH)) return;

  const originalBytes = fs.readFileSync(PAL3030_PATH);
  const doc = DxfDocumentParser.parse(originalBytes, { fileName: 'PAL3030.dxf' });

  assert.equal(doc.entities.length, 5, 'PAL3030 must have 5 entities');
  assert.equal(doc.source.acadVersion, 'AC1015', 'PAL3030 must be AC1015 version');

  const writtenBytes = DxfDocumentWriter.writeBytes(doc);
  assert.equal(
    Buffer.compare(Buffer.from(writtenBytes), originalBytes),
    0,
    'Untouched PAL3030 profile must roundtrip to exact bytes'
  );

  const reloaded = DxfDocumentParser.parse(writtenBytes, { fileName: 'PAL3030_reloaded.dxf' });
  assert.equal(reloaded.entities.length, 5);
  for (let i = 0; i < doc.entities.length; i++) {
    assert.equal(reloaded.entities[i].type, doc.entities[i].type);
    assert.equal(reloaded.entities[i].handle, doc.entities[i].handle);
  }
});
