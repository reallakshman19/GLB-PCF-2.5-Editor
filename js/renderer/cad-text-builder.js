/**
 * js/renderer/cad-text-builder.js
 *
 * 2D Planar Text Builder for CAD drawings.
 * Generates coplanar 2D planar text meshes (THREE.Mesh + PlaneGeometry)
 * with high-DPI rasterization, proportional typography, exact baseline
 * and horizontal/vertical alignment anchors, and planar XY rotation.
 *
 * Replaces low-res camera-facing billboard sprites to achieve AutoCAD-grade
 * fidelity in tables, BOMs, and engineering annotations.
 */

const FONT_FAMILY = '500 96px "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Arial, sans-serif';
const BASE_FONT_SIZE = 96;
const PADDING_X = 12;

/**
 * Resolves color for a text primitive.
 * @param {Object} prim
 * @returns {string} CSS hex color string
 */
function resolveTextColorHex(prim, theme = 'NavisDark') {
  const isLight = theme === 'DraftLight' || theme === 'DrawLight';
  if (prim.style?.colorIndex === 7 || prim.style?.color === 0xffffff) {
    return isLight ? '#0f172a' : '#ffffff';
  }
  if (prim.style?.colorHex) {
    const hex = String(prim.style.colorHex).toLowerCase();
    if (isLight && (hex === '#ffffff' || hex === '#fff')) {
      return '#0f172a';
    }
    return prim.style.colorHex;
  }
  if (Number.isFinite(prim.style?.color)) {
    const hex = (prim.style.color & 0xffffff).toString(16).padStart(6, '0');
    return `#${hex}`;
  }
  return isLight ? '#0f172a' : '#ffffff';
}

/**
 * Creates a high-DPI 2D planar text mesh aligned with the CAD drawing plane.
 *
 * @param {Object} prim - CAD RenderPrimitive text object
 * @param {typeof import('three')} THREE
 * @param {Object} [options]
 * @returns {import('three').Object3D|null}
 */
export function buildCadPlanarText(prim, THREE, options = {}) {
  const text = String(prim.text || '').trim();
  if (!text) return null;

  const height = Math.max(Number(prim.height) || 2.5, 0.05);
  const widthFactor = Number.isFinite(Number(prim.widthFactor)) && Number(prim.widthFactor) > 0
    ? Number(prim.widthFactor)
    : 1.0;

  // Browser / DOM Canvas Path
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: false });
      if (ctx) {
        ctx.font = FONT_FAMILY;
        const metrics = ctx.measureText(text);
        const textWidthPx = Math.max(metrics.width, 10) * widthFactor;

        // Texture dimensions with generous headroom for crisp downsampling
        const canvasW = Math.ceil(textWidthPx + PADDING_X * 2);
        const canvasH = 136;
        canvas.width = canvasW;
        canvas.height = canvasH;

        // Re-set font after canvas dimension resize
        ctx.font = FONT_FAMILY;
        ctx.fillStyle = resolveTextColorHex(prim, options.theme);
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';

        // Draw at standard baseline
        const baselineY = 100;
        ctx.fillText(text, PADDING_X, baselineY);

        const texture = new THREE.CanvasTexture(canvas);
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;

        // Physical dimensions in CAD drawing units (mm)
        // Ratio of canvas height to base font size gives quad height
        const pxToUnits = height / BASE_FONT_SIZE;
        const planeW = canvasW * pxToUnits;
        const planeH = canvasH * pxToUnits;
        const textWidthUnits = textWidthPx * pxToUnits;
        const leftPaddingUnits = PADDING_X * pxToUnits;
        const baselineOffsetUnits = (canvasH - baselineY) * pxToUnits;

        // Calculate anchor offset relative to (0, 0)
        let originX = leftPaddingUnits;
        const hAlign = String(prim.hAlign || 'LEFT').toUpperCase();
        if (hAlign === 'CENTER' || hAlign === 'MIDDLE') {
          originX = leftPaddingUnits + textWidthUnits / 2;
        } else if (hAlign === 'RIGHT') {
          originX = leftPaddingUnits + textWidthUnits;
        }

        let originY = baselineOffsetUnits;
        const vAlign = String(prim.vAlign || 'BASELINE').toUpperCase();
        if (vAlign === 'BOTTOM') {
          originY = 0;
        } else if (vAlign === 'MIDDLE') {
          originY = baselineOffsetUnits + height * 0.35;
        } else if (vAlign === 'TOP') {
          originY = baselineOffsetUnits + height;
        }

        const geometry = new THREE.PlaneGeometry(planeW, planeH);
        // Translate so geometry local origin (0, 0, 0) is at exact baseline anchor point
        geometry.translate(-originX + planeW / 2, -originY + planeH / 2, 0);

        const material = new THREE.MeshBasicMaterial({
          map: texture,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          alphaTest: 0.02,
        });

        const mesh = new THREE.Mesh(geometry, material);
        const pos = prim.position || { x: 0, y: 0, z: 0 };
        mesh.position.set(pos.x, pos.y, pos.z || 0);

        const rotZ = Number(prim.rotationRad) || 0;
        mesh.rotation.z = rotZ;

        return mesh;
      }
    } catch {
      // Fallback if canvas context fails
    }
  }

  // Headless / Node.js fallback: simple bounding marker for unit tests
  const pos = prim.position || { x: 0, y: 0, z: 0 };
  const geo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(pos.x, pos.y, pos.z || 0),
    new THREE.Vector3(pos.x + height, pos.y, pos.z || 0),
  ]);
  const mat = new THREE.LineBasicMaterial({
    color: Number.isFinite(prim.style?.color) ? prim.style.color : 0xffffff,
  });
  return new THREE.Line(geo, mat);
}
