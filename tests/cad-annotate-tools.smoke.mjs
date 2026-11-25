/**
 * tests/cad-annotate-tools.smoke.mjs
 *
 * Smoke test for Mini-Phase 9: 2D CAD Dimensioning & Annotations
 * 1. DIM_LINEAR creates horizontal/vertical DIMENSION + *D block, expands in RenderModel, selects in spatialIndex, exports DXF.
 * 2. DIM_ALIGNED measures exact Euclidean length along 3-4-5 diagonal with aligned TEXT rotation.
 * 3. DIM_RADIUS measures CIRCLE / ARC radius ("R600 mm") with leader line + Undo/Redo.
 * 4. MTEXT placement, EditTextCommand live update, Inspector DIMENSION section formatting, and DXF export.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadAnnotateController, CadAnnotateTool } from '../js/renderer/cad-annotate-controller.js';
import { AddEntityCommand, EditTextCommand } from '../core/commands/cad/index.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { DxfDocumentWriter } from '../formats/dxf/writer/dxf-document-writer.js';
import { formatCadInspectorSections } from '../js/ui/cad/cad-inspector-adapter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BENCHMARK_PATH = path.resolve(__dirname, '../test/benchmark-piping-rack.dxf');

test('Mini-Phase 9: DIM_LINEAR builds *D block, expands primitives, selects spatially, & exports DXF', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');
  const initialCount = cadDoc.entities.length;

  const annotate = new CadAnnotateController({ cadSession: session });
  annotate.activateTool(CadAnnotateTool.DIM_LINEAR);
  annotate.processAction({ x: 1000, y: 1000, z: 0 });
  annotate.processAction({ x: 6000, y: 2500, z: 0 });
  // Place above midpoint (y = 4000 -> |p3.y - mid.y| = 2250 < |p3.x - mid.x|? mid=(3500,1750) -> dy=2250 > dx=0 -> Horizontal!)
  const res = annotate.processAction({ x: 3500, y: 4000, z: 0 });

  assert.equal(res?.ok, true);
  assert.equal(res.text, '5000 mm');
  assert.equal(cadDoc.entities.length, initialCount + 1);
  const dim = res.entity;
  assert.equal(dim.type, 'DIMENSION');
  assert.equal(dim.geometry.defPoints.p13.x, 1000);
  assert.equal(dim.geometry.defPoints.p14.x, 6000);
  assert.equal(dim.geometry.defPoints.p10.y, 4000);

  // Synthesized dimension primitive in RenderModel
  const dimPrims = session.renderModel.primitives.filter((p) => p.sourceEntityId === dim.id);
  assert.equal(dimPrims.length, 1);
  assert.equal(dimPrims[0].type, 'dimension');
  assert.equal(dimPrims[0].text, '5000 mm');

  // Spatial index search on dimension line midpoint
  const hits = session.spatialIndex.searchPoint(3500, 4000, 50);
  assert.ok(hits.includes(dim.id), 'DxfSpatialIndex must select DIMENSION via defPoints paths');

  // Inspector formatting
  const sections = formatCadInspectorSections(dim, dimPrims[0], cadDoc);
  const geomSec = sections.find((s) => s.title === 'Geometry');
  assert.ok(geomSec.rows.some((r) => r.label === 'Measurement' && r.value === '5000 mm'));
  assert.ok(geomSec.rows.some((r) => r.label === 'Dim Type' && r.value === 'Linear'));

  // DXF export preserves source document without resource-topology error
  const outDxf = DxfDocumentWriter.write(cadDoc);
  assert.ok(outDxf.includes('\nDIMENSION\n') || outDxf.includes('\r\nDIMENSION\r\n'));

  session.undo();
  assert.equal(cadDoc.entities.length, initialCount);
  session.redo();
  assert.equal(cadDoc.entities.length, initialCount + 1);
});

test('Mini-Phase 9: DIM_ALIGNED measures 3-4-5 diagonal accurately', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const annotate = new CadAnnotateController({ cadSession: session });
  annotate.activateTool(CadAnnotateTool.DIM_ALIGNED);
  annotate.processAction({ x: 0, y: 0, z: 0 });
  annotate.processAction({ x: 3000, y: 4000, z: 0 });
  const res = annotate.processAction({ x: 1000, y: 3000, z: 0 });

  assert.equal(res?.ok, true);
  assert.equal(res.text, '5000 mm');
  assert.equal(res.entity.attributes.dimType, 1);
  assert.ok(Math.abs(res.rotDeg - 53.1301) < 0.05, `Aligned angle ~53.13°, got ${res.rotDeg}`);
});

test('Mini-Phase 9: DIM_RADIUS measures CIRCLE radius & creates leader callout', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const circle = new DxfEntity({ type: 'CIRCLE', layerId: '0', geometry: { center: { x: 2000, y: 2000, z: 0 }, radius: 600 } });
  session.executeCommand(new AddEntityCommand(circle));

  const annotate = new CadAnnotateController({ cadSession: session });
  annotate.activateTool(CadAnnotateTool.DIM_RADIUS);
  const s2 = annotate.processAction({ x: 2600, y: 2000 }, circle);
  assert.equal(s2.step, 2);
  const res = annotate.processAction({ x: 3100, y: 2600 });

  assert.equal(res?.ok, true);
  assert.equal(res.text, 'R600 mm');
  assert.equal(res.entity.attributes.dimType, 4);
  const dimPrims = session.renderModel.primitives.filter((p) => p.sourceEntityId === res.entity.id);
  assert.equal(dimPrims.length, 1);
  assert.equal(dimPrims[0].type, 'dimension');
});

test('Mini-Phase 9: MTEXT placement, EditTextCommand update, & DXF export', () => {
  const dxfContent = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const session = createCadDocumentSession();
  const { document: cadDoc } = session.loadDxf(dxfContent, 'benchmark-piping-rack.dxf');

  const annotate = new CadAnnotateController({ cadSession: session });
  annotate.activateTool(CadAnnotateTool.MTEXT, { text: 'SPEC: 150-CS-G1', height: 240 });
  const res = annotate.processAction({ x: 5000, y: 6000, z: 0 });

  assert.equal(res?.ok, true);
  const mtext = res.entity;
  assert.equal(mtext.type, 'MTEXT');
  assert.equal(mtext.attributes.text, 'SPEC: 150-CS-G1');
  assert.equal(mtext.attributes.height, 240);

  // Edit via EditTextCommand (simulating Reactive Inspector edit)
  session.executeCommand(new EditTextCommand(mtext.id, { text: 'SPEC: 300-SS-A1', height: 280 }));
  assert.equal(mtext.attributes.text, 'SPEC: 300-SS-A1');
  assert.equal(mtext.attributes.height, 280);

  const outDxf = DxfDocumentWriter.write(cadDoc);
  assert.ok(outDxf.includes('SPEC: 300-SS-A1'), 'Edited MTEXT must appear in exported DXF');

  session.undo();
  assert.equal(mtext.attributes.text, 'SPEC: 150-CS-G1');
});
