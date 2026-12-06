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
const LINE_HEIGHT_PX = 120;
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
        const lines = text.split(/\r?\n/);
        ctx.font = FONT_FAMILY;
        const lineWidths = lines.map((line) => ctx.measureText(line).width);
        const textWidthPx = Math.max(...lineWidths, 10) * widthFactor;

        // Texture dimensions with generous headroom for crisp multi-line downsampling
        const lineCount = Math.max(1, lines.length);
        const canvasW = Math.ceil(textWidthPx + PADDING_X * 2);
        const canvasH = Math.max(136, Math.ceil((lineCount - 1) * LINE_HEIGHT_PX + BASE_FONT_SIZE + 40));
        canvas.width = canvasW;
        canvas.height = canvasH;

        // Re-set font after canvas dimension resize
        ctx.font = FONT_FAMILY;
        ctx.fillStyle = resolveTextColorHex(prim, options.theme);
        ctx.textBaseline = 'alphabetic';

        const hAlign = String(prim.hAlign || 'LEFT').toUpperCase();
        const baselineY = 100;
        if (hAlign === 'CENTER' || hAlign === 'MIDDLE') {
          ctx.textAlign = 'center';
        } else if (hAlign === 'RIGHT') {
          ctx.textAlign = 'right';
        } else {
          ctx.textAlign = 'left';
        }
        const drawX = hAlign === 'CENTER' || hAlign === 'MIDDLE'
          ? canvasW / 2
          : (hAlign === 'RIGHT' ? canvasW - PADDING_X : PADDING_X);
        const canScale = widthFactor !== 1 && typeof ctx.save === 'function' && typeof ctx.scale === 'function' && typeof ctx.restore === 'function';
        if (canScale) {
          ctx.save();
          ctx.scale(widthFactor, 1);
        }
        const scaledDrawX = canScale ? drawX / widthFactor : drawX;
        lines.forEach((line, idx) => {
          ctx.fillText(line, scaledDrawX, baselineY + idx * LINE_HEIGHT_PX);
        });
        if (canScale) ctx.restore();

        const texture = new THREE.CanvasTexture(canvas);
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;

        // Physical dimensions in CAD drawing units (mm)
        const pxToUnits = height / BASE_FONT_SIZE;
        const planeW = canvasW * pxToUnits;
        const planeH = canvasH * pxToUnits;
        const textWidthUnits = textWidthPx * pxToUnits;
        const leftPaddingUnits = PADDING_X * pxToUnits;
        const firstBaselineOffsetUnits = (canvasH - baselineY) * pxToUnits;
        const lastBaselineY = baselineY + (lineCount - 1) * LINE_HEIGHT_PX;
        const lastBaselineOffsetUnits = (canvasH - lastBaselineY) * pxToUnits;
        const blockHeightUnits = height + (lineCount - 1) * LINE_HEIGHT_PX * pxToUnits;

        // Calculate anchor offset relative to (0, 0)
        let originX = leftPaddingUnits;
        if (hAlign === 'CENTER' || hAlign === 'MIDDLE') {
          originX = planeW / 2;
        } else if (hAlign === 'RIGHT') {
          originX = leftPaddingUnits + textWidthUnits;
        }

        let originY = firstBaselineOffsetUnits;
        const vAlign = String(prim.vAlign || 'BASELINE').toUpperCase();
        if (vAlign === 'BOTTOM') {
          originY = Math.max(0, lastBaselineOffsetUnits - 16 * pxToUnits);
        } else if (vAlign === 'MIDDLE') {
          originY = lastBaselineOffsetUnits + blockHeightUnits * 0.5 - 8 * pxToUnits;
        } else if (vAlign === 'TOP') {
          originY = firstBaselineOffsetUnits + height;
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
        const ax = prim.xAxis, ay = prim.yAxis;
        if (ax && ay && (Math.abs(ax.z || 0) > 1e-6 || Math.abs(ay.z || 0) > 1e-6) &&
            typeof THREE.Vector3 === 'function' && typeof THREE.Matrix4 === 'function' && mesh.quaternion?.setFromRotationMatrix) {
          const u = new THREE.Vector3(ax.x, ax.y, ax.z || 0).normalize();
          const v = new THREE.Vector3(ay.x, ay.y, ay.z || 0).normalize();
          const n = new THREE.Vector3().crossVectors(u, v).normalize();
          if (n.lengthSq() > 1e-8) {
            mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, v, n));
            mesh.userData = { ...(mesh.userData || {}), isCadLabel: true };
            return mesh;
          }
        }
        mesh.rotation.z = rotZ;
        mesh.userData = { ...(mesh.userData || {}), isCadLabel: true };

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
  const line = new THREE.Line(geo, mat);
  line.userData = { ...(line.userData || {}), isCadLabel: true };
  return line;
}
