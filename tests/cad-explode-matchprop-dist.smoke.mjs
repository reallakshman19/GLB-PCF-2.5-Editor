/**
 * tests/cad-explode-matchprop-dist.smoke.mjs
 *
 * Smoke tests for Mini-Phase 18:
 * 1. Pure MatchPropertiesCommand (layer + style copy, locked layer validation, Undo/Redo, DXF roundtrip).
 * 2. Interactive CadModifyController EXPLODE (pre-selected RECTANGLE + click-to-explode INSERT),
 *    MATCHPROP (source -> continuous targets), and non-destructive DIST (0,0 -> 300,400 = 500 mm).
 * 3. CadCommandBar X / MA / DI launches & active DIST coordinate submission.
 * 4. Macro Engine EXPLODE / MATCHPROP / DIST parity & HTML palette contract.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { DxfBlock } from '../formats/dxf/model/dxf-block.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';
import {
  AddEntityCommand,
  CreateLayerCommand,
  MatchPropertiesCommand,
} from '../core/commands/cad/index.js';
import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadModifyController } from '../js/renderer/cad-modify-controller.js';
import { CadCommandBar } from '../js/ui/cad/cad-command-bar.js';
import { VIEWER_UI_IDS } from '../js/ui/viewer-ui-contract.js';
import { executeMacro, lintMacroScript, listMacroCommands } from '../macro/macro-engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('Mini-Phase 18: MatchPropertiesCommand copies layer & style with Undo/Redo and DXF roundtrip', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('matchprop-test.dxf');
  session.executeCommand(new CreateLayerCommand({ name: 'PIPING', colorIndex: 3 }));

  const src = new DxfEntity({
    type: 'LINE',
    layerId: 'PIPING',
    style: { colorMode: 'INDEX', colorIndex: 1, lineTypeMode: 'EXPLICIT', lineType: 'CONTINUOUS' },
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 1000, y: 0, z: 0 } },
    state: { generated: true },
  });
  const tgt = new DxfEntity({
    type: 'LINE',
    layerId: '0',
    style: { colorMode: 'BYLAYER', colorIndex: 256, lineTypeMode: 'BYLAYER', lineType: 'BYLAYER' },
    geometry: { start: { x: 0, y: 500, z: 0 }, end: { x: 1000, y: 500, z: 0 } },
    state: { generated: true },
  });
  session.executeCommand(new AddEntityCommand(src));
  session.executeCommand(new AddEntityCommand(tgt));

  session.executeCommand(new MatchPropertiesCommand(src.id, [tgt.id]));
  assert.equal(tgt.layerId, 'PIPING');
  assert.equal(tgt.style.colorIndex, 1);
  assert.equal(tgt.style.colorMode, 'INDEX');
  assert.equal(tgt.style.lineType, 'CONTINUOUS');

  // Verify DXF roundtrip preserves matched layer and ACI color
  const bytes = DxfDocumentWriter.writeBytes(doc);
  const reparsed = DxfDocumentParser.parse(bytes, { fileName: 'matchprop-roundtrip.dxf' });
  const roundTgt = reparsed.entities.find((e) => Math.abs((e.geometry?.start?.y || 0) - 500) < 1e-6);
  assert.equal(roundTgt?.layerId, 'PIPING');
  assert.equal(roundTgt?.style?.colorIndex, 1);

  // Undo restores original layer & style
  session.undo();
  assert.equal(tgt.layerId, '0');
  assert.equal(tgt.style.colorIndex, 256);
  session.redo();
  assert.equal(tgt.layerId, 'PIPING');
  assert.equal(tgt.style.colorIndex, 1);
});

test('Mini-Phase 18: Interactive EXPLODE, MATCHPROP, and non-destructive DIST', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('utility-tools.dxf');
  session.executeCommand(new CreateLayerCommand({ name: 'EQUIP', colorIndex: 4 }));

  const rect = new DxfEntity({
    type: 'LWPOLYLINE',
    layerId: '0',
    geometry: {
      closed: true,
      vertices: [
        { x: 0, y: 0, z: 0 },
        { x: 1000, y: 0, z: 0 },
        { x: 1000, y: 500, z: 0 },
        { x: 0, y: 500, z: 0 },
      ],
    },
    state: { generated: true },
  });
  session.executeCommand(new AddEntityCommand(rect));

  const blk = new DxfBlock({
    name: 'SYM_VALVE',
    basePoint: { x: 0, y: 0, z: 0 },
    entities: [
      new DxfEntity({ type: 'LINE', layerId: '0', style: { colorMode: 'BYBLOCK', colorIndex: 0 }, geometry: { start: { x: -100, y: -50, z: 0 }, end: { x: 100, y: 50, z: 0 } } }),
      new DxfEntity({ type: 'CIRCLE', layerId: '0', geometry: { center: { x: 0, y: 0, z: 0 }, radius: 40 } }),
    ],
  });
  const valve = new DxfEntity({
    type: 'INSERT',
    layerId: 'EQUIP',
    style: { colorMode: 'INDEX', colorIndex: 5 },
    attributes: { blockName: 'SYM_VALVE' },
    geometry: { insertionPoint: { x: 2000, y: 0, z: 0 }, rotation: 0, scale: { x: 1, y: 1, z: 1 } },
    state: { generated: true },
  });
  session.executeCommand(new AddEntityCommand(valve, { ensureBlock: { name: 'SYM_VALVE', block: blk } }));

  const prompts = [];
  const highlights = [];
  const grips = [];
  const modify = new CadModifyController({
    cadSession: session,
    renderer: {
      renderCadModel() {},
      clearSnapGlyph() {},
      highlightEntityIds: (ids) => highlights.push(ids),
    },
    gripController: {
      setSelectedEntities: (ents) => grips.push(ents.map((e) => e.id)),
      clearSelection() {},
    },
    onPromptChange: (p) => prompts.push(p),
  });

  // 1. Pre-selected RECTANGLE EXPLODE -> 4 LINEs
  session.selectionManager.select([rect.id]);
  const expRect = modify.activateTool('EXPLODE');
  assert.equal(expRect.ok, true);
  assert.equal(expRect.entities.length, 4);
  assert.ok(expRect.entities.every((e) => e.type === 'LINE'));
  assert.equal(modify.isToolActive(), false);
  assert.equal(grips.at(-1)?.length, 4);

  // 2. Click-to-explode INSERT SYM_VALVE
  session.selectionManager.clear();
  assert.equal(modify.activateTool('EXPLODE'), true);
  assert.equal(modify.isToolActive(), true);
  const expValve = modify.processAction(valve, { x: 2000, y: 0, z: 0 });
  assert.equal(expValve.ok, true);
  assert.equal(expValve.entities.length, 2);
  assert.equal(expValve.entities[0].layerId, 'EQUIP');

  // 3. MATCHPROP continuous click painting
  const srcLine = expValve.entities[0];
  const tgtLine = doc.entities.find((e) => !e.state?.deleted && e.type === 'LINE' && e.layerId === '0');
  assert.equal(modify.activateTool('MATCHPROP'), true);
  const pickSrc = modify.processAction(srcLine, { x: 2000, y: 0, z: 0 });
  assert.equal(pickSrc.stage, 'source');
  const paintTgt = modify.processAction(tgtLine, { x: 500, y: 0, z: 0 });
  assert.equal(paintTgt.ok, true);
  assert.equal(tgtLine.layerId, 'EQUIP');
  assert.equal(tgtLine.style.colorIndex, 5);
  assert.equal(modify.isToolActive(), true);
  modify.cancelTool();
  assert.equal(modify.isToolActive(), false);

  // 4. DIST inquiry does not mutate Undo history
  const undoBefore = session.commandHistory.undoStack.length;
  assert.equal(modify.activateTool('DIST'), true);
  modify.processAction(null, { x: 0, y: 0, z: 0 });
  const distRes = modify.processAction(null, { x: 300, y: 400, z: 0 });
  assert.equal(distRes.stage, 'complete');
  assert.ok(Math.abs(distRes.measurement.distance - 500) < 1e-6);
  assert.match(prompts.at(-1), /L=500\.00 mm/);
  assert.equal(modify.isToolActive(), false);
  assert.equal(session.commandHistory.undoStack.length, undoBefore);

  modify.destroy();
});

test('Mini-Phase 18: HTML contract, CadCommandBar X/MA/DI, and Macro EXPLODE/MATCHPROP/DIST', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  for (const id of [VIEWER_UI_IDS.toolExplode, VIEWER_UI_IDS.toolMatchProp, VIEWER_UI_IDS.toolDist]) {
    assert.ok(html.includes(`id="${id}"`), `index.html missing #${id}`);
  }
  const macroList = listMacroCommands();
  assert.ok(macroList.includes('EXPLODE'));
  assert.ok(macroList.includes('MATCHPROP'));

  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('macro-util.dxf');
  const ctx = { cadSession: session };
  assert.equal(lintMacroScript('RECTANGLE 0,0 1000,500\nEXPLODE\nDIST 0,0 300,400').ok, true);

  executeMacro('RECTANGLE 0,0 1000,500', ctx);
  const exp = executeMacro('EXPLODE', ctx);
  assert.equal(exp.cadEntities.length, 4);

  const l0 = exp.cadEntities[0];
  l0.style.colorMode = 'INDEX';
  l0.style.colorIndex = 2;
  const l1 = exp.cadEntities[1];
  executeMacro(`MATCHPROP ${l0.id} ${l1.id}`, ctx);
  assert.equal(l1.style.colorIndex, 2);
  executeMacro('UNDO', ctx);
  assert.notEqual(l1.style.colorIndex, 2);

  const d = executeMacro('DIST 0,0 300,400', ctx);
  assert.match(d.message, /500 mm/);

  // Command Bar launches & coordinate entry for DIST
  const modify = new CadModifyController({
    cadSession: session,
    onPromptChange() {},
  });
  const bar = new CadCommandBar({
    coordinator: {
      hasDocument: () => session.hasDocument(),
      session,
      modifyController: modify,
      activateModifyTool: (t) => modify.activateTool(t),
    },
  });

  bar.submit('DI');
  assert.equal(modify.utilityController.activeTool, 'DIST');
  bar.submit('0,0');
  const res = bar.submit('@600,800');
  assert.ok(Math.abs(res.res.measurement.distance - 1000) < 1e-6);
  assert.equal(doc.entities.filter((e) => !e.state?.deleted).length > 0, true);

  bar.destroy();
  modify.destroy();
});
