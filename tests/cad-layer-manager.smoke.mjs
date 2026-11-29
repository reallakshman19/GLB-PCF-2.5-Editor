/**
 * tests/cad-layer-manager.smoke.mjs
 *
 * Smoke test suite for Option 3: CadLayerManager.
 * Tests:
 * 1. Layer extraction & live entity counts
 * 2. Visibility toggling (on/off) & scene mesh synchronization
 * 3. Freeze/thaw toggling & bitflags
 * 4. Lock/unlock toggling & bitflags
 * 5. Bulk actions (Turn All On, Isolate Layer, Unlock All)
 * 6. Lossless DXF roundtrip export retaining modified layer flags
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { DxfDocumentParser } from '../formats/dxf/parser/dxf-document-parser.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { CadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadLayerManager } from '../js/ui/cad/cad-layer-manager.js';

const MULTI_LAYER_DXF = `0
SECTION
2
HEADER
9
$ACADVER
1
AC1027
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
70
4
0
LAYER
2
0
70
0
62
7
6
CONTINUOUS
0
LAYER
2
PIPING
70
0
62
1
6
CONTINUOUS
0
LAYER
2
EQUIPMENT
70
0
62
3
6
CONTINUOUS
0
LAYER
2
DIMENSIONS
70
0
62
4
6
CONTINUOUS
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
8
0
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
LINE
5
20
8
PIPING
10
100.0
20
0.0
30
0.0
11
200.0
21
0.0
31
0.0
0
LINE
5
21
8
PIPING
10
200.0
20
0.0
30
0.0
11
200.0
21
100.0
31
0.0
0
LINE
5
30
8
EQUIPMENT
10
300.0
20
0.0
30
0.0
11
400.0
21
0.0
31
0.0
0
LINE
5
40
8
DIMENSIONS
10
0.0
20
-50.0
30
0.0
11
200.0
21
-50.0
31
0.0
0
ENDSEC
0
EOF`;

function createMockMeshGroup(session) {
  const doc = session.document;
  const children = [];

  for (const ent of doc.entities) {
    children.push({
      visible: true,
      userData: {
        layer: ent.layerId,
        sourceEntityId: ent.id,
        compId: ent.id,
      },
    });
  }

  return {
    children,
    traverse(callback) {
      for (const child of this.children) {
        callback(child);
      }
    },
  };
}

test('CadLayerManager - Extracts layers and calculates entity counts', () => {
  const session = new CadDocumentSession();
  session.loadDxf(MULTI_LAYER_DXF, 'multi-layer.dxf');
  const mockMeshGroup = createMockMeshGroup(session);
  const renderer = { _meshGroup: mockMeshGroup };

  const manager = new CadLayerManager({ cadSession: session, renderer });
  const layers = manager.getLayers();

  assert.equal(layers.length, 4, 'Should list 4 layers: 0, PIPING, EQUIPMENT, DIMENSIONS');
  const layerNames = layers.map((l) => l.name);
  assert.ok(layerNames.includes('0'));
  assert.ok(layerNames.includes('PIPING'));
  assert.ok(layerNames.includes('EQUIPMENT'));
  assert.ok(layerNames.includes('DIMENSIONS'));

  assert.equal(session.document.getEntityIdsOnLayer('PIPING').size, 2);
  assert.equal(session.document.getEntityIdsOnLayer('EQUIPMENT').size, 1);
  assert.equal(session.document.getEntityIdsOnLayer('0').size, 1);
  assert.equal(session.document.getEntityIdsOnLayer('DIMENSIONS').size, 1);
});

test('CadLayerManager - Visibility toggle synchronizes DxfDocument and Three.js mesh visibility', () => {
  const session = new CadDocumentSession();
  session.loadDxf(MULTI_LAYER_DXF, 'multi-layer.dxf');
  const mockMeshGroup = createMockMeshGroup(session);
  const renderer = { _meshGroup: mockMeshGroup };

  const manager = new CadLayerManager({ cadSession: session, renderer });

  // 1. Turn PIPING layer OFF
  manager.setLayerVisibility('PIPING', false);
  const pipingLayer = session.document.getLayer('PIPING');
  assert.equal(pipingLayer.off, true, 'PIPING layer off flag should be true');
  assert.equal(pipingLayer.isVisible(), false, 'PIPING layer isVisible() should be false');

  // Verify mesh synchronization
  const pipingMeshes = mockMeshGroup.children.filter((m) => m.userData.layer === 'PIPING');
  assert.equal(pipingMeshes.length, 2);
  assert.ok(pipingMeshes.every((m) => m.visible === false), 'All PIPING meshes must be hidden');

  const otherMeshes = mockMeshGroup.children.filter((m) => m.userData.layer !== 'PIPING');
  assert.ok(otherMeshes.every((m) => m.visible === true), 'Other meshes must remain visible');

  // 2. Turn PIPING layer back ON
  manager.setLayerVisibility('PIPING', true);
  assert.equal(pipingLayer.off, false);
  assert.equal(pipingLayer.isVisible(), true);
  assert.ok(pipingMeshes.every((m) => m.visible === true), 'All PIPING meshes must be restored to visible');
});

test('CadLayerManager - Freeze/Thaw updates layer flags and mesh visibility', () => {
  const session = new CadDocumentSession();
  session.loadDxf(MULTI_LAYER_DXF, 'multi-layer.dxf');
  const mockMeshGroup = createMockMeshGroup(session);
  const renderer = { _meshGroup: mockMeshGroup };

  const manager = new CadLayerManager({ cadSession: session, renderer });

  // Freeze EQUIPMENT layer
  manager.setLayerFrozen('EQUIPMENT', true);
  const equipLayer = session.document.getLayer('EQUIPMENT');
  assert.equal(equipLayer.frozen, true);
  assert.equal(equipLayer.flags & 1, 1, 'Bitflag 1 must be set for frozen');

  const equipMeshes = mockMeshGroup.children.filter((m) => m.userData.layer === 'EQUIPMENT');
  assert.ok(equipMeshes.every((m) => m.visible === false), 'Frozen layer meshes must be hidden');

  // Thaw EQUIPMENT layer
  manager.setLayerFrozen('EQUIPMENT', false);
  assert.equal(equipLayer.frozen, false);
  assert.equal(equipLayer.flags & 1, 0, 'Bitflag 1 must be cleared');
  assert.ok(equipMeshes.every((m) => m.visible === true), 'Thawed layer meshes must be visible');
});

test('CadLayerManager - Lock/Unlock sets bitflags correctly', () => {
  const session = new CadDocumentSession();
  session.loadDxf(MULTI_LAYER_DXF, 'multi-layer.dxf');
  const manager = new CadLayerManager({ cadSession: session });

  manager.setLayerLocked('DIMENSIONS', true);
  const dimLayer = session.document.getLayer('DIMENSIONS');
  assert.equal(dimLayer.locked, true);
  assert.equal(dimLayer.flags & 4, 4, 'Bitflag 4 must be set for locked');

  manager.setLayerLocked('DIMENSIONS', false);
  assert.equal(dimLayer.locked, false);
  assert.equal(dimLayer.flags & 4, 0, 'Bitflag 4 must be cleared for unlocked');
});

test('CadLayerManager - Bulk actions: Isolate, Turn All On, Unlock All', () => {
  const session = new CadDocumentSession();
  session.loadDxf(MULTI_LAYER_DXF, 'multi-layer.dxf');
  const mockMeshGroup = createMockMeshGroup(session);
  const renderer = { _meshGroup: mockMeshGroup };

  const manager = new CadLayerManager({ cadSession: session, renderer });

  // 1. Isolate PIPING
  manager.isolateLayer('PIPING');
  assert.equal(session.document.getLayer('PIPING').off, false);
  assert.equal(session.document.getLayer('0').off, true);
  assert.equal(session.document.getLayer('EQUIPMENT').off, true);
  assert.equal(session.document.getLayer('DIMENSIONS').off, true);

  // 2. Turn All On
  manager.turnAllOn();
  for (const l of manager.getLayers()) {
    assert.equal(l.off, false, `Layer ${l.name} must be turned on`);
    assert.equal(l.frozen, false, `Layer ${l.name} must be thawed`);
  }

  // 3. Lock all and Unlock All
  manager.setLayerLocked('PIPING', true);
  manager.setLayerLocked('EQUIPMENT', true);
  manager.unlockAll();
  for (const l of manager.getLayers()) {
    assert.equal(l.locked, false, `Layer ${l.name} must be unlocked`);
  }
});

test('CadLayerManager - Lossless DXF export preserves modified layer visibility and flags', () => {
  const session = new CadDocumentSession();
  session.loadDxf(MULTI_LAYER_DXF, 'multi-layer.dxf');
  const manager = new CadLayerManager({ cadSession: session });

  // Turn PIPING off and lock DIMENSIONS
  manager.setLayerVisibility('PIPING', false);
  manager.setLayerLocked('DIMENSIONS', true);

  // Write DXF bytes
  const bytes = DxfDocumentWriter.writeBytes(session.document);
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.length > 0);

  // Re-parse exported bytes
  const reloadedDoc = DxfDocumentParser.parse(bytes, { fileName: 'exported.dxf' });
  const reloadedPiping = reloadedDoc.getLayer('PIPING');
  const reloadedDim = reloadedDoc.getLayer('DIMENSIONS');

  assert.ok(reloadedPiping, 'PIPING layer must exist in exported DXF');
  assert.equal(reloadedPiping.off, true, 'PIPING layer off state must persist in exported DXF');

  assert.ok(reloadedDim, 'DIMENSIONS layer must exist in exported DXF');
  assert.equal(reloadedDim.locked, true, 'DIMENSIONS locked state must persist in exported DXF');
});
