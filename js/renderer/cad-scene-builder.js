/**
 * js/renderer/cad-scene-builder.js
 *
 * Translates pure CAD RenderModel primitives into Three.js visual objects.
 * Supports lines, polylines, arcs, circles, ellipses, splines, points, and text.
 * Each Three.js object carries stable source identifiers in userData for raycast picking.
 */

const DEFAULT_LINE_COLOR = 0xffffff;

function resolveColor(prim) {
  if (prim.style && Number.isFinite(prim.style.color)) {
    return prim.style.color;
  }
  return DEFAULT_LINE_COLOR;
}

function createTextObject(prim, THREE) {
  const text = prim.text || '';
  if (!text.trim()) return null;

  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const fontSize = 32;
        ctx.font = `${fontSize}px monospace`;
        const metrics = ctx.measureText(text);
        const textWidth = Math.max(metrics.width, 10);
        canvas.width = Math.ceil(textWidth) + 8;
        canvas.height = fontSize + 8;
        ctx.font = `${fontSize}px monospace`;
        ctx.fillStyle = prim.style?.colorHex || '#ffffff';
        ctx.fillText(text, 4, fontSize);

        const texture = new THREE.CanvasTexture(canvas);
        const spriteMat = new THREE.SpriteMaterial({ map: texture, depthTest: false });
        const sprite = new THREE.Sprite(spriteMat);
        const h = Math.max(Number(prim.height) || 2.5, 0.1);
        const w = (h * canvas.width) / canvas.height;
        sprite.scale.set(w, h, 1);
        const pos = prim.position || { x: 0, y: 0, z: 0 };
        sprite.position.set(pos.x, pos.y, pos.z || 0);
        return sprite;
      }
    } catch {
      // Fallback if canvas is unavailable
    }
  }

  // Fallback: simple line marker or bounding box corners
  if (Array.isArray(prim.bounds?.corners) && prim.bounds.corners.length >= 2) {
    const pts = prim.bounds.corners.map((p) => new THREE.Vector3(p.x, p.y, p.z || 0));
    if (pts.length > 2) pts.push(pts[0].clone());
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: resolveColor(prim) });
    return new THREE.Line(geo, mat);
  }

  const pos = prim.position || { x: 0, y: 0, z: 0 };
  const geo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(pos.x, pos.y, pos.z || 0),
    new THREE.Vector3(pos.x + 1, pos.y, pos.z || 0),
  ]);
  const mat = new THREE.LineBasicMaterial({ color: resolveColor(prim) });
  return new THREE.Line(geo, mat);
}

function createPrimitiveObject(prim, THREE) {
  const color = resolveColor(prim);
  const type = String(prim.type || '').toLowerCase();

  switch (type) {
    case 'text':
    case 'mtext':
      return createTextObject(prim, THREE);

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
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color });
      return new THREE.Line(geo, mat);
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
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color });
      return new THREE.Line(geo, mat);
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
    const obj = createPrimitiveObject(prim, THREE);
    if (!obj) continue;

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
