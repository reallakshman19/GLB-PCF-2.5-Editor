import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DxfDocumentParser as P } from '../../formats/dxf/parser/dxf-document-parser.js';
import { DxfDocumentWriter as W } from '../../formats/dxf/writer/dxf-document-writer.js';
import { DxfRenderAdapter } from '../../formats/dxf/render/dxf-render-adapter.js';
import { DxfSpatialIndex } from '../../formats/dxf/spatial/dxf-spatial-index.js';
import { MirrorEntitiesCommand } from '../../core/commands/cad/edit-commands/mirror-command.js';
import { buildSectionPropertyReport } from '../../js/ui/cad/cad-property-exporter.js';
import { CadSnapController } from '../../js/renderer/cad-snap-controller.js';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

test('AC2.6 CP1252 decoding, binary 1-byte width, and negative ASCII group codes parse cleanly', () => {
  const ac26Bytes = Uint8Array.from(Buffer.concat([
    Buffer.from('0\r\nSECTION\r\n2\r\nHEADER\r\n9\r\n$ACADVER\r\n1\r\nAC2.6\r\n9\r\n$DWGCODEPAGE\r\n3\r\nANSI_1252\r\n0\r\nENDSEC\r\n0\r\nSECTION\r\n2\r\nENTITIES\r\n0\r\nTEXT\r\n5\r\n102\r\n-1\r\nBEEF\r\n8\r\n0\r\n10\r\n0\r\n20\r\n0\r\n40\r\n2.5\r\n1\r\n', 'ascii'),
    Buffer.from([0xD8, 0x35, 0x30]),
    Buffer.from('\r\n0\r\nENDSEC\r\n0\r\nEOF\r\n', 'ascii'),
  ]));
  const doc = P.parse(ac26Bytes);
  assert.equal(doc.diagnostics.filter((d) => d.severity === 'error').length, 0);
  assert.equal(doc.entities[0].attributes.text, 'Ø50');
  const binNoNeg = Uint8Array.from(Buffer.concat([
    Buffer.from('0\r\nSECTION\r\n2\r\nHEADER\r\n9\r\n$ACADVER\r\n1\r\nAC2.6\r\n0\r\nENDSEC\r\n0\r\nSECTION\r\n2\r\nENTITIES\r\n0\r\nLINE\r\n5\r\n20\r\n8\r\n0\r\n10\r\n0\r\n20\r\n0\r\n11\r\n5\r\n21\r\n0\r\n0\r\nENDSEC\r\n0\r\nEOF\r\n', 'ascii'),
  ]));
  const bin = W.writeAsFormat(P.parse(binNoNeg), 'binary');
  assert.equal(bin[22], 0); // 1-byte binary group code 0
  assert.equal(bin[23], 83); // 'S' in SECTION immediately follows 1-byte code
});

test('nested DIMENSION *D block basePoint and tilted MTEXT OCS agree in render and spatial index', () => {
  const dxf = [
    0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',9,'$HANDSEED',5,'200',0,'ENDSEC',
    0,'SECTION',2,'BLOCKS',
    0,'BLOCK',5,'1A',8,'0',2,'*D1',70,0,10,0,20,0,30,0,0,'LINE',5,'1B',8,'0',10,150,20,150,30,0,11,160,21,150,31,0,0,'ENDBLK',5,'1C',
    0,'BLOCK',5,'1D',8,'0',2,'HOST',70,0,10,100,20,100,30,0,0,'DIMENSION',5,'1E',8,'0',2,'*D1',10,150,20,150,30,0,13,150,23,150,33,0,14,160,24,150,34,0,0,'ENDBLK',5,'1F',
    0,'ENDSEC',
    0,'SECTION',2,'ENTITIES',
    0,'INSERT',5,'20',8,'0',2,'HOST',10,0,20,0,30,0,
    0,'MTEXT',5,'21',8,'0',10,10,20,20,30,5,40,4,1,'TILT',210,0,220,0.6,230,0.8,
    0,'ENDSEC',0,'EOF',
  ].join('\n') + '\n';
  const doc = P.parse(dxf);
  const rm = DxfRenderAdapter.buildRenderModel(doc);
  const sp = new DxfSpatialIndex(); sp.loadFromDocument(doc);
  const dimPrim = rm.primitives.find((p) => p.type === 'line');
  const dimId = doc.entities[0].id;
  const dimB = sp.getEntityBounds(dimId);
  near(dimPrim.start.x, dimB.min.x);
  near(dimPrim.end.x, dimB.max.x);
  const mtPrim = rm.primitives.find((p) => p.type === 'text');
  const mtB = sp.getEntityBounds(doc.entities[1].id);
  assert.ok(mtPrim.bounds.max.z - mtPrim.bounds.min.z > 0.5);
  assert.ok(mtB.max.z - mtB.min.z > 0.5);
});

