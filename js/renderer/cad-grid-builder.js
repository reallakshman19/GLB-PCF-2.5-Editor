/**
 * js/renderer/cad-grid-builder.js
 * Adaptive visual CAD grid builder for 2.5D and 3D drafting planes.
 * Generates dynamic major/minor grid lines based on view extents and active theme.
 */

const THEME_GRID_COLORS = {
  NavisDark: { minor: 0x1e293b, major: 0x334155, opacity: 0.6 },
  DraftDark: { minor: 0x1e293b, major: 0x334155, opacity: 0.6 },
  DraftLight: { minor: 0xe2e8f0, major: 0xcbd5e1, opacity: 0.8 },
  Blueprint: { minor: 0x1e3a8a, major: 0x3b82f6, opacity: 0.5 },
  MonochromeTechnical: { minor: 0x27272a, major: 0x3f3f46, opacity: 0.7 },
  HighContrastReview: { minor: 0x334155, major: 0x64748b, opacity: 0.8 },
};

function calculateDecadeStep(span) {
  if (!Number.isFinite(span) || span <= 0) return 1000;
  const raw = span / 15;
  const power = Math.floor(Math.log10(raw));
  const base = Math.pow(10, power);
  const factor = raw / base;
  if (factor < 2) return base;
  if (factor < 5) return base * 2;
  return base * 5;
}

export class CadGridBuilder {
  constructor(THREE = globalThis.THREE) {
    this.THREE = THREE;
    this.group = THREE ? new THREE.Group() : { name: 'CadAdaptiveGrid', children: [], add(c) { this.children.push(c); }, remove(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); }, clear() { this.children = []; } };
    if (this.group) {
      this.group.name = 'CadAdaptiveGrid';
      this.group.renderOrder = -1;
    }

    this._minorMesh = null;
    this._majorMesh = null;
    this._lastStep = 0;
    this._lastBoundsKey = '';
    this._lastTheme = '';
    this._visible = true;
  }

  setVisible(visible) {
    this._visible = Boolean(visible);
    this.group.visible = this._visible;
  }

  isVisible() {
    return this._visible;
  }

  update(bounds, theme = 'NavisDark', isCadMode = true) {
    if (!this._visible || !bounds) return;
    const THREE = this.THREE || globalThis.THREE;
    if (!THREE) return;

    const minX = bounds.minX ?? bounds.min?.x ?? -5000;
    const maxX = bounds.maxX ?? bounds.max?.x ?? 5000;
    const minY = bounds.minY ?? bounds.min?.y ?? -5000;
    const maxY = bounds.maxY ?? bounds.max?.y ?? 5000;

    const width = Math.max(maxX - minX, 100);
    const height = Math.max(maxY - minY, 100);
    const span = Math.max(width, height);
    const minorStep = Math.max(calculateDecadeStep(span), 10);
    const majorStep = minorStep * 5;

    const pad = span * 0.2;
    const x0 = Math.floor((minX - pad) / majorStep) * majorStep;
    const x1 = Math.ceil((maxX + pad) / majorStep) * majorStep;
    const y0 = Math.floor((minY - pad) / majorStep) * majorStep;
    const y1 = Math.ceil((maxY + pad) / majorStep) * majorStep;

    const boundsKey = `${x0}:${x1}:${y0}:${y1}:${minorStep}:${theme}:${isCadMode}`;
    if (boundsKey === this._lastBoundsKey) return;
    this._lastBoundsKey = boundsKey;

    this._disposeMeshes();

    const colors = THEME_GRID_COLORS[theme] || THEME_GRID_COLORS.NavisDark;
    const minorPts = [];
    const majorPts = [];
    // CAD vertices are stored relative to grid origin, retaining small line spacing at distant WCS origins.
    const origin = isCadMode ? new THREE.Vector3(x0,y0,0) : new THREE.Vector3();

    // Vertical grid lines (constant X)
    for (let x = x0; x <= x1; x += minorStep) {
      const isMajor = Math.abs(x % majorStep) < (minorStep * 0.1);
      const target = isMajor ? majorPts : minorPts;
      if (isCadMode) {
        target.push(new THREE.Vector3(x-x0, 0, 0), new THREE.Vector3(x-x0, y1-y0, 0));
      } else {
        const s = 0.001;
        target.push(new THREE.Vector3(y0 * s, 0, x * s), new THREE.Vector3(y1 * s, 0, x * s));
      }
    }

    // Horizontal grid lines (constant Y)
    for (let y = y0; y <= y1; y += minorStep) {
      const isMajor = Math.abs(y % majorStep) < (minorStep * 0.1);
      const target = isMajor ? majorPts : minorPts;
      if (isCadMode) {
        target.push(new THREE.Vector3(0, y-y0, 0), new THREE.Vector3(x1-x0, y-y0, 0));
      } else {
        const s = 0.001;
        target.push(new THREE.Vector3(y * s, 0, x0 * s), new THREE.Vector3(y * s, 0, x1 * s));
      }
    }

    if (minorPts.length > 0) {
      const minorGeom = new THREE.BufferGeometry().setFromPoints(minorPts);
      const minorMat = new THREE.LineBasicMaterial({
        color: colors.minor,
        transparent: true,
        opacity: colors.opacity,
        depthWrite: false,
      });
      this._minorMesh = new THREE.LineSegments(minorGeom, minorMat);
      this._minorMesh.position.copy(origin);this._minorMesh.renderOrder = -2;
      this.group.add(this._minorMesh);
    }

    if (majorPts.length > 0) {
      const majorGeom = new THREE.BufferGeometry().setFromPoints(majorPts);
      const majorMat = new THREE.LineBasicMaterial({
        color: colors.major,
        transparent: true,
        opacity: Math.min(colors.opacity * 1.5, 1.0),
        depthWrite: false,
      });
      this._majorMesh = new THREE.LineSegments(majorGeom, majorMat);
      this._majorMesh.position.copy(origin);this._majorMesh.renderOrder = -1;
      this.group.add(this._majorMesh);
    }
  }

  _disposeMeshes() {
    if (this._minorMesh) {
      this.group.remove(this._minorMesh);
      this._minorMesh.geometry?.dispose?.();
      this._minorMesh.material?.dispose?.();
      this._minorMesh = null;
    }
    if (this._majorMesh) {
      this.group.remove(this._majorMesh);
      this._majorMesh.geometry?.dispose?.();
      this._majorMesh.material?.dispose?.();
      this._majorMesh = null;
    }
  }

  destroy() {
    this._disposeMeshes();
    this.group.clear();
  }
}
