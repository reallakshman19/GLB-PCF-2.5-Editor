/**
 * tests/cad-polygon-ellipse-leader-hatch.smoke.mjs
 *
 * Smoke tests for Mini-Phase 21:
 * 1. Pure cad-primitive-generators.js (POLYGON inscribed/circumscribed, ELLIPSE ratio swap, HATCH scanline clip).
 * 2. Lossless HatchCodec + HatchWriter DXF roundtrip, ELLIPSE/LEADER/HATCH transforms & Undo/Redo.
 * 3. buildCadScene visual meshes for LEADER arrowhead & HATCH pattern/solid fill.
 * 4. Interactive CadDraftController (POLYGON/ELLIPSE), CadAnnotateController (LEADER/HATCH inside click),
 *    HTML palette IDs, CadCommandBar shortcuts/params, and MacroEngine parity.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildRegularPolygonVertices,
  buildEllipseGeometry,
  computeHatchPatternLines,
} from '../core/geometry/cad-primitive-generators.js';
import {
  AddEntityCommand,
  MoveEntitiesCommand,
  MirrorEntitiesCommand,
} from '../core/commands/cad/index.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';
import { DxfRenderAdapter } from '../formats/dxf/render/dxf-render-adapter.js';
import { buildCadScene } from '../js/renderer/cad-scene-builder.js';
import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadDraftController, CadDraftTool } from '../js/renderer/cad-draft-controller.js';
import { CadAnnotateController, CadAnnotateTool } from '../js/renderer/cad-annotate-controller.js';
import { CadCommandBar } from '../js/ui/cad/cad-command-bar.js';
import { VIEWER_UI_IDS } from '../js/ui/viewer-ui-contract.js';
import { executeMacro, lintMacroScript, listMacroCommands } from '../macro/macro-engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function createMockThree() {
  class Vector2 { constructor(x = 0, y = 0) { this.x = x; this.y = y; } }
  class Vector3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
  class Group {
    constructor() { this.children = []; this.userData = {}; this.position = new Vector3(); }
    add(c) { this.children.push(c); }
  }
  class BufferGeometry {
    setFromPoints(pts) { this.points = pts; return this; }
    computeBoundingBox() { this.boundingBox = { min: new Vector3(), max: new Vector3(), isEmpty: () => false }; }
    computeBoundingSphere() { this.boundingSphere = { center: new Vector3(), radius: 1 }; }
  }
  class LineBasicMaterial { constructor(o) { this.opts = o; } }
  class LineDashedMaterial { constructor(o) { this.opts = o; } }
  class MeshBasicMaterial { constructor(o) { this.opts = o; } }
  class Line { constructor(geometry, material) { this.type = 'Line'; this.geometry = geometry; this.material = material; this.userData = {}; } computeLineDistances() {} }
  class LineSegments { constructor(geometry, material) { this.type = 'LineSegments'; this.geometry = geometry; this.material = material; this.userData = {}; } }
  class Points { constructor(geometry, material) { this.type = 'Points'; this.geometry = geometry; this.material = material; this.userData = {}; } }
  class PointsMaterial { constructor(o) { this.opts = o; } }
  class Shape { constructor(pts) { this.pts = pts; } }
  class ShapeGeometry { constructor(shape) { this.shape = shape; } }
  class Mesh { constructor(geometry, material) { this.type = 'Mesh'; this.geometry = geometry; this.material = material; this.position = new Vector3(); this.userData = {}; } }
  return { Vector2, Vector3, Group, BufferGeometry, LineBasicMaterial, LineDashedMaterial, MeshBasicMaterial, Line, LineSegments, Points, PointsMaterial, Shape, ShapeGeometry, Mesh, DoubleSide: 2 };
}

test('Mini-Phase 21: pure POLYGON, ELLIPSE ratio swap, and HATCH pattern scanline clipping', () => {
  const hex = buildRegularPolygonVertices({ x: 0, y: 0 }, { x: 100, y: 0 }, 6, { inscribed: true });
  assert.equal(hex.length, 6);
  assert.ok(Math.abs(Math.hypot(hex[1].x, hex[1].y) - 100) < 1e-6);

  const sqCircum = buildRegularPolygonVertices({ x: 0, y: 0 }, { x: 50, y: 0 }, 4, { inscribed: false });
  assert.equal(sqCircum.length, 4);
  assert.ok(Math.abs(Math.abs(sqCircum[0].x) - 50) < 1e-6);
  assert.ok(Math.abs(Math.abs(sqCircum[0].y) - 50) < 1e-6);

  // Minor axis larger than initial major axis must swap so ratio <= 1
  const ell = buildEllipseGeometry({ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 100, y: 300 });
  assert.ok(ell.ratio > 0 && ell.ratio <= 1);
  assert.ok(Math.abs(ell.ratio - 0.5) < 1e-6);
  assert.ok(Math.abs(ell.majorAxis.y - 200) < 1e-6);

  const segs = computeHatchPatternLines([
    { points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 500 }, { x: 0, y: 500 }] },
  ], { angleDeg: 45, spacing: 100 });
  assert.ok(segs.length >= 5);
  for (const [a, b] of segs) {
    assert.ok(a.x >= -1e-6 && a.x <= 1000 + 1e-6 && b.y >= -1e-6 && b.y <= 500 + 1e-6);
  }
});

test('Mini-Phase 21: Lossless DXF roundtrip, transforms & Three.js scene primitives for HATCH/LEADER/ELLIPSE', () => {
  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('hatch-roundtrip.dxf');

  const ellipse = new DxfEntity({
    type: 'ELLIPSE',
    layerId: '0',
    geometry: buildEllipseGeometry({ x: 500, y: 500 }, { x: 800, y: 500 }, 150),
    state: { generated: true, modified: true },
  });
  const leader = new DxfEntity({
    type: 'LEADER',
    layerId: '0',
    geometry: { vertices: [{ x: 0, y: 0, z: 0 }, { x: 300, y: 300, z: 0 }] },
    state: { generated: true, modified: true },
  });
  const hatch = new DxfEntity({
    type: 'HATCH',
    layerId: '0',
    geometry: { boundaries: [{ points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 500 }, { x: 0, y: 500 }] }], elevation: 0 },
    attributes: { patternName: 'ANSI31', isSolid: false, angle: 45, scale: 1 },
    state: { generated: true, modified: true },
  });
  const solidHatch = new DxfEntity({
    type: 'HATCH',
    layerId: '0',
    geometry: { boundaries: [{ points: [{ x: 1200, y: 0 }, { x: 1600, y: 0 }, { x: 1600, y: 400 }, { x: 1200, y: 400 }] }], elevation: 0 },
    attributes: { patternName: 'SOLID', isSolid: true, angle: 0, scale: 1 },
    state: { generated: true, modified: true },
  });
  for (const e of [ellipse, leader, hatch, solidHatch]) session.executeCommand(new AddEntityCommand(e));

  // Verify scene builder builds LEADER arrowhead + HATCH pattern LineSegments + SOLID ShapeGeometry Mesh
  const renderModel = DxfRenderAdapter.buildRenderModel(doc);
  const THREE = createMockThree();
  const root = buildCadScene(renderModel, THREE);
  const leaderObj = root.children.find((c) => c.userData?.type === 'leader');
  assert.ok(leaderObj && leaderObj.children.length === 2, 'Leader must render stem line + arrowhead');
  const hatchObjs = root.children.filter((c) => c.userData?.type === 'hatch');
  assert.equal(hatchObjs.length, 2);
  assert.ok(hatchObjs.some((g) => g.children.some((c) => c.type === 'LineSegments')), 'Patterned HATCH draws LineSegments fill');
  assert.ok(hatchObjs.some((g) => g.children.some((c) => c.type === 'Mesh')), 'Solid HATCH draws ShapeGeometry Mesh');

  // Verify HATCH spatial selection works
  const hits = session.spatialIndex.searchPoint(0, 250, 25);
  assert.ok(hits.includes(hatch.id), 'HATCH boundary should be indexed spatially');

  // Transform & Mirror HATCH cleanly with Undo
  session.executeCommand(new MoveEntitiesCommand([hatch.id], 100, 200));
  assert.equal(hatch.geometry.boundaries[0].points[0].x, 100);
  session.undo();
  assert.equal(hatch.geometry.boundaries[0].points[0].x, 0);
  const mirCmd = new MirrorEntitiesCommand([hatch.id, leader.id], { x: 0, y: 0 }, { x: 0, y: 1000 });
  session.executeCommand(mirCmd);
  assert.equal(mirCmd.createdEntities.length, 2);
  session.undo();

  // Lossless DXF write + re-parse
  const bytes = DxfDocumentWriter.writeBytes(doc);
  const reparsed = DxfDocumentParser.parse(bytes, { fileName: 'hatch-reparse.dxf' });
  const rHatch = reparsed.entities.filter((e) => e.type === 'HATCH');
  assert.equal(rHatch.length, 2);
  assert.equal(rHatch[0].attributes.patternName, 'ANSI31');
  assert.equal(rHatch[0].geometry.boundaries[0].points.length, 4);
  assert.equal(rHatch[1].attributes.isSolid, true);
  assert.ok(reparsed.entities.some((e) => e.type === 'ELLIPSE'));
  assert.ok(reparsed.entities.some((e) => e.type === 'LEADER'));
});

test('Mini-Phase 21: Interactive tools, HTML IDs, Command Bar & Macro parity', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  for (const id of [VIEWER_UI_IDS.toolPolygon, VIEWER_UI_IDS.toolEllipse, VIEWER_UI_IDS.toolLeader, VIEWER_UI_IDS.toolHatch]) {
    assert.ok(html.includes(`id="${id}"`), `index.html missing #${id}`);
  }
  const cmds = listMacroCommands();
  for (const c of ['POLYGON', 'ELLIPSE', 'LEADER', 'HATCH']) {
    assert.ok(cmds.includes(c), `Macro command ${c} missing`);
  }
  assert.equal(lintMacroScript('POLYGON 0,0 500,0 SIDES=8\nELLIPSE 1500,0 1800,0 RATIO=0.5\nLEADER 0,0 400,400 "INLET"\nHATCH 0,0 1000,0 1000,500 0,500 SOLID').ok, true);

  const session = createCadDocumentSession();
  const { document: doc } = session.createBlankDocument('interactive-21.dxf');
  const draft = new CadDraftController({ cadSession: session, renderer: { renderCadModel() {}, updateHudPreview() {}, clearSnapGlyph() {} } });
  const annotate = new CadAnnotateController({ cadSession: session, renderer: { renderCadModel() {}, clearSnapGlyph() {} } });
  const bar = new CadCommandBar({
    coordinator: {
      hasDocument: () => session.hasDocument(),
      session,
      draftController: draft,
      annotateController: annotate,
      activateDraftTool: (t) => draft.activateTool(t),
      activateAnnotateTool: (t) => annotate.activateTool(t),
    },
  });

  // 1. Command Bar POLYGON (S=8 octagon)
  bar.submit('PG');
  assert.equal(draft.activeTool, CadDraftTool.POLYGON);
  bar.submit('S=8');
  bar.submit('0,0');
  bar.submit('200,0');
  const oct = doc.entities.find((e) => e.type === 'LWPOLYLINE');
  assert.equal(oct?.geometry?.vertices?.length, 8);
  draft.deactivateTool();

  // 2. Command Bar ELLIPSE
  bar.submit('EL');
  assert.equal(draft.activeTool, CadDraftTool.ELLIPSE);
  bar.submit('1000,1000');
  bar.submit('1400,1000');
  bar.submit('1000,1200');
  const ell = doc.entities.find((e) => e.type === 'ELLIPSE');
  assert.ok(ell && Math.abs(ell.geometry.ratio - 0.5) < 1e-6);
  draft.deactivateTool();

  // 3. Command Bar LEADER + atomic 1-step Undo
  bar.submit('LE');
  assert.equal(annotate.activeTool, CadAnnotateTool.LEADER);
  bar.submit('CHECK VALVE');
  bar.submit('50,50');
  const lRes = bar.submit('300,300');
  assert.equal(lRes.res.entities.length, 2);
  session.undo();
  assert.equal(doc.entities.some((e) => e.type === 'LEADER'), false);
  annotate.cancelTool();

  // 4. Command Bar HATCH clicking strictly inside the octagon
  bar.submit('H');
  assert.equal(annotate.activeTool, CadAnnotateTool.HATCH);
  bar.submit('SOLID');
  annotate.processAction({ x: 10, y: 10, z: 0 });
  const hEnt = doc.entities.find((e) => e.type === 'HATCH');
  assert.ok(hEnt && hEnt.attributes.isSolid === true && hEnt.geometry.boundaries[0].points.length === 8);
  annotate.cancelTool();

  // 5. Macro POLYGON / ELLIPSE / LEADER / HATCH execution + Undo
  const ctx = { cadSession: session };
  const mp = executeMacro('POLYGON 2000,0 2300,0 SIDES=5', ctx);
  assert.equal(mp.cadEntity.geometry.vertices.length, 5);
  executeMacro(`HATCH ${mp.cadEntity.id} PATTERN=ANSI31 ANGLE=60`, ctx);
  assert.equal(doc.entities.filter((e) => e.type === 'HATCH').at(-1).attributes.angle, 60);
  executeMacro('LEADER 2000,0 2400,400 "PENTAGON"', ctx);
  assert.equal(doc.entities.some((e) => e.type === 'LEADER'), true);

  bar.destroy();
  draft.destroy();
  annotate.destroy();
});
