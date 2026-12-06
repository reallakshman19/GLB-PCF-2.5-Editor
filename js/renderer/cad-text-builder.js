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

const FONT_FAMILY_SUFFIX = '"Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Arial, sans-serif';
const BASE_FONT_SIZE = 96;
const LINE_HEIGHT_PX = 120;
const PADDING_X = 12;
const MAX_STANDALONE_DIM = 2048;

function applyUvRect(geometry, rect) {
  const uv = geometry?.attributes?.uv;
  if (!uv || typeof uv.setXY !== 'function' || !rect) return false;
  const du = rect.u1 - rect.u0;
  const dv = rect.v1 - rect.v0;
  for (let i = 0; i < uv.count; i++) {
    const u = typeof uv.getX === 'function' ? uv.getX(i) : uv.array[i * 2];
    const v = typeof uv.getY === 'function' ? uv.getY(i) : uv.array[i * 2 + 1];
    uv.setXY(i, rect.u0 + u * du, rect.v0 + v * dv);
  }
  uv.needsUpdate = true;
  return true;
}

function buildPlanarTextMesh({ texture, cellW, cellH, padX, textWidthPx, baselineY, lineHeightPx, fontPx, lineCount, uvRect }, prim, THREE, height) {
  const pxToUnits = height / fontPx;
  const planeW = cellW * pxToUnits;
  const planeH = cellH * pxToUnits;
  const textWidthUnits = textWidthPx * pxToUnits;
  const leftPaddingUnits = padX * pxToUnits;
  const firstBaselineOffsetUnits = (cellH - baselineY) * pxToUnits;
  const lastBaselineY = baselineY + (lineCount - 1) * lineHeightPx;
  const lastBaselineOffsetUnits = (cellH - lastBaselineY) * pxToUnits;
  const blockHeightUnits = height + (lineCount - 1) * lineHeightPx * pxToUnits;

  const hAlign = String(prim.hAlign || 'LEFT').toUpperCase();
  let originX = leftPaddingUnits;
  if (hAlign === 'CENTER' || hAlign === 'MIDDLE') originX = planeW / 2;
  else if (hAlign === 'RIGHT') originX = leftPaddingUnits + textWidthUnits;

  let originY = firstBaselineOffsetUnits;
  const vAlign = String(prim.vAlign || 'BASELINE').toUpperCase();
  if (vAlign === 'BOTTOM') originY = Math.max(0, lastBaselineOffsetUnits - 16 * (height / BASE_FONT_SIZE));
  else if (vAlign === 'MIDDLE') originY = lastBaselineOffsetUnits + blockHeightUnits * 0.5 - 8 * (height / BASE_FONT_SIZE);
  else if (vAlign === 'TOP') originY = firstBaselineOffsetUnits + height;

  const geometry = new THREE.PlaneGeometry(planeW, planeH);
  if (uvRect && !applyUvRect(geometry, uvRect)) {
    geometry.dispose?.();
    return null;
  }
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

function buildFallbackTextOutline(prim, height, THREE) {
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
  const hAlign = String(prim.hAlign || 'LEFT').toUpperCase();
  const colorHex = resolveTextColorHex(prim, options.theme);

  if (options.textAtlas && !options.textAtlas._uvUnsupported && typeof THREE?.PlaneGeometry === 'function') {
    let uvMismatch = false;
    try {
      const slot = options.textAtlas.allocate({ text, widthFactor, hAlign, colorHex });
      if (slot) {
        const mesh = buildPlanarTextMesh({
          texture: slot.texture,
          cellW: slot.cellW,
          cellH: slot.cellH,
          padX: slot.padX,
          textWidthPx: slot.textWidthPx,
          baselineY: slot.baselineY,
          lineHeightPx: slot.lineHeightPx,
          fontPx: slot.effFontPx,
          lineCount: slot.lineCount,
          uvRect: slot,
        }, prim, THREE, height);
        if (mesh) return mesh;
        options.textAtlas._uvUnsupported = true;
        uvMismatch = true;
      }
    } catch {
      uvMismatch = true;
    }
    if (!uvMismatch) {
      return buildFallbackTextOutline(prim, height, THREE);
    }
  }

  // Standalone / DOM Canvas Path (bounded to MAX_STANDALONE_DIM with mipmaps disabled)
  if (typeof document !== 'undefined' && typeof document.createElement === 'function' && typeof THREE?.CanvasTexture === 'function') {
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas?.getContext?.('2d', { willReadFrequently: false });
      if (ctx) {
        const lines = text.split(/\r?\n/);
        const lineCount = Math.max(1, lines.length);
        ctx.font = `500 ${BASE_FONT_SIZE}px ${FONT_FAMILY_SUFFIX}`;
        const lineWidths = lines.map((line) => ctx.measureText(line).width);
        const rawTextW = Math.max(...lineWidths, 10) * widthFactor;
        const rawCanvasW = Math.ceil(rawTextW + PADDING_X * 2);
        const rawCanvasH = Math.max(136, Math.ceil((lineCount - 1) * LINE_HEIGHT_PX + BASE_FONT_SIZE + 40));

        const fitScale = Math.min(1, MAX_STANDALONE_DIM / Math.max(rawCanvasW, 1), MAX_STANDALONE_DIM / Math.max(rawCanvasH, 1));
        const fontPx = BASE_FONT_SIZE * fitScale;
        const lineHeightPx = LINE_HEIGHT_PX * fitScale;
        const padX = PADDING_X * fitScale;
        const baselineY = 100 * fitScale;
        const textWidthPx = rawTextW * fitScale;
        const canvasW = Math.max(4, Math.ceil(rawCanvasW * fitScale));
        const canvasH = Math.max(4, Math.ceil(rawCanvasH * fitScale));
        canvas.width = canvasW;
        canvas.height = canvasH;

        ctx.font = `500 ${fitScale === 1 ? BASE_FONT_SIZE : fontPx.toFixed(2)}px ${FONT_FAMILY_SUFFIX}`;
        ctx.fillStyle = colorHex;
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = (hAlign === 'CENTER' || hAlign === 'MIDDLE')
          ? 'center'
          : (hAlign === 'RIGHT' ? 'right' : 'left');
        const drawX = (hAlign === 'CENTER' || hAlign === 'MIDDLE')
          ? canvasW / 2
          : (hAlign === 'RIGHT' ? canvasW - padX : padX);
        const canScale = widthFactor !== 1 && typeof ctx.save === 'function' && typeof ctx.scale === 'function' && typeof ctx.restore === 'function';
        if (canScale) {
          ctx.save();
          ctx.scale(widthFactor, 1);
        }
        const scaledDrawX = canScale ? drawX / widthFactor : drawX;
        lines.forEach((line, idx) => ctx.fillText(line, scaledDrawX, baselineY + idx * lineHeightPx));
        if (canScale) ctx.restore();

        const texture = new THREE.CanvasTexture(canvas);
        texture.generateMipmaps = false;
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;

        const mesh = buildPlanarTextMesh({
          texture,
          cellW: canvasW,
          cellH: canvasH,
          padX,
          textWidthPx,
          baselineY,
          lineHeightPx,
          fontPx,
          lineCount,
          uvRect: null,
        }, prim, THREE, height);
        if (mesh) return mesh;
      }
    } catch {
      // Fallback to headless outline marker if canvas context fails
    }
  }

  return buildFallbackTextOutline(prim, height, THREE);
}
