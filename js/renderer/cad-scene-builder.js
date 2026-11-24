/**
 * js/renderer/cad-scene-builder.js
 *
 * Translates pure CAD RenderModel primitives into Three.js visual objects.
 * Supports lines, polylines, arcs, circles, ellipses, splines, points, and text.
 * Each Three.js object carries stable source identifiers in userData for raycast picking.
 */

import { buildCadPlanarText } from './cad-text-builder.js';

const DEFAULT_LINE_COLOR = 0xffffff;

function resolveColor(prim, theme = 'NavisDark') {
  const isLight = theme === 'DraftLight' || theme === 'DrawLight';
  if (prim.style && Number.isFinite(prim.style.color)) {
    if ((prim.style.colorIndex === 7 || prim.style.color === 0xffffff) && isLight) {
      return 0x0f172a;
    }
    if (prim.style.color === 0x000000 && !isLight) {
      return 0xffffff;
    }
    return prim.style.color;
  }
  return isLight ? 0x0f172a : DEFAULT_LINE_COLOR;
}

function createTextObject(prim, THREE, options) {
  return buildCadPlanarText(prim, THREE, options);
}

function createLineMesh(pts, color, prim, THREE) {
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const pattern = prim.style?.lineTypePattern;
  if (pattern && pattern.isDashed) {
    const mat = new THREE.LineDashedMaterial({
      color,
      dashSize: Number(pattern.dashSize) || 2.0,
      gapSize: Number(pattern.gapSize) || 1.0,
      scale: 1,
    });
    const line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    return line;
  }
  const mat = new THREE.LineBasicMaterial({ color });
  return new THREE.Line(geo, mat);
}

function createPrimitiveObject(prim, THREE, options = {}) {
  const color = resolveColor(prim, options.theme);
  const type = String(prim.type || '').toLowerCase();

  switch (type) {
    case 'text':
    case 'mtext':
      return createTextObject(prim, THREE, options);

    case 'point': {
      const p = prim.points?.[0] || prim.position || { x: 0, y: 0, z: 0 };
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(p.x, p.y, p.z || 0),
      ]);
      const mat = new THREE.PointsMaterial({ color, size: 3 });
      return new THREE.Points(geo, mat);
    }

    case 'line': {
      const rawPoints = Array.isArray(prim.points) && prim.points.length >= 2
        ? prim.points
        : [prim.start || { x: 0, y: 0, z: 0 }, prim.end || { x: 0, y: 0, z: 0 }];
      const pts = rawPoints.map((p) => new THREE.Vector3(p.x, p.y, p.z || 0));
      return createLineMesh(pts, color, prim, THREE);
    }

    case 'polyline':
    case 'lwpolyline':
    case 'arc':
    case 'circle':
    case 'ellipse':
    case 'spline':
    default: {
      const rawPoints = Array.isArray(prim.points) ? prim.points : [];
      if (rawPoints.length < 2) return null;
      const pts = rawPoints.map((p) => new THREE.Vector3(p.x, p.y, p.z || 0));
      return createLineMesh(pts, color, prim, THREE);
    }
  }
}

/**
 * Builds a Three.js Group containing all visual representations of the RenderModel.
 *
 * @param {import('../../formats/dxf/render/dxf-geometry-sampler.js').RenderModel} renderModel
 * @param {typeof import('three')} THREE
 * @param {Object} [options]
 * @returns {import('three').Group}
 */
export function buildCadScene(renderModel, THREE, options = {}) {
  const root = new THREE.Group();
  root.name = 'cad-scene-root';

  if (!renderModel || !Array.isArray(renderModel.primitives)) {
    return root;
  }

  for (const prim of renderModel.primitives) {
    if (!prim) continue;
    const obj = createPrimitiveObject(prim, THREE, options);
    if (!obj) continue;

    if (prim.style && prim.style.visible === false) {
      obj.visible = false;
    }

    const sourceEntityId = prim.sourceEntityId || `dxf:entity:unknown`;
    obj.userData = {
      compId: sourceEntityId,
      sourceEntityId,
      primitiveId: prim.id || '',
      type: prim.type || 'unknown',
      layer: prim.layer || '0',
      style: prim.style || null,
      length: prim.length,
      radius: prim.radius,
      text: prim.text,
      position: prim.position,
      start: prim.start,
      end: prim.end,
    };

    root.add(obj);
  }

  return root;
}