test('MIRROR reflects asymmetric INSERT geometry with ATTRIBs cleanly', () => {
  const dxf = [
    0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',9,'$HANDSEED',5,'200',0,'ENDSEC',
    0,'SECTION',2,'BLOCKS',
    0,'BLOCK',5,'1A',8,'0',2,'LBLK',70,2,10,0,20,0,30,0,
    0,'LINE',5,'1B',8,'0',10,0,20,0,30,0,11,10,21,0,31,0,
    0,'LINE',5,'1C',8,'0',10,0,20,0,30,0,11,0,21,10,31,0,
    0,'ENDBLK',5,'1D',
    0,'ENDSEC',
    0,'SECTION',2,'ENTITIES',
    0,'INSERT',5,'40',8,'0',2,'LBLK',66,1,10,0,20,0,30,0,
    0,'ATTRIB',5,'41',330,'40',8,'0',10,5,20,2,30,0,40,2,1,'LEG',2,'TAG',70,0,
    0,'SEQEND',5,'42',330,'40',
    0,'ENDSEC',0,'EOF',
  ].join('\n') + '\n';
  const doc = P.parse(dxf);
  new MirrorEntitiesCommand([doc.entities[0].id], { x: 0, y: 0 }, { x: 0, y: 10 }, { eraseSource: true }).execute(doc);
  const rm = DxfRenderAdapter.buildRenderModel(doc);
  const leg2 = rm.primitives.filter((p) => p.type === 'line')[1];
  near(leg2.end.x, 0);
  near(leg2.end.y, 10);
  near(doc.entities[0].attributes.attribs[0].geometry.insertionPoint.x, -5);
});

test('AMCRPS HZ1080MBsol22, PU28-s, HZ1080MCsol22 and PAL3030 section reports succeed directly', () => {
  for (const [rel, expectedArea] of [
    ['HZ-M/HZ1080MBsol22.dxf', 81675.803],
    ['U Piles/PU/PU28-s_2025.dxf', 12972.4],
    ['HZ-M/HZ1080MCsol22.dxf', 90078.01],
    ['Coldformed/PAL/PAL3030.dxf', 2468.731],
  ]) {
    const doc = P.parse(new Uint8Array(fs.readFileSync(new URL('../../test/AMCRPS_dxf_06-2025/AMCRPS_dxf_04-2025 - Final/' + rel, import.meta.url))));
    const rep = buildSectionPropertyReport(doc.entities, doc);
    assert.ok(rep.properties, `${rel} failed: ${JSON.stringify(rep.issues)}`);
    near(rep.properties.area, expectedArea, 0.05);
  }
});

test('CadSnapController resolves native ELLIPSE center and SPLINE endpoint snaps', () => {
  const ctrl = new CadSnapController({
    renderer: {
      _lastCadModel: {
        primitives: [
          { type: 'ellipse', primitiveId: 'e1', center: { x: 50, y: 50, z: 0 }, majorAxis: { x: 20, y: 0, z: 0 }, sourceRatio: 0.5 },
          { type: 'spline', primitiveId: 's1', degree: 2, knots: [0, 0, 0, 1, 1, 1], controlPoints: [{ x: 100, y: 0, z: 0 }, { x: 110, y: 20, z: 0 }, { x: 120, y: 0, z: 0 }], weights: [1, 1, 1] },
        ],
      },
      _camera: { isOrthographicCamera: true, top: 1000, bottom: -1000, zoom: 1 },
      _container: { clientHeight: 1000 },
    },
    tolerancePx: 20,
  });
  const ellSnap = ctrl.resolveSnap({ x: 51, y: 49, z: 0 });
  assert.equal(ellSnap.mode, 'CEN');
  const splSnap = ctrl.resolveSnap({ x: 101, y: 1, z: 0 });
  assert.equal(splSnap.mode, 'END');
});
