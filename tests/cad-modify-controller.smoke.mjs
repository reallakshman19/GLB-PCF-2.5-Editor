import test from 'node:test';
import assert from 'node:assert/strict';
import { CadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { ChamferCommand } from '../core/commands/cad/edit-commands/fillet-offset-commands.js';
import { CadModifyController, CadModifyTool } from '../js/renderer/cad-modify-controller.js';

const PERP_LINES_DXF = `0
SECTION
2
ENTITIES
0
LINE
5
100
8
0
10
0.0
20
0.0
30
0.0
11
1000.0
21
0.0
31
0.0
0
LINE
5
101
8
0
10
1000.0
20
0.0
30
0.0
11
1000.0
21
1000.0
31
0.0
0
ENDSEC
0
EOF`;

const INTERSECTING_DXF = `0
SECTION
2
ENTITIES
0
LINE
5
200
8
0
10
0.0
20
500.0
30
0.0
11
1000.0
21
500.0
31
0.0
0
LINE
5
201
8
0
10
500.0
20
0.0
30
0.0
11
500.0
21
1000.0
31
0.0
0
ENDSEC
0
EOF`;

function createMockEnv(dxfText = PERP_LINES_DXF) {
  const session = new CadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfText, 'test.dxf');
  let modelRenders = 0;
  const traceLogs = [];
  let currentPrompt = '';

  const mockRenderer = {
    _camera: { isOrthographicCamera: true, top: 1000, bottom: -1000, zoom: 1 },
    renderCadModel() { modelRenders++; },
    pick() { return null; },
    pickPlane(ndcX, ndcY, planeZ) { return { x: ndcX * 1000, y: ndcY * 1000, z: planeZ || 0 }; },
  };

  const mockContainer = {
    clientWidth: 800,
    clientHeight: 600,
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    addEventListener() {},
    removeEventListener() {},
  };

  const controller = new CadModifyController({
    container: mockContainer,
    renderer: mockRenderer,
    cadSession: session,
    onPromptChange: (p) => { currentPrompt = p; },
    emit: (name, payload) => traceLogs.push({ name, payload }),
  });

  return { session, cadDoc, mockRenderer, mockContainer, controller, traceLogs, getPrompt: () => currentPrompt, getModelRenders: () => modelRenders };
}

test('ChamferCommand - Bevels perpendicular lines with D1=50, D2=50 and supports undo/redo', () => {
  const session = new CadDocumentSession();
  const { document: doc } = session.loadDxf(PERP_LINES_DXF, 'test.dxf');
  const line1 = doc.entities[0];
  const line2 = doc.entities[1];

  const cmd = new ChamferCommand({
    entity1Id: line1.id,
    entity2Id: line2.id,
    dist1: 50,
    dist2: 50,
  });

  const res = session.executeCommand(cmd);
  assert.equal(res.changeSet.added.length, 1, 'Chamfer must add 1 generated bevel LINE');
  const chamferLine = doc.getEntity(res.changeSet.added[0].entityId);
  assert.equal(chamferLine.type, 'LINE');

  // Verify line1 end was trimmed back from 1000 to 950
  assert.equal(Math.round(line1.geometry.end.x), 950);
  assert.equal(Math.round(line1.geometry.end.y), 0);

  // Verify line2 start was trimmed back from 0 to 50
  assert.equal(Math.round(line2.geometry.start.x), 1000);
  assert.equal(Math.round(line2.geometry.start.y), 50);

  // Verify chamfer line connects (950, 0) to (1000, 50)
  assert.equal(Math.round(chamferLine.geometry.start.x), 950);
  assert.equal(Math.round(chamferLine.geometry.start.y), 0);
  assert.equal(Math.round(chamferLine.geometry.end.x), 1000);
  assert.equal(Math.round(chamferLine.geometry.end.y), 50);

  // Test Undo
  session.undo();
  assert.equal(line1.geometry.end.x, 1000, 'Undo must restore line1 end');
  assert.equal(line2.geometry.start.y, 0, 'Undo must restore line2 start');
  assert.equal(doc.entities.length, 2, 'Undo must delete generated chamfer line');

  // Test Redo
  session.redo();
  assert.equal(line1.geometry.end.x, 950);
  assert.equal(line2.geometry.start.y, 50);
  assert.equal(doc.entities.length, 3);
});

