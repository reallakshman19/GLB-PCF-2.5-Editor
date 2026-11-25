/**
 * tests/cad-layer-authoring.smoke.mjs
 *
 * Smoke tests for Mini-Phase 13:
 * 1. CreateLayerCommand creates a DxfLayer with committed handle, Undo detaches cleanly, Redo restores cleanly.
 * 2. CadDraftController, CadInsertController, and CadAnnotateController respect cadSession.activeLayer.
 * 3. Newly created layers + entities on them serialize cleanly via DxfDocumentWriter.writeBytes() & re-parse.
 * 4. Macro LAYER_NEW / LAYER_USE work & negative guard rejects uncommitted layer without handle on AC1015.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CreateLayerCommand } from '../core/commands/cad/index.js';
import { CadDraftController, CadDraftTool } from '../js/renderer/cad-draft-controller.js';
import { CadInsertController } from '../js/renderer/cad-insert-controller.js';
import { CadAnnotateController, CadAnnotateTool } from '../js/renderer/cad-annotate-controller.js';
import { executeMacro } from '../macro/macro-engine.js';
import { DxfLayer } from '../formats/dxf/model/dxf-layer.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve(__dirname, '../test/benchmark-piping-rack.dxf');

test('Mini-Phase 13: CreateLayerCommand, activeLayer sync across Draft/Insert/Annotate & lossless DXF export', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('layer-authoring.dxf');

  const cmd = new CreateLayerCommand({ name: 'PIPE-HOT', colorIndex: 1 });
  session.executeCommand(cmd);
  assert.ok(doc.getLayer('PIPE-HOT'), 'PIPE-HOT layer must exist');
  assert.equal(doc.getLayer('PIPE-HOT').colorIndex, 1);

  session.setActiveLayer('PIPE-HOT');
  assert.equal(session.activeLayer, 'PIPE-HOT');

  // Draft LINE inherits session.activeLayer
  const draft = new CadDraftController({ cadSession: session });
  draft.activateTool(CadDraftTool.LINE);
  draft.handlePointClick({ x: 0, y: 0, z: 0 });
  draft.handlePointClick({ x: 2000, y: 0, z: 0 });
  draft.deactivateTool();
  assert.equal(doc.entities[0].layerId, 'PIPE-HOT');

  // Insert VALVE inherits session.activeLayer
  const insert = new CadInsertController({ cadSession: session });
  const valve = insert.insertComponent('VALVE', { x: 1000, y: 0, z: 0 }, 0);
  assert.equal(valve.layerId, 'PIPE-HOT');

  // Annotate MTEXT inherits session.activeLayer
  const annotate = new CadAnnotateController({ cadSession: session });
  annotate.activateTool(CadAnnotateTool.MTEXT, { text: 'HOT LINE' });
  const mt = annotate.processAction({ x: 1000, y: 300, z: 0 });
  assert.equal(mt.entity.layerId, 'PIPE-HOT');

  // Serialize DXF and re-parse
  const bytes = DxfDocumentWriter.writeBytes(doc);
  const reparsed = DxfDocumentParser.parse(bytes, { fileName: 'layer-roundtrip.dxf' });
  assert.equal(reparsed.readOnly, false);
  const reLayer = reparsed.getLayer('PIPE-HOT');
  assert.ok(reLayer, 'Exported DXF must preserve PIPE-HOT layer');
  assert.equal(reLayer.colorIndex, 1);
  assert.equal(reparsed.entities.filter((e) => e.layerId === 'PIPE-HOT').length, 3);

  draft.destroy();
  insert.destroy();
  annotate.destroy();
});

test('Mini-Phase 13: Benchmark DXF Undo/Redo CreateLayerCommand restores exact original bytes', () => {
  const input = fs.readFileSync(BENCHMARK_PATH);
  const session = createCadDocumentSession();
  const { document: doc } = session.loadDxf(input, 'benchmark-piping-rack.dxf');
  const initialLayers = doc.layerRecords.length;

  session.executeCommand(new CreateLayerCommand({ name: 'NEW-ISO', colorIndex: 3 }));
  assert.equal(doc.layerRecords.length, initialLayers + 1);
  const reparsed = DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(doc));
  assert.equal(reparsed.getLayer('NEW-ISO')?.colorIndex, 3);

  // Undo restores exact input bytes
  session.undo();
  assert.equal(doc.layerRecords.length, initialLayers);
  assert.equal(doc.getLayer('NEW-ISO'), null);
  assert.deepEqual(Buffer.from(DxfDocumentWriter.writeBytes(doc)), input, 'Undo CreateLayerCommand must preserve exact source bytes');

  // Redo restores created layer cleanly
  session.redo();
  assert.equal(doc.layerRecords.length, initialLayers + 1);
  assert.equal(doc.getLayer('NEW-ISO')?.colorIndex, 3);
});

test('Mini-Phase 13: Macro LAYER_NEW / LAYER_USE work & uncommitted layer rejects before Save', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('macro-layer.dxf');
  const ctx = { cadSession: session, routeState: null, workingOrigin: { x: 0, y: 0, z: 0 } };

  executeMacro('LAYER_NEW PROCESS-LINE COLOR=4', ctx);
  assert.equal(session.activeLayer, 'PROCESS-LINE');
  executeMacro('LINE 0,0 @1500,0', ctx);
  assert.equal(doc.entities[0].layerId, 'PROCESS-LINE');
  assert.equal(doc.getLayer('PROCESS-LINE').colorIndex, 4);

  executeMacro('LAYER_USE 0', ctx);
  assert.equal(session.activeLayer, '0');

  // Negative check: uncommitted layer without handle on AC1015 must reject
  doc.addLayer(new DxfLayer({ name: 'NO-HANDLE', colorIndex: 2 }));
  assert.throws(() => DxfDocumentWriter.writeBytes(doc), /committed handle|Unsupported/);
});
