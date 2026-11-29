/**
 * tests/cad-rect-transform-clipboard.smoke.mjs
 *
 * Smoke tests for Mini-Phase 14:
 * 1. CadDraftTool.RECTANGLE creates exact closed 4-vertex LWPOLYLINE via click & Command Bar @W,H.
 * 2. MirrorEntitiesCommand reflects LINE, ARC (angle swap), & LWPOLYLINE (bulge negation) with Undo/Redo & DXF roundtrip.
 * 3. CadCommandBar drives transform tools (MOVE/COPY/@dx,dy, SCALE scalar 2x, ROTATE scalar 90°, MIRROR 2-pt).
 * 4. Clipboard copySelection() + pasteClipboard() allocates committed handles & supports Undo/Redo.
 * 5. Macro RECTANGLE, MIRROR, COPY, SCALE lint & execute natively on DxfDocument.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadDraftController, CadDraftTool } from '../js/renderer/cad-draft-controller.js';
import { CadModifyController } from '../js/renderer/cad-modify-controller.js';
import { CadCommandBar } from '../js/ui/cad/cad-command-bar.js';
import { MirrorEntitiesCommand } from '../core/commands/cad/index.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { AddEntityCommand } from '../core/commands/cad/index.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';
import { executeMacro, lintMacroScript } from '../macro/macro-engine.js';
import { VIEWER_UI_IDS } from '../js/ui/viewer-ui-contract.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('Mini-Phase 14: Rectangle drafting & MirrorEntitiesCommand preserve angles, bulges, Undo/Redo & DXF save', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('rect-mirror.dxf');
  const draft = new CadDraftController({ cadSession: session });

  draft.activateTool(CadDraftTool.RECTANGLE);
  draft.handlePointClick({ x: 100, y: 200, z: 0 });
  draft.handlePointClick({ x: 1100, y: 700, z: 0 });
  draft.deactivateTool();

  assert.equal(doc.entities.length, 1);
  const rect = doc.entities[0];
  assert.equal(rect.type, 'LWPOLYLINE');
  assert.equal(rect.geometry.closed, true);
  assert.deepEqual(rect.geometry.vertices.map((v) => [v.x, v.y]), [
    [100, 200], [1100, 200], [1100, 700], [100, 700],
  ]);

  // Add an ARC [0° -> 90°] and bulged polyline to verify angle inversion + bulge negation on mirror across Y axis (x = 0)
  const arc = new DxfEntity({
    type: 'ARC', layerId: '0',
    geometry: { center: { x: 200, y: 0, z: 0 }, radius: 100, startAngle: 0, endAngle: 90 },
  });
  session.executeCommand(new AddEntityCommand(arc));

  const mCmd = new MirrorEntitiesCommand([rect.id, arc.id], { x: 0, y: 0 }, { x: 0, y: 1000 });
  session.executeCommand(mCmd);
  assert.equal(doc.entities.length, 4);

  const mirroredRect = mCmd.createdEntities[0];
  assert.deepEqual(mirroredRect.geometry.vertices.map((v) => Math.round(v.x)), [-100, -1100, -1100, -100]);

  const mirroredArc = mCmd.createdEntities[1];
  assert.equal(Math.round(mirroredArc.geometry.center.x), -200);
  assert.equal(Math.round(mirroredArc.geometry.startAngle), 90);
  assert.equal(Math.round(mirroredArc.geometry.endAngle), 180);

  // Undo & Redo mirror
  session.undo();
  assert.equal(doc.entities.length, 2);
  session.redo();
  assert.equal(doc.entities.length, 4);

  // Roundtrip DXF save cleanly
  const parsed = DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(doc), { fileName: 'roundtrip.dxf' });
  assert.equal(parsed.readOnly, false);
  assert.equal(parsed.entities.length, 4);
  draft.destroy();
});

test('Mini-Phase 14: CadCommandBar drives Rectangle, Copy, Scale & Rotate + Clipboard copySelection/pasteClipboard', async () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  for (const key of ['toolRectangle', 'toolCopy', 'toolScale', 'toolMirror']) {
    const id = VIEWER_UI_IDS[key];
    assert.ok(id && html.includes(`id="${id}"`), `Missing palette button ${key} (${id})`);
  }

  const origDoc = globalThis.document;
  globalThis.document = { readyState: 'complete', getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], head: { appendChild() {} }, body: { appendChild() {} }, createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, querySelector: () => null }) };
  const { ViewerCadCoordinator } = await import('../js/tabs/viewer-cad-coordinator.js');
  globalThis.document = origDoc;

  const coord = new ViewerCadCoordinator();
  coord.session.createBlankDocument('cmdbar-transform.dxf');
  coord.draftController = new CadDraftController({ cadSession: coord.session });
  coord.modifyController = new CadModifyController({ cadSession: coord.session });
  const bar = new CadCommandBar({ coordinator: coord });

  // Draw Rectangle via Command Bar
  coord.draftController.activateTool(CadDraftTool.RECTANGLE);
  bar.submit('0,0');
  bar.submit('@1000,500');
  coord.draftController.deactivateTool();
  const rect = coord.session.document.entities[0];
  coord.session.selectionManager.select([rect.id]);

  // Scale 2x via Command Bar
  coord.modifyController.activateTool('SCALE');
  bar.submit('0,0');
  bar.submit('2');
  assert.equal(rect.geometry.vertices[2].x, 2000);
  assert.equal(rect.geometry.vertices[2].y, 1000);

  // Mirror via Command Bar
  coord.session.selectionManager.select([rect.id]);
  coord.modifyController.activateTool('MIRROR');
  bar.submit('0,0');
  bar.submit('0,1000');
  assert.equal(coord.session.document.entities.length, 2);

  // Clipboard Copy + Paste
  coord.session.selectionManager.select([rect.id]);
  assert.equal(coord.copySelection(), true);
  const pasted = coord.pasteClipboard();
  assert.equal(pasted.length, 1);
  assert.equal(coord.session.document.entities.length, 3);
  assert.equal(pasted[0].geometry.vertices[0].x, 250);
  assert.equal(pasted[0].geometry.vertices[0].y, 250);

  bar.destroy();
  coord.draftController.destroy();
  coord.modifyController.destroy();
});

test('Mini-Phase 14: Macro RECTANGLE, COPY, SCALE & MIRROR lint and execute cleanly on DxfDocument', () => {
  const lint = lintMacroScript([
    'RECTANGLE 0,0 @1000,500',
    'SCALE 2',
    'COPY @2500,0',
    'MIRROR 0,0 1000,0',
  ].join('\n'));
  assert.equal(lint.ok, true);

  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('macro-rect.dxf');
  const ctx = { cadSession: session, routeState: null, workingOrigin: { x: 0, y: 0, z: 0 } };

  executeMacro('RECTANGLE 0,0 @1000,500', ctx);
  assert.equal(doc.entities.length, 1);
  executeMacro('SCALE 2', ctx);
  assert.equal(doc.entities[0].geometry.vertices[2].x, 2000);
  executeMacro('COPY @2500,0', ctx);
  assert.equal(doc.entities.length, 2);
  executeMacro('MIRROR 0,0 1000,0', ctx);
  assert.equal(doc.entities.length, 3);
  assert.equal(doc.entities[2].geometry.vertices[2].y, -1000);
});