test('ChamferCommand - Sharp corner join with D1=0, D2=0', () => {
  const session = new CadDocumentSession();
  const { document: doc } = session.loadDxf(PERP_LINES_DXF, 'test.dxf');
  // Mutate line1 so it stops at 900
  doc.entities[0].geometry.end.x = 900;

  const cmd = new ChamferCommand({
    entity1Id: doc.entities[0].id,
    entity2Id: doc.entities[1].id,
    dist1: 0,
    dist2: 0,
  });

  const res = session.executeCommand(cmd);
  assert.equal(res.changeSet.added.length, 0, 'D1=0, D2=0 must not add new entity');
  assert.equal(Math.round(doc.entities[0].geometry.end.x), 1000, 'Lines must extend to intersection');
  assert.equal(Math.round(doc.entities[1].geometry.start.y), 0);
});

test('CadModifyController - State machine executes FILLET between two lines', () => {
  const { session, cadDoc, controller, getPrompt, getModelRenders } = createMockEnv();
  const line1 = cadDoc.entities[0];
  const line2 = cadDoc.entities[1];

  controller.activateTool(CadModifyTool.FILLET, { radius: 100 });
  assert.equal(controller.isToolActive(), true);
  assert.ok(getPrompt().includes('FILLET (R=100)'));
  assert.equal(controller.step, 1);

  // Step 1: Pick line 1
  const step1Res = controller.processAction(line1, { x: 500, y: 0, z: 0 });
  assert.equal(step1Res.step, 2);
  assert.ok(getPrompt().includes('Select second line'));

  // Step 2: Pick line 2
  const step2Res = controller.processAction(line2, { x: 1000, y: 500, z: 0 });
  assert.ok(step2Res.renderModel);
  assert.ok(getModelRenders() > 0);

  // Verify an ARC was added to document
  const createdArc = cadDoc.entities.find((e) => e.type === 'ARC');
  assert.ok(createdArc, 'Fillet must generate an ARC entity');
  assert.equal(createdArc.geometry.radius, 100);
});

test('CadModifyController - State machine executes CHAMFER between two lines', () => {
  const { cadDoc, controller } = createMockEnv();
  const line1 = cadDoc.entities[0];
  const line2 = cadDoc.entities[1];

  controller.activateTool(CadModifyTool.CHAMFER, { dist1: 60, dist2: 40 });
  controller.processAction(line1, { x: 500, y: 0, z: 0 });
  controller.processAction(line2, { x: 1000, y: 500, z: 0 });

  assert.equal(cadDoc.entities.length, 3);
  assert.equal(Math.round(line1.geometry.end.x), 940);
  assert.equal(Math.round(line2.geometry.start.y), 40);
});

test('CadModifyController - State machine executes OFFSET on an entity', () => {
  const { cadDoc, controller } = createMockEnv();
  const line1 = cadDoc.entities[0];

  controller.activateTool(CadModifyTool.OFFSET, { distance: 150 });
  assert.equal(controller.step, 1);

  // Step 1: Pick entity
  controller.processAction(line1, { x: 500, y: 0, z: 0 });
  assert.equal(controller.step, 2);

  // Step 2: Pick side point in canvas (y = 150)
  controller.processAction(null, { x: 500, y: 200, z: 0 });

  assert.equal(cadDoc.entities.length, 3);
  const offsetLine = cadDoc.entities[cadDoc.entities.length - 1];
  assert.equal(Math.round(offsetLine.geometry.start.y), 150);
  assert.equal(Math.round(offsetLine.geometry.end.y), 150);
});

test('CadModifyController - Executes Quick-TRIM at intersection', () => {
  const { cadDoc, controller } = createMockEnv(INTERSECTING_DXF);
  const horizLine = cadDoc.entities[0];

  controller.activateTool(CadModifyTool.TRIM);
  // Pick section of horizontal line near end (x=800, y=500)
  controller.processAction(horizLine, { x: 800, y: 500, z: 0 });

  // Horizontal line (0 to 1000) intersecting vertical line at x=500 should be trimmed from 800 back to 500
  assert.equal(Math.round(horizLine.geometry.end.x), 500);
});

test('CadModifyController - Escape key cancels active tool cleanly', () => {
  const { controller, mockContainer } = createMockEnv();
  controller.activateTool(CadModifyTool.FILLET);
  assert.equal(controller.isToolActive(), true);

  controller.handleKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(controller.isToolActive(), false);
  assert.equal(mockContainer.style.cursor, '');
});
