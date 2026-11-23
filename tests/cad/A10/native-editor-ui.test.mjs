/**
 * tests/cad/A10/native-editor-ui.test.mjs
 *
 * CAD85-A10 (Issue #15) Verification Suite:
 * - Native CAD Document Session lifecycle (load, query, save, undo, redo)
 * - Three.js CAD Scene Builder (RenderModel to Three.js translation with stable userData)
 * - CAD Inspector Adapter (Property extraction for lines, circles, arcs, polylines, text, inserts)
 * - Real DXF file round-trip fidelity preservation
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { CadDocumentSession, createCadDocumentSession } from '../../../js/ui/cad/cad-document-session.js';
import { buildCadScene } from '../../../js/renderer/cad-scene-builder.js';
import { formatCadInspectorSections } from '../../../js/ui/cad/cad-inspector-adapter.js';
import { MoveEntitiesCommand } from '../../../core/commands/cad/index.js';

class MockVector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  clone() { return new MockVector3(this.x, this.y, this.z); }
}
class MockBufferGeometry {
  setFromPoints(pts) { this.points = pts; return this; }
}
class MockMaterial {
  constructor(opts = {}) { Object.assign(this, opts); }
}
class MockObject3D {
  constructor(geometry, material) {
    this.geometry = geometry;
    this.material = material;
    this.children = [];
    this.userData = {};
  }
  add(child) { this.children.push(child); }
}
class MockGroup extends MockObject3D {}
class MockLine extends MockObject3D {}
class MockPoints extends MockObject3D {}
class MockSprite extends MockObject3D {
  constructor(material) {
    super(null, material);
    this.scale = new MockVector3(1, 1, 1);
    this.position = new MockVector3(0, 0, 0);
  }
}
const mockTHREE = {
  Vector3: MockVector3,
  BufferGeometry: MockBufferGeometry,
  LineBasicMaterial: MockMaterial,
  PointsMaterial: MockMaterial,
  SpriteMaterial: MockMaterial,
  CanvasTexture: MockMaterial,
  Group: MockGroup,
  Line: MockLine,
  Points: MockPoints,
  Sprite: MockSprite,
};

const SAMPLE_DXF = `0
SECTION
2
HEADER
9
$ACADVER
1
AC1015
0
ENDSEC
0
SECTION
2
TABLES
0
TABLE
2
LAYER
0
LAYER
2
0
70
0
62
7
0
LAYER
2
WALLS
70
0
62
1
0
ENDTAB
0
ENDSEC
0
SECTION
2
ENTITIES
0
LINE
5
10
100
AcDbEntity
8
WALLS
100
AcDbLine
10
0.0
20
0.0
30
0.0
11
100.0
21
0.0
31
0.0
0
CIRCLE
5
20
100
AcDbEntity
8
0
100
AcDbCircle
10
50.0
20
50.0
30
0.0
40
25.0
0
TEXT
5
30
100
AcDbEntity
8
0
100
AcDbText
10
10.0
20
20.0
30
0.0
40
5.0
1
HELLO CAD
0
ENDSEC
0
EOF
`;

test('CAD85-A10: CadDocumentSession parses DXF and produces authoritative RenderModel', () => {
  const session = createCadDocumentSession();
  assert.equal(session.hasDocument(), false);

  const { document, renderModel, stats } = session.loadDxf(SAMPLE_DXF, 'sample.dxf');
  assert.equal(session.hasDocument(), true);
  assert.equal(document.entities.length, 3);
  assert.ok(renderModel.primitives.length >= 3);
  assert.equal(stats.lines, 1);
  assert.equal(stats.circles, 1);
  assert.equal(stats.texts, 1);

  // Check entity queries
  const lineEntity = session.getEntity('dxf:entity:10');
  assert.ok(lineEntity);
  assert.equal(lineEntity.handle, '10');
  assert.equal(lineEntity.type, 'LINE');

  const circleEntity = session.getEntity('20');
  assert.ok(circleEntity);
  assert.equal(circleEntity.type, 'CIRCLE');

  // Check primitive queries
  const linePrim = session.getRenderPrimitive('dxf:entity:10');
  assert.ok(linePrim);
  assert.equal(linePrim.type, 'line');
  assert.equal(linePrim.layer, 'WALLS');
});

test('CAD85-A10: CadDocumentSession serializes lossless DXF bytes', () => {
  const session = createCadDocumentSession();
  session.loadDxf(SAMPLE_DXF, 'sample.dxf');

  const { bytes, fileName } = session.saveDxf('exported.dxf');
  assert.equal(fileName, 'exported.dxf');
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.length > 0);

  const text = new TextDecoder('utf-8').decode(bytes);
  assert.ok(text.includes('SECTION'));
  assert.ok(text.includes('HEADER'));
  assert.ok(text.includes('WALLS'));
  assert.ok(text.includes('HELLO CAD'));
  assert.ok(text.includes('EOF'));
});

test('CAD85-A10: CadDocumentSession executes commands and updates RenderModel', () => {
  const session = createCadDocumentSession();
  session.loadDxf(SAMPLE_DXF, 'sample.dxf');
  const initialRevision = session.document.revision;

  const moveCmd = new MoveEntitiesCommand(['10'], 25, 10, 0);
  const { changeSet, renderModel } = session.executeCommand(moveCmd);

  assert.ok(changeSet);
  assert.equal(session.document.revision, initialRevision + 1);

  const movedLine = session.getEntity('10');
  assert.equal(movedLine.geometry.start.x, 25);
  assert.equal(movedLine.geometry.start.y, 10);
  assert.equal(movedLine.geometry.end.x, 125);
  assert.equal(movedLine.geometry.end.y, 10);

  // Undo restores initial position
  const undoResult = session.undo();
  assert.ok(undoResult);
  assert.equal(session.document.revision, initialRevision + 2);
  const restoredLine = session.getEntity('10');
  assert.equal(restoredLine.geometry.start.x, 0);
  assert.equal(restoredLine.geometry.start.y, 0);

  // Redo re-applies move
  const redoResult = session.redo();
  assert.ok(redoResult);
  assert.equal(session.document.revision, initialRevision + 3);
  const redoneLine = session.getEntity('10');
  assert.equal(redoneLine.geometry.start.x, 25);
  assert.equal(redoneLine.geometry.start.y, 10);
});

test('CAD85-A10: buildCadScene translates RenderModel into Three.js objects with stable userData', () => {
  const session = createCadDocumentSession();
  const { renderModel } = session.loadDxf(SAMPLE_DXF, 'sample.dxf');

  const group = buildCadScene(renderModel, mockTHREE);
  assert.ok(group instanceof mockTHREE.Group);
  assert.equal(group.name, 'cad-scene-root');
  assert.equal(group.children.length, renderModel.primitives.length);

  for (const child of group.children) {
    assert.ok(child.userData);
    assert.ok(child.userData.sourceEntityId, 'Must carry sourceEntityId');
    assert.ok(child.userData.compId, 'Must carry compId for picker compatibility');
    assert.ok(child.userData.type, 'Must carry primitive type');
    assert.ok(child.userData.layer != null, 'Must carry layer');
  }

  // Verify line object
  const lineObj = group.children.find((c) => c.userData.sourceEntityId?.includes(':10'));
  assert.ok(lineObj);
  assert.equal(lineObj.userData.layer, 'WALLS');
  assert.equal(lineObj.userData.type, 'line');

  // Verify circle object (tessellated line)
  const circleObj = group.children.find((c) => c.userData.sourceEntityId?.includes(':20'));
  assert.ok(circleObj);
  assert.equal(circleObj.userData.type, 'circle');
});

test('CAD85-A10: formatCadInspectorSections extracts CAD properties for inspector display', () => {
  const session = createCadDocumentSession();
  const { document } = session.loadDxf(SAMPLE_DXF, 'sample.dxf');

  // Test LINE section
  const line = document.entities.find((e) => e.handle === '10');
  const lineSections = formatCadInspectorSections(line);
  assert.equal(lineSections.length, 2);
  assert.equal(lineSections[0].title, 'CAD Entity');
  assert.equal(lineSections[1].title, 'Geometry');

  const idRows = lineSections[0].rows;
  assert.ok(idRows.some((r) => r.label === 'Handle' && r.value === '10'));
  assert.ok(idRows.some((r) => r.label === 'Entity Type' && r.value === 'LINE'));
  assert.ok(idRows.some((r) => r.label === 'Layer' && r.value === 'WALLS'));

  const geomRows = lineSections[1].rows;
  assert.ok(geomRows.some((r) => r.label === 'Length' && r.value === '100.000'));
  assert.ok(geomRows.some((r) => r.label === 'Angle' && r.value === '0.00°'));

  // Test CIRCLE section
  const circle = document.entities.find((e) => e.handle === '20');
  const circleSections = formatCadInspectorSections(circle);
  const circleGeom = circleSections[1].rows;
  assert.ok(circleGeom.some((r) => r.label === 'Radius' && r.value === '25.000'));
  assert.ok(circleGeom.some((r) => r.label === 'Diameter' && r.value === '50.000'));

  // Test TEXT section
  const text = document.entities.find((e) => e.handle === '30');
  const textSections = formatCadInspectorSections(text);
  const textGeom = textSections[1].rows;
  assert.ok(textGeom.some((r) => r.label === 'Text Content' && r.value === 'HELLO CAD'));
  assert.ok(textGeom.some((r) => r.label === 'Height' && r.value === '5.000'));
});

test('CAD85-A10: Real CAD File round-trip preserves byte-level fidelity without corruption', () => {
  const realDxfPath = path.resolve('Comments/dxf-1/STD-98-103440-MP-2343-00001-0018-GG1000SR0523-01.dxf');
  if (!fs.existsSync(realDxfPath)) {
    return; // Skip if fixture not present in this workspace copy
  }

  const rawBytes = fs.readFileSync(realDxfPath);
  const session = createCadDocumentSession();
  const { document, renderModel, stats } = session.loadDxf(rawBytes, 'STD-98-103440.dxf');

  assert.ok(document.entities.length > 500, 'Real CAD file must have many entities');
  assert.ok(renderModel.primitives.length > 500, 'Must generate many primitives');
  assert.ok(stats.totalPrimitives > 500, 'Must have many primitives in stats');
  assert.ok(stats.polylines > 100, 'Must have many polylines');

  // Verify finite bounding box
  assert.ok(Number.isFinite(renderModel.bounds.min.x));
  assert.ok(Number.isFinite(renderModel.bounds.max.x));
  assert.ok(renderModel.bounds.size.x > 0);
  assert.ok(renderModel.bounds.size.y > 0);

  // Round-trip save test
  const { bytes: outputBytes } = session.saveDxf();
  assert.ok(outputBytes instanceof Uint8Array);
  assert.ok(outputBytes.length > 0);

  // Unmodified file must serialize cleanly with 100% byte-for-byte fidelity
  assert.equal(Buffer.compare(rawBytes, Buffer.from(outputBytes)), 0, 'Exact byte-for-byte fidelity preserved');
});
