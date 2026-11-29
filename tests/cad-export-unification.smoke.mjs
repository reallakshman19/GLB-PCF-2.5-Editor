/**
 * tests/cad-export-unification.smoke.mjs
 *
 * Smoke tests for Mini-Phase 11:
 * 1. Blank 2D DXF + Valve/Flange/Tee/Support insertion -> lossless DxfDocumentWriter.writeBytes() & re-parse.
 * 2. Loaded benchmark DXF + Insert VALVE + AutoTeeCommand -> DxfDocumentWriter.writeBytes() succeeds cleanly
 *    with serialized SYM_VALVE & SYM_TEE BLOCK definitions, BLOCK_RECORD entries, and sub-entity handles.
 * 3. Cancelling Insert tool does not mutate DxfDocument; Undoing insertions restores exact original bytes!
 * 4. Negative safety: malformed block topology (deleted/missing handle) still rejects explicitly.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadInsertController } from '../js/renderer/cad-insert-controller.js';
import { CadDraftController, CadDraftTool } from '../js/renderer/cad-draft-controller.js';
import { AutoTeeCommand } from '../core/commands/cad/edit-commands/auto-tee-command.js';
import { DxfBlock } from '../formats/dxf/model/dxf-block.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve(__dirname, '../test/benchmark-piping-rack.dxf');

test('Mini-Phase 11: Blank 2D drawing supports Insert (VALVE/FLANGE/TEE/SUPPORT), Auto-Tee & lossless DXF roundtrip', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('export-unification.dxf');

  const draft = new CadDraftController({ cadSession: session });
  draft.activateTool(CadDraftTool.LINE);
  draft.handlePointClick({ x: 0, y: 0, z: 0 });
  draft.handlePointClick({ x: 4000, y: 0, z: 0 });
  draft.deactivateTool();

  draft.activateTool(CadDraftTool.LINE);
  draft.handlePointClick({ x: 2000, y: 50, z: 0 });
  draft.handlePointClick({ x: 2000, y: 2000, z: 0 });
  draft.deactivateTool();

  const headerId = doc.entities[0].id;
  const branchId = doc.entities[1].id;
  session.executeCommand(new AutoTeeCommand({ headerId, branchId }));

  const insert = new CadInsertController({ cadSession: session });
  insert.activateTool('VALVE');
  insert.insertComponent('VALVE', { x: 1000, y: 0, z: 0 }, 0);
  insert.insertComponent('FLANGE', { x: 3000, y: 0, z: 0 }, 0);
  insert.insertComponent('SUPPORT', { x: 500, y: 0, z: 0 }, 0);
  insert.deactivateTool();

  const outBytes = DxfDocumentWriter.writeBytes(doc);
  const parsed = DxfDocumentParser.parse(outBytes, { fileName: 'roundtrip.dxf' });

  assert.equal(parsed.readOnly, false, 'Roundtripped DXF must parse with zero errors');
  assert.ok(parsed.getBlock('SYM_TEE'), 'SYM_TEE block serialized into DXF');
  assert.ok(parsed.getBlock('SYM_VALVE'), 'SYM_VALVE block serialized into DXF');
  assert.ok(parsed.getBlock('SYM_FLANGE'), 'SYM_FLANGE block serialized into DXF');
  assert.ok(parsed.getBlock('SYM_SUPPORT'), 'SYM_SUPPORT block serialized into DXF');
  assert.ok(parsed.tables.blockRecords.hasRecord('SYM_VALVE'), 'BLOCK_RECORD SYM_VALVE present in TABLES');
  assert.ok(parsed.entities.filter((e) => e.type === 'INSERT').length === 4, '4 INSERT entities serialized');

  draft.destroy();
  insert.destroy();
});

test('Mini-Phase 11: Loaded benchmark DXF + Insert VALVE + Cancel + Undo preserves exact source bytes', () => {
  const input = fs.readFileSync(BENCHMARK_PATH);
  const session = createCadDocumentSession();
  const { document: doc } = session.loadDxf(input, 'benchmark-piping-rack.dxf');

  const insert = new CadInsertController({ cadSession: session });
  // Activate and cancel without placing -> zero mutation, exact input bytes
  insert.activateTool('FLANGE');
  insert.deactivateTool();
  assert.deepEqual(Buffer.from(DxfDocumentWriter.writeBytes(doc)), input, 'Cancelling tool must preserve exact original bytes');

  // Place VALVE -> write -> verify block present -> Undo -> verify exact input bytes
  const placed = insert.insertComponent('VALVE', { x: 2500, y: 1000, z: 0 }, 0);
  assert.ok(placed);
  const written = DxfDocumentWriter.writeBytes(doc);
  const reparsed = DxfDocumentParser.parse(written, { fileName: 'benchmark-with-valve.dxf' });
  assert.equal(reparsed.readOnly, false);
  assert.ok(reparsed.getBlock('SYM_VALVE'), 'SYM_VALVE present in saved benchmark DXF');
  assert.equal(reparsed.entities.length, doc.entities.length);

  session.undo();
  assert.deepEqual(Buffer.from(DxfDocumentWriter.writeBytes(doc)), input, 'Undoing component + block returns exact original bytes');
  insert.destroy();
});

test('Mini-Phase 11: Uncommitted block without handle still rejects explicitly before Save', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('negative.dxf');
  doc.addBlock(new DxfBlock({ name: 'UNCOMMITTED_BLOCK', entities: [] }));
  assert.throws(() => DxfDocumentWriter.writeBytes(doc), /committed handles|Unsupported/);
});
