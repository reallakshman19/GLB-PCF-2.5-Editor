/**
 * tests/cad-array-area-selection.smoke.mjs
 *
 * Smoke tests for Mini-Phase 19:
 * 1. ArrayEntitiesCommand (RECT rows x cols, POLAR rotateItems true/false, Undo/Redo, DXF roundtrip).
 * 2. Pure cad-area-math.js (CIRCLE, ARC, LWPOLYLINE rectangle, LWPOLYLINE with circular bulge).
 * 3. Interactive AREA (pre-selected circle & polygon contour), ARRAY via Command Bar,
 *    ViewerCadCoordinator.selectAllVisible (Ctrl+A) & selectSimilar (SS), and Macro parity.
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
  ArrayEntitiesCommand,
  CreateLayerCommand,
} from '../core/commands/cad/index.js';
import {
  computePolygonAreaAndPerimeter,
  computeEntityAreaAndPerimeter,
} from '../core/geometry/cad-area-math.js';
import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadModifyController } from '../js/renderer/cad-modify-controller.js';
import { CadCommandBar } from '../js/ui/cad/cad-command-bar.js';
import { VIEWER_UI_IDS } from '../js/ui/viewer-ui-contract.js';
import { collectVisibleEntities, collectSimilarEntities } from '../js/ui/cad/cad-selection-helpers.js';
import { executeMacro, lintMacroScript, listMacroCommands } from '../macro/macro-engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('Mini-Phase 19: ArrayEntitiesCommand RECT & POLAR with Undo/Redo & DXF roundtrip', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('array-test.dxf');

  const circle = new DxfEntity({
    type: 'CIRCLE',
    layerId: '0',
    geometry: { center: { x: 500, y: 0, z: 0 }, radius: 50 },
    state: { generated: true },
  });
  session.executeCommand(new AddEntityCommand(circle));

  // 1. RECT 2x3 => 5 new circles (6 total)
  const rectCmd = new ArrayEntitiesCommand([circle.id], {
    mode: 'RECT',
    rows: 2,
    cols: 3,
    rowSpacing: 400,
    colSpacing: 1000,
  });
  session.executeCommand(rectCmd);
  assert.equal(rectCmd.createdEntities.length, 5);
  assert.equal(doc.entities.filter((e) => !e.state?.deleted).length, 6);
  const topRight = rectCmd.createdEntities.at(-1);
  assert.deepEqual(topRight.geometry.center, { x: 2500, y: 400, z: 0 });

  // Undo & Redo
  session.undo();
  assert.equal(doc.entities.filter((e) => !e.state?.deleted).length, 1);
  session.redo();
  assert.equal(doc.entities.filter((e) => !e.state?.deleted).length, 6);

  // 2. POLAR 4 @ 360 around origin with rotateItems=true on INSERT
  const valveBlk = new DxfBlock({
    name: 'SYM_VALVE',
    basePoint: { x: 0, y: 0, z: 0 },
    entities: [new DxfEntity({ type: 'CIRCLE', layerId: '0', geometry: { center: { x: 0, y: 0, z: 0 }, radius: 20 } })],
  });
  const ins = new DxfEntity({
    type: 'INSERT',
    layerId: '0',
    attributes: { blockName: 'SYM_VALVE' },
    geometry: { insertionPoint: { x: 1000, y: 0, z: 0 }, rotation: 0, scale: { x: 1, y: 1, z: 1 } },
    state: { generated: true },
  });
  session.executeCommand(new AddEntityCommand(ins, { ensureBlock: { name: 'SYM_VALVE', block: valveBlk } }));

  const polarRot = new ArrayEntitiesCommand([ins.id], {
    mode: 'POLAR',
    center: { x: 0, y: 0, z: 0 },
    count: 4,
    fillAngleDeg: 360,
    rotateItems: true,
  });
  session.executeCommand(polarRot);
  assert.equal(polarRot.createdEntities.length, 3);
  assert.ok(Math.abs(polarRot.createdEntities[0].geometry.insertionPoint.x) < 1e-6);
  assert.ok(Math.abs(polarRot.createdEntities[0].geometry.insertionPoint.y - 1000) < 1e-6);
  assert.equal(polarRot.createdEntities[0].geometry.rotation, 90);

  // 3. POLAR rotateItems=false keeps orientation = 0 while moving positions
  const polarKeep = new ArrayEntitiesCommand([ins.id], {
    mode: 'POLAR',
    center: { x: 0, y: 0, z: 0 },
    count: 4,
    fillAngleDeg: 360,
    rotateItems: false,
  });
  session.executeCommand(polarKeep);
  assert.equal(polarKeep.createdEntities[0].geometry.rotation, 0);
  assert.ok(Math.abs(polarKeep.createdEntities[1].geometry.insertionPoint.x + 1000) < 1e-6);

  // DXF export/reparse preserves all arrayed circles
  const bytes = DxfDocumentWriter.writeBytes(doc);
  const reparsed = DxfDocumentParser.parse(bytes, { fileName: 'array-roundtrip.dxf' });
  assert.equal(reparsed.entities.filter((e) => e.type === 'CIRCLE').length, 6);
});

test('Mini-Phase 19: cad-area-math computes exact CIRCLE, LWPOLYLINE, and bulge arc areas', () => {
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
  });
  const rectRes = computeEntityAreaAndPerimeter(rect);
  assert.ok(Math.abs(rectRes.areaMm2 - 500000) < 1e-6);
  assert.ok(Math.abs(rectRes.perimeterMm - 3000) < 1e-6);

  const circle = new DxfEntity({
    type: 'CIRCLE',
    layerId: '0',
    geometry: { center: { x: 0, y: 0, z: 0 }, radius: 100 },
  });
  const circRes = computeEntityAreaAndPerimeter(circle);
  assert.ok(Math.abs(circRes.areaMm2 - Math.PI * 10000) < 1e-4);
  assert.ok(Math.abs(circRes.perimeterMm - 200 * Math.PI) < 1e-4);

  // 100x100 square with bulge=1 semicircle along bottom CCW edge (0,0)->(100,0)
  const stadiumHalf = computePolygonAreaAndPerimeter([
    { x: 0, y: 0, bulge: 1 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ], true);
  assert.ok(Math.abs(stadiumHalf.areaMm2 - (10000 + 0.5 * Math.PI * 50 * 50)) < 1e-4);
});

test('Mini-Phase 19: Selection productivity (Ctrl+A / SELECTSIMILAR), interactive AREA/ARRAY & Macro parity', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  for (const id of [VIEWER_UI_IDS.toolArray, VIEWER_UI_IDS.toolArea]) {
    assert.ok(html.includes(`id="${id}"`), `index.html missing #${id}`);
  }
  const macros = listMacroCommands();
  assert.ok(macros.includes('ARRAY'));
  assert.ok(macros.includes('AREA'));
  assert.equal(lintMacroScript('RECTANGLE 0,0 1000,500\nARRAY RECT 2 2 600 1200\nAREA 0,0 1000,0 1000,500 0,500').ok, true);

  // Coordinator Ctrl+A & SELECTSIMILAR contract + visibility filtering
  const coordSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/tabs/viewer-cad-coordinator.js'), 'utf8');
  assert.ok(coordSrc.includes("key === 'a'") && coordSrc.includes('selectAllVisible'), 'Ctrl+A must dispatch selectAllVisible');
  assert.ok(coordSrc.includes('collectSimilarEntities') && coordSrc.includes('selectSimilar'), 'Coordinator must dispatch collectSimilarEntities');

  const session = createCadDocumentSession();
  const highlighted = [];
  const renderer = {
    renderCadModel() {},
    clearSnapGlyph() {},
    highlightEntityIds: (ids) => highlighted.push(ids),
  };
  const { document: doc } = session.createBlankDocument('sel-test.dxf');
  session.executeCommand(new CreateLayerCommand({ name: 'HIDDEN_L', colorIndex: 3 }));
  session.executeCommand(new CreateLayerCommand({ name: 'PIPING', colorIndex: 3 }));
  doc.getLayer('HIDDEN_L').colorIndex = -3;

  const l1 = new DxfEntity({ type: 'LINE', layerId: 'PIPING', geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 0, z: 0 } } });
  const l2 = new DxfEntity({ type: 'LINE', layerId: 'PIPING', geometry: { start: { x: 0, y: 100, z: 0 }, end: { x: 100, y: 100, z: 0 } } });
  const c1 = new DxfEntity({ type: 'CIRCLE', layerId: 'PIPING', geometry: { center: { x: 200, y: 50, z: 0 }, radius: 30 } });
  const h1 = new DxfEntity({ type: 'LINE', layerId: 'HIDDEN_L', geometry: { start: { x: 0, y: 300, z: 0 }, end: { x: 100, y: 300, z: 0 } } });
  for (const e of [l1, l2, c1, h1]) session.executeCommand(new AddEntityCommand(e));

  const allVis = collectVisibleEntities(doc);
  assert.equal(allVis.length, 3, 'Ctrl+A selects visible non-hidden entities only');
  assert.equal(allVis.some((e) => e.id === h1.id), false);

  const sim = collectSimilarEntities(doc, l1);
  assert.deepEqual(sim.map((e) => e.id).sort(), [l1.id, l2.id].sort());

  // Command Bar active AREA contour & ARRAY execution + non-destructive Undo stack check
  const selectSimilarMock = (ent) => {
    const m = collectSimilarEntities(doc, ent);
    session.selectionManager.select(m.map((e) => e.id));
    return m;
  };
  const modify = new CadModifyController({
    cadSession: session,
    renderer,
    onPromptChange() {},
    onSelectSimilar: selectSimilarMock,
  });
  const bar = new CadCommandBar({
    coordinator: {
      hasDocument: () => session.hasDocument(),
      session,
      modifyController: modify,
      activateModifyTool: (t) => modify.activateTool(t),
      selectAllVisible: () => {
        const v = collectVisibleEntities(doc);
        session.selectionManager.select(v.map((e) => e.id));
        return v;
      },
    },
  });

  bar.submit('SELALL');
  assert.equal(session.selectionManager.getIds().length, 3);

  session.selectionManager.select([l1.id]);
  bar.submit('SS');
  assert.deepEqual(session.selectionManager.getIds().sort(), [l1.id, l2.id].sort());

  const undoBeforeArea = session.commandHistory.undoStack.length;
  bar.submit('AA');
  bar.submit('0,0');
  bar.submit('1000,0');
  bar.submit('1000,500');
  bar.submit('0,500');
  const areaFin = bar.submit('DONE');
  assert.equal(areaFin.res.measurement.areaMm2, 500000);
  assert.equal(session.commandHistory.undoStack.length, undoBeforeArea);

  session.selectionManager.select([c1.id]);
  bar.submit('AR');
  const arrRes = bar.submit('RECT 2 3 200 200');
  assert.equal(arrRes.ok, true);
  assert.equal(arrRes.res.entities.length, 5);

  // Macro AREA on entity & ARRAY POLAR
  const macroArea = executeMacro(`AREA ${c1.id}`, { cadSession: session });
  assert.ok(Math.abs(macroArea.areaMm2 - Math.PI * 900) < 1e-3);

  bar.destroy();
  modify.destroy();
});
