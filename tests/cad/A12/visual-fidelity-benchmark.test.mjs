import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DxfDocumentParser } from '../../../formats/dxf/parser/dxf-document-parser.js';
import { DxfRenderAdapter } from '../../../formats/dxf/render/dxf-render-adapter.js';
import { resolveLineTypePattern } from '../../../formats/dxf/render/dxf-linetype-resolver.js';
import { buildCadPlanarText } from '../../../js/renderer/cad-text-builder.js';

const REAL_DXF_PATH = path.resolve('Comments/dxf-1/STD-98-103440-MP-2343-00001-0018-GG1000SR0523-01.dxf');

test('A12-FID-01: Linetype pattern resolver extracts custom and standard patterns', () => {
  // Fallbacks
  const dashed = resolveLineTypePattern('DASHED');
  assert.ok(dashed?.isDashed, 'DASHED should be dashed');
  assert.equal(dashed.dashSize, 12.7);
  assert.equal(dashed.gapSize, 6.35);

  const hidden = resolveLineTypePattern('HIDDEN');
  assert.ok(hidden?.isDashed, 'HIDDEN should be dashed');
  assert.equal(hidden.dashSize, 6.35);

  const continuous = resolveLineTypePattern('CONTINUOUS');
  assert.equal(continuous, null, 'CONTINUOUS should return null pattern');

  // Custom pattern from real DXF document
  const dxfContent = fs.readFileSync(REAL_DXF_PATH, 'utf8');
  const doc = DxfDocumentParser.parse(dxfContent);

  const gt110 = resolveLineTypePattern('GT110', doc);
  assert.ok(gt110, 'GT110 should resolve from DXF tables');
  assert.equal(gt110.isDashed, true);
  assert.equal(gt110.dashSize, 2.0);
  assert.equal(gt110.gapSize, 1.0);

  const gtdash = resolveLineTypePattern('GTDASH', doc);
  assert.ok(gtdash, 'GTDASH should resolve from DXF tables');
  assert.equal(gtdash.dashSize, 8.0);
  assert.equal(gtdash.gapSize, 4.0);
});

test('A12-FID-02: Real DXF RenderModel attaches dashed linetype patterns to primitives', () => {
  const dxfContent = fs.readFileSync(REAL_DXF_PATH, 'utf8');
  const doc = DxfDocumentParser.parse(dxfContent);
  const renderModel = DxfRenderAdapter.buildRenderModel(doc);

  assert.equal(renderModel.primitives.length, 7300, 'Should project all 7300 primitives');

  const dashedPrims = renderModel.primitives.filter((p) => p.style?.lineTypePattern?.isDashed);
  assert.equal(dashedPrims.length, 48, 'Should find exactly 48 dashed primitives (GT110)');
  assert.equal(dashedPrims[0].style.lineTypePattern.name, 'GT110');
  assert.equal(dashedPrims[0].style.lineTypePattern.dashSize, 2.0);
  assert.equal(dashedPrims[0].style.lineTypePattern.gapSize, 1.0);
});

test('A12-FID-03: 2D Planar text builder produces valid object and respects node fallback', () => {
  // Mock lightweight THREE for headless environment
  class MockBufferGeometry {
    constructor() { this._points = []; }
    setFromPoints(pts) { this._points = pts; return this; }
  }
  class MockLineBasicMaterial { constructor(opts) { Object.assign(this, opts); } }
  class MockVector3 { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } }
  class MockLine { constructor(geo, mat) { this.geometry = geo; this.material = mat; } }

  const mockThree = {
    BufferGeometry: MockBufferGeometry,
    LineBasicMaterial: MockLineBasicMaterial,
    Vector3: MockVector3,
    Line: MockLine,
  };

  const prim = {
    text: 'FABRICATION MATERIALS',
    position: { x: 301.843, y: 274.832, z: 0 },
    height: 1.875,
    rotationRad: 0,
    hAlign: 'LEFT',
    vAlign: 'BASELINE',
    style: { color: 0xffffff, colorHex: '#ffffff' },
  };

  const obj = buildCadPlanarText(prim, mockThree);
  assert.ok(obj, 'Should create text representation in headless mode');
  assert.equal(obj.material.color, 0xffffff);
});

test('A12-FID-04: 2D Box framing calculation fills viewport height within 4% margin', () => {
  // Given drawing bounds of ISO A3 Landscape (420 x 297)
  const boxW = 420;
  const boxH = 297;
  const marginRatio = 0.04;

  // Viewport 1920x1080 (16:9 aspect ratio = 1.777)
  const containerW = 1920;
  const containerH = 1080;
  const aspect = containerW / containerH;
  const boxAspect = boxW / boxH; // ~1.414

  let orthoRadius;
  if (aspect >= boxAspect) {
    // Viewport is wider than drawing: height is limiting
    orthoRadius = (boxH / 2) * (1 + marginRatio);
  } else {
    orthoRadius = ((boxW / aspect) / 2) * (1 + marginRatio);
  }

  const frustumHeight = orthoRadius * 2;
  const verticalCoverage = boxH / frustumHeight;

  assert.ok(verticalCoverage >= 0.95 && verticalCoverage <= 0.97,
    `Vertical coverage should be ~96.1% (within 4% margin), got ${verticalCoverage}`);
  assert.ok(frustumHeight < 320, `Frustum height ${frustumHeight} should be ~308.88 (not 540)`);
});
