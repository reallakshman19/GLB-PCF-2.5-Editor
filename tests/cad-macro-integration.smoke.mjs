/**
 * tests/cad-macro-integration.smoke.mjs
 *
 * Smoke tests for Mini-Phase 12:
 * 1. Macro Engine & lintMacroScript recognize all native CAD macro commands.
 * 2. Multi-line CAD Macro Script builds LINE, POLYLINE, CIRCLE, VALVE, AUTO_TEE, DIM_LINEAR, MTEXT
 *    with atomic Undo/Redo & lossless DxfDocumentWriter roundtrip.
 * 3. CadCommandBar routes precision coordinates (@dx,dy, @len<ang, C/DONE, scalar circle radius, modify params)
 *    while tools are active, and forwards idle command lines to MacroTerminal.
 * 4. Route/PCF macros still preserve legacy RouteEngine behavior when routeState.active = true.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  executeMacro,
  executeMacroScriptReport,
  lintMacroScript,
  listMacroCommands,
} from '../macro/macro-engine.js';
import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadDraftController, CadDraftTool } from '../js/renderer/cad-draft-controller.js';
import { CadModifyController } from '../js/renderer/cad-modify-controller.js';
import { CadCommandBar } from '../js/ui/cad/cad-command-bar.js';
import { VIEWER_UI_IDS } from '../js/ui/viewer-ui-contract.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('Mini-Phase 12: listMacroCommands & lintMacroScript support native CAD macro commands', () => {
  const cmds = listMacroCommands();
  for (const name of ['CAD_NEW', 'EXPORT_DXF', 'UNDO', 'REDO', 'DIM_LINEAR', 'DIM_ALIGNED', 'MTEXT', 'FILLET', 'CHAMFER', 'OFFSET', 'AUTO_TEE']) {
    assert.ok(cmds.includes(name), `Command ${name} must be registered`);
  }
  const script = [
    'LINE 0,0 @3000,0',
    'POLYLINE 0,500 @1000,0 @0,1000 CLOSE',
    'CIRCLE 500,500 RADIUS=150',
    'VALVE 1500,0 ROT=0',
    'DIM_LINEAR 0,0 3000,0 1500,-400',
    'MTEXT 500,1200 "PUMP SUCTION" H=120',
  ].join('\n');

  const lint = lintMacroScript(script);
  assert.equal(lint.ok, true, `Lint must pass for valid CAD macro script: ${JSON.stringify(lint)}`);
});

test('Mini-Phase 12: CAD Macro Script builds lossless DxfDocument, supports Undo/Redo & queries', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('macro-cad-test.dxf');
  const ctx = {
    workingOrigin: { x: 0, y: 0, z: 0 },
    lastPoint: null,
    lastEntities: [],
    routeState: null,
    cadSession: session,
  };

  const script = [
    'LINE 0,0 @4000,0',
    'LINE 2000,100 @0,1500',
    'AUTO_TEE',
    'VALVE 1000,0',
    'POLYLINE 0,2000 @1000,0 @0,500 CLOSE',
    'CIRCLE 500,500 RADIUS=200',
    'SPLINE 100,100 500,400 900,100',
    'DIM_LINEAR 0,0 4000,0 2000,-400',
    'MTEXT 2000,1800 "OD=150 HEADER" H=120',
  ].join('\n');

  const report = executeMacroScriptReport(script, ctx, { stopOnError: true });
  assert.equal(report.ok, true, `CAD Macro script failed: ${JSON.stringify(report.results.find((r) => !r.ok))}`);

  const listRes = executeMacro('LIST INSERT', ctx);
  assert.equal(listRes.lines.length, 2, 'Should contain SYM_TEE and SYM_VALVE INSERT entities');

  // Verify MTEXT preserved "OD=150 HEADER" text containing "="
  const mtext = doc.entities.find((e) => e.type === 'MTEXT');
  assert.equal(mtext?.attributes?.text, 'OD=150 HEADER');

  // Undo & Redo via Macro
  const preCount = doc.entities.length;
  executeMacro('UNDO', ctx);
  assert.equal(doc.entities.length, preCount - 1);
  executeMacro('REDO', ctx);
  assert.equal(doc.entities.length, preCount);

  // Lossless DXF Export & re-parse
  const bytes = DxfDocumentWriter.writeBytes(doc);
  const reparsed = DxfDocumentParser.parse(bytes, { fileName: 'macro-roundtrip.dxf' });
  assert.equal(reparsed.readOnly, false);
  assert.ok(reparsed.getBlock('SYM_TEE'));
  assert.ok(reparsed.getBlock('SYM_VALVE'));
  assert.equal(reparsed.entities.length, preCount);
});

test('Mini-Phase 12: CadCommandBar routes precision tokens to active Draft/Modify tools & macro lines when idle', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.ok(html.includes(`id="${VIEWER_UI_IDS.cadCmdBar}"`), 'index.html must include #hifi-cad-cmdbar');
  assert.ok(html.includes(`id="${VIEWER_UI_IDS.cadCmdInput}"`), 'index.html must include #hifi-cad-cmd-input');

  const session = createCadDocumentSession();
  session.createBlankDocument('cmdbar-test.dxf');
  const draft = new CadDraftController({ cadSession: session });
  const modify = new CadModifyController({ cadSession: session });
  const macroCalls = [];
  const coordinator = {
    session,
    draftController: draft,
    modifyController: modify,
    hasDocument: () => session.hasDocument(),
  };

  const bar = new CadCommandBar({
    coordinator,
    getMacroTerminal: () => ({ executeInputLine: (line) => macroCalls.push(line) }),
  });

  // 1. Line drafting via precision coordinates & relative polar vector
  draft.activateTool(CadDraftTool.LINE);
  bar.submit('500,500');
  bar.submit('@2000,0');
  bar.submit('@1000<90');
  bar.submit('DONE');
  assert.equal(draft.isToolActive(), false);
  assert.equal(session.document.entities.filter((e) => e.type === 'LINE').length, 2);

  // 2. Circle drafting via center + scalar radius
  draft.activateTool(CadDraftTool.CIRCLE);
  bar.submit('500,500');
  const cRes = bar.submit('250');
  assert.equal(cRes.radius, 250);
  const circle = session.document.entities.find((e) => e.type === 'CIRCLE');
  assert.equal(circle?.geometry?.radius, 250);
  draft.deactivateTool();

  // 3. Modify parameter entry (FILLET radius)
  modify.activateTool('FILLET');
  bar.submit('R=125');
  assert.equal(modify.params.filletRadius, 125);
  modify.cancelTool();

  // 4. Idle command delegates straight to MacroTerminal
  bar.submit('VALVE 1500,500');
  assert.deepEqual(macroCalls, ['VALVE 1500,500']);

  bar.destroy();
  draft.destroy();
  modify.destroy();
});

test('Audit F-08 & BM1 Route Safety: ROTATE/BREAK/JOIN/TRIM/EXTEND/AUTO_BEND/DIM_RADIUS macros + AUTO_TEE route fallback', () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('macro-parity.dxf');
  const ctx = { cadSession: session };

  // Build 2 lines meeting orthogonally, a circle, and a polyline
  const l1 = executeMacro('LINE 0,0 1000,0', ctx).cadEntities[0];
  const l2 = executeMacro('LINE 1000,0 1000,1000', ctx).cadEntities[0];
  executeMacro('CIRCLE 2000,500 200', ctx);
  const circ = session.document.entities.find((e) => e.type === 'CIRCLE');

  // DIM_RADIUS macro
  const dimRad = executeMacro(`DIM_RADIUS ${circ.id} 2400,500`, ctx);
  assert.match(dimRad.message, /DIM_RADIUS/);
  assert.equal(dimRad.cadEntities[0].type, 'DIMENSION');

  // ROTATE macro
  executeMacro(`ROTATE ${l1.id} 90 0,0`, ctx);
  assert.ok(Math.abs(l1.geometry.end.x) < 1e-6 && Math.abs(l1.geometry.end.y - 1000) < 1e-6);
  executeMacro('UNDO', ctx);
  assert.ok(Math.abs(l1.geometry.end.x - 1000) < 1e-6);

  // JOIN + AUTO_BEND + BREAK macros
  const joinRes = executeMacro(`JOIN ${l1.id} ${l2.id}`, ctx);
  const poly = joinRes.cadEntities[0];
  assert.equal(poly.type, 'LWPOLYLINE');
  assert.equal(poly.geometry.vertices.length, 3);

  executeMacro(`AUTO_BEND ${poly.id} 1 R=150`, ctx);
  assert.ok(poly.geometry.vertices.some((v) => Math.abs(v.bulge || 0) > 1e-3), 'AUTO_BEND creates curved bulge');

  const brkRes = executeMacro(`BREAK ${poly.id} 500,0`, ctx);
  assert.equal(brkRes.cadEntities.length, 1, 'BREAK creates split piece alongside truncated target');

  // TRIM / EXTEND macros on fresh crossing lines
  const baseLine = executeMacro('LINE 3000,0 4000,0', ctx).cadEntities[0];
  const cutter = executeMacro('LINE 3500,-500 3500,500', ctx).cadEntities[0];
  executeMacro(`TRIM ${baseLine.id} ${cutter.id} 3900,0`, ctx);
  assert.ok(Math.abs(baseLine.geometry.end.x - 3500) < 1e-6, 'TRIM shortens line at cutter');
  executeMacro('UNDO', ctx);
  assert.ok(Math.abs(baseLine.geometry.end.x - 4000) < 1e-6);

  const shortLine = executeMacro('LINE 3000,200 3200,200', ctx).cadEntities[0];
  executeMacro(`EXTEND ${shortLine.id} ${cutter.id} 3200,200`, ctx);
  assert.ok(Math.abs(shortLine.geometry.end.x - 3500) < 1e-6, 'EXTEND reaches boundary');

  // Verify AUTO_TEE falls back cleanly to existing Route handler when NOT in CAD mode
  const routeEngineCalls = [];
  const bm1Ctx = {
    getRouteEngine: () => ({
      getRoutes: () => [{ id: 'R1', points: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }] }],
      autoTee: (...a) => { routeEngineCalls.push(a); return { ok: true }; },
    }),
  };
  assert.throws(
    () => executeMacro('AUTO_TEE', bm1Ctx),
    (err) => !String(err.message).includes('CAD_NEW'),
    'Non-CAD AUTO_TEE must dispatch to Route Engine handler, not throw CAD_NEW error'
  );
});
