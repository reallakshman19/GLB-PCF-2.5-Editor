/**
 * tests/cad-blocks-layer-ops.smoke.mjs
 *
 * Smoke tests for Alpha Phase 2 (Mini-Phase 20):
 * 1. CreateBlockCommand: groups LINE + CIRCLE into BLOCK + INSERT, lossless DXF roundtrip,
 *    ExplodeCommand unpack, and atomic Undo/Redo.
 * 2. Quick layer operations (isolateLayers, turnOffLayers, turnAllLayersOn, setCurrentLayerFromEntity).
 * 3. CadInsertController generic block insert (activateBlockTool, insertBlock).
 * 4. CadCommandBar & ViewerCadCoordinator (BLOCK, INSERT, LAYISO, LAYOFF, LAYON, LAYCUR, Ctrl+X Cut -> Paste).
 * 5. Macro CAD bridge BLOCK, INSERT, LAYISO, LAYOFF, LAYON, LAYCUR commands + BM1 boot-hide contract.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AddEntityCommand,
  CreateBlockCommand,
  CreateLayerCommand,
  ExplodeCommand,
} from '../core/commands/cad/index.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';
import { DxfRenderAdapter } from '../formats/dxf/render/dxf-render-adapter.js';
import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import {
  isolateLayers,
  turnOffLayers,
  turnAllLayersOn,
  setCurrentLayerFromEntity,
} from '../js/ui/cad/cad-layer-quick-ops.js';
import { CadInsertController } from '../js/renderer/cad-insert-controller.js';
import { CadCommandBar } from '../js/ui/cad/cad-command-bar.js';
import { executeMacro } from '../macro/macro-engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('Alpha Phase 2: CreateBlockCommand -> DXF roundtrip -> Explode -> Undo/Redo', () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('blocks.dxf');

  const line = new DxfEntity({
    type: 'LINE',
    layerId: '0',
    geometry: { start: { x: 100, y: 200, z: 0 }, end: { x: 300, y: 200, z: 0 } },
  });
  const circle = new DxfEntity({
    type: 'CIRCLE',
    layerId: '0',
    geometry: { center: { x: 200, y: 200, z: 0 }, radius: 50 },
  });
  session.executeCommand(new AddEntityCommand(line));
  session.executeCommand(new AddEntityCommand(circle));
  assert.equal(session.document.entities.length, 2);

  const cmd = new CreateBlockCommand('PUMP_TAG', [line.id, circle.id], { x: 100, y: 200, z: 0 });
  session.executeCommand(cmd);

  assert.ok(session.document.getBlock('PUMP_TAG'), 'PUMP_TAG block registered');
  assert.ok(session.document.tables.blockRecords.hasRecord('PUMP_TAG'), 'BLOCK_RECORD created');
  assert.equal(session.document.entities.length, 1);
  assert.equal(session.document.entities[0].type, 'INSERT');
  assert.equal(session.document.entities[0].attributes.blockName, 'PUMP_TAG');
  assert.equal(session.renderModel.primitives.length, 2, 'INSERT expands back to 2 visual primitives');

  // Verify local coordinates inside DxfBlock were normalized relative to basePoint (100,200)
  const localLine = cmd.createdBlock.entities.find((e) => e.type === 'LINE');
  assert.deepEqual(localLine.geometry.start, { x: 0, y: 0, z: 0 });
  assert.deepEqual(localLine.geometry.end, { x: 200, y: 0, z: 0 });

  // Lossless DXF Writer -> Parser roundtrip
  const bytes = DxfDocumentWriter.writeBytes(session.document);
  const reloaded = DxfDocumentParser.parse(bytes, { fileName: 'blocks-out.dxf' });
  assert.ok(reloaded.getBlock('PUMP_TAG'));
  const reloadedInsert = reloaded.entities.find((e) => e.type === 'INSERT');
  assert.ok(reloadedInsert);
  assert.equal(reloadedInsert.attributes.blockName, 'PUMP_TAG');
  assert.equal(DxfRenderAdapter.buildRenderModel(reloaded).primitives.length, 2);

  // Explode INSERT unpacks child geometry back into model space
  session.executeCommand(new ExplodeCommand([cmd.createdEntity.id]));
  assert.equal(session.document.entities.length, 2);
  const explodedLine = session.document.entities.find((e) => e.type === 'LINE');
  assert.equal(explodedLine.geometry.start.x, 100);
  assert.equal(explodedLine.geometry.end.x, 300);

  // Undo Explode -> back to 1 INSERT
  session.undo();
  assert.equal(session.document.entities.length, 1);
  assert.equal(session.document.entities[0].type, 'INSERT');

  // Undo CreateBlock -> back to original 2 source entities, PUMP_TAG block detached
  session.undo();
  assert.equal(session.document.entities.length, 2);
  assert.equal(session.document.getBlock('PUMP_TAG'), null);

  // Redo CreateBlock -> re-attaches PUMP_TAG and INSERT deterministically
  session.redo();
  assert.equal(session.document.entities.length, 1);
  assert.ok(session.document.getBlock('PUMP_TAG'));
  assert.equal(session.document.entities[0].type, 'INSERT');
});

test('Alpha Phase 2: Quick layer ops (LAYISO, LAYOFF, LAYON, LAYCUR) & DXF persistence', () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('layers.dxf');
  session.executeCommand(new CreateLayerCommand({ name: 'PIPING', colorIndex: 3 }));
  session.executeCommand(new CreateLayerCommand({ name: 'ANNOT', colorIndex: 2 }));

  const pipeEnt = new DxfEntity({ type: 'LINE', layerId: 'PIPING', geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 0, z: 0 } } });
  const annotEnt = new DxfEntity({ type: 'TEXT', layerId: 'ANNOT', attributes: { text: 'TAG', height: 50 }, geometry: { insertionPoint: { x: 10, y: 10, z: 0 } } });
  session.executeCommand(new AddEntityCommand(pipeEnt));
  session.executeCommand(new AddEntityCommand(annotEnt));

  assert.equal(setCurrentLayerFromEntity(session, pipeEnt), 'PIPING');
  assert.equal(session.activeLayer, 'PIPING');

  isolateLayers(session.document, ['PIPING'], session);
  assert.equal(session.document.getLayer('PIPING').isVisible(), true);
  assert.equal(session.document.getLayer('ANNOT').isVisible(), false);
  assert.equal(session.document.getLayer('0').isVisible(), false);

  // Isolated off-states persist through DXF Writer -> Parser
  const saved = DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(session.document));
  assert.equal(saved.getLayer('ANNOT').isVisible(), false);
  assert.equal(saved.getLayer('PIPING').isVisible(), true);

  turnAllLayersOn(session.document);
  assert.equal(session.document.getLayer('ANNOT').isVisible(), true);
  assert.equal(session.document.getLayer('0').isVisible(), true);

  turnOffLayers(session.document, ['PIPING'], session);
  assert.equal(session.document.getLayer('PIPING').isVisible(), false);
  assert.notEqual(session.activeLayer, 'PIPING', 'Turning off active layer shifts activeLayer safely');
});

test('Alpha Phase 2: CadCommandBar BLOCK/INSERT/LAY*/CUT & Ctrl+X Cut->Paste flow', async () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    readyState: 'complete',
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  try {
    const { ViewerCadCoordinator } = await import('../js/tabs/viewer-cad-coordinator.js');
    const coord = new ViewerCadCoordinator();
  coord.session.createBlankDocument('cmdbar-ops.dxf');
  coord.session.executeCommand(new CreateLayerCommand({ name: 'EQUIP', colorIndex: 4 }));
  coord._ctx = {
    renderer: { renderCadModel() {}, highlightEntityIds() {}, fitAll() {} },
    setViewerStatus() {},
    clearActiveToolUi() {},
    setActiveToolUi() {},
  };
  coord.insertController = new CadInsertController({
    renderer: coord._ctx.renderer,
    cadSession: coord.session,
    onPromptChange() {},
  });

  const line = new DxfEntity({ type: 'LINE', layerId: 'EQUIP', geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 400, y: 0, z: 0 } } });
  const circle = new DxfEntity({ type: 'CIRCLE', layerId: '0', geometry: { center: { x: 200, y: 0, z: 0 }, radius: 40 } });
  coord.session.executeCommand(new AddEntityCommand(line));
  coord.session.executeCommand(new AddEntityCommand(circle));
  coord._applySelection([line, circle], 'selected');

  const bar = new CadCommandBar({ coordinator: coord, setViewerStatus() {} });

  // BLOCK from Command Bar
  const blkRes = bar.submit('BLOCK EQ_VALVE 0,0');
  assert.equal(blkRes.ok, true);
  assert.ok(coord.session.document.getBlock('EQ_VALVE'));
  assert.equal(coord.session.document.entities.length, 1);

  // INSERT direct with ROT & SCALE
  const insRes = bar.submit('INSERT EQ_VALVE 1000,500 ROT=90 SCALE=2');
  assert.equal(insRes.ok, true);
  assert.equal(coord.session.document.entities.length, 2);
  assert.equal(insRes.entity.geometry.rotation, 90);
  assert.equal(insRes.entity.geometry.scale.x, 2);

  // Interactive INSERT activation without coordinates
  const actRes = bar.submit('INSERT EQ_VALVE');
  assert.equal(actRes.ok, true);
  assert.equal(coord.insertController.isToolActive(), true);
  assert.equal(coord.insertController.activeBlockName, 'EQ_VALVE');
  coord.insertController.deactivateTool();

  // LAYISO / LAYON / LAYCUR via Command Bar
  coord._applySelection([line], 'pick'); // already in block; select remaining INSERT on EQUIP
  const firstInsert = coord.session.document.entities[0];
  coord._applySelection([firstInsert], 'pick');
  assert.equal(bar.submit('LAYCUR').result, 'EQUIP');
  assert.equal(coord.session.activeLayer, 'EQUIP');
  bar.submit('LAYISO');
  assert.equal(coord.session.document.getLayer('0').isVisible(), false);
  bar.submit('LAYON');
  assert.equal(coord.session.document.getLayer('0').isVisible(), true);

  // Ctrl+X Cut -> Ctrl+V Paste
  coord._applySelection([insRes.entity], 'pick');
  assert.equal(coord.cutSelection(), true);
  assert.equal(coord.session.document.entities.length, 1);
  const pasted = coord.pasteClipboard();
  assert.ok(Array.isArray(pasted) && pasted.length === 1);
  assert.equal(coord.session.document.entities.length, 2);
  assert.equal(pasted[0].geometry.insertionPoint.x, 1250);
  assert.equal(pasted[0].geometry.insertionPoint.y, 750);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Alpha Phase 2: Macro bridge BLOCK/INSERT/LAY* & BM1 hidden on boot contract', () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('macro-blocks.dxf');
  const coord = { session, layerManager: { refresh() {} } };
  const ctx = {
    getCadCoordinator: () => coord,
    lastEntities: [],
  };

  executeMacro('LINE 0,0 500,0', ctx);
  const firstId = session.document.entities[0].id;
  const blkOut = executeMacro(`BLOCK SKID ${firstId} BASE=0,0`, ctx);
  assert.ok(blkOut?.cadBlock);
  assert.ok(session.document.getBlock('SKID'));

  const insOut = executeMacro('INSERT SKID 800,300 ROT=45 SCALE=1.5', ctx);
  assert.ok(insOut?.cadEntity);
  assert.equal(session.document.entities.length, 2);

  executeMacro('LAYER_NEW SUPP COLOR=5', ctx);
  executeMacro('LAYISO SUPP', ctx);
  assert.equal(session.document.getLayer('0').isVisible(), false);
  executeMacro('LAYON', ctx);
  assert.equal(session.document.getLayer('0').isVisible(), true);
  executeMacro('LAYOFF SUPP', ctx);
  assert.equal(session.document.getLayer('SUPP').isVisible(), false);

  const appSrc = fs.readFileSync(path.resolve(__dirname, '../core/app.js'), 'utf8');
  assert.match(appSrc, /_bm1DashboardApi\?\.hide\?\.\(\)/);
  const modifySrc = fs.readFileSync(path.resolve(__dirname, '../js/renderer/cad-modify-controller.js'), 'utf8');
  assert.match(modifySrc, /!\(ev\.ctrlKey\s*\|\|\s*ev\.metaKey\s*\|\|\s*ev\.altKey\)/);
});
