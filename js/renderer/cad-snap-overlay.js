/**
 * js/renderer/cad-snap-overlay.js
 * High-visibility CAD Object Snap (O-Snap) marker glyph overlay for Three.js.
 * Renders standard CAD glyphs (Square, Triangle, Circle, Cross, Right-angle) with depthTest: false.
 */

const SNAP_COLOR = 0x22c55e; // Emerald green (AutoCAD standard snap marker)

function createSquareGeom(s, THREE) {
  const pts = [
    new THREE.Vector3(-s, -s, 0),
    new THREE.Vector3(s, -s, 0),
    new THREE.Vector3(s, s, 0),
    new THREE.Vector3(-s, s, 0),
    new THREE.Vector3(-s, -s, 0),
  ];
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createTriangleGeom(s, THREE) {
  const h = s * 1.5;
  const pts = [
    new THREE.Vector3(-s, -h / 2, 0),
    new THREE.Vector3(s, -h / 2, 0),
    new THREE.Vector3(0, h / 2, 0),
    new THREE.Vector3(-s, -h / 2, 0),
  ];
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createCircleGeom(s, THREE) {
  const pts = [];
  const segs = 16;
  for (let i = 0; i <= segs; i++) {
    const theta = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(theta) * s, Math.sin(theta) * s, 0));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createCrossGeom(s, THREE) {
  const pts = [
    new THREE.Vector3(-s, -s, 0), new THREE.Vector3(s, s, 0),
    new THREE.Vector3(-s, s, 0), new THREE.Vector3(s, -s, 0),
  ];
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createPerpGeom(s, THREE) {
  const pts = [
    new THREE.Vector3(-s, s, 0), new THREE.Vector3(-s, -s, 0),
    new THREE.Vector3(-s, -s, 0), new THREE.Vector3(s, -s, 0),
    new THREE.Vector3(-s, 0, 0), new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -s, 0),
  ];
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createDiamondGeom(s, THREE) {
  const pts = [
    new THREE.Vector3(0, -s * 1.2, 0),
    new THREE.Vector3(s * 1.2, 0, 0),
    new THREE.Vector3(0, s * 1.2, 0),
    new THREE.Vector3(-s * 1.2, 0, 0),
    new THREE.Vector3(0, -s * 1.2, 0),
  ];
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createHourglassGeom(s, THREE) {
  const pts = [
    new THREE.Vector3(-s, s, 0), new THREE.Vector3(s, s, 0),
    new THREE.Vector3(s, s, 0), new THREE.Vector3(-s, -s, 0),
    new THREE.Vector3(-s, -s, 0), new THREE.Vector3(s, -s, 0),
    new THREE.Vector3(s, -s, 0), new THREE.Vector3(-s, s, 0),
  ];
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createOrthoGeom(s, THREE) {
  const pts = [
    new THREE.Vector3(-s * 1.1, 0, 0), new THREE.Vector3(s * 1.1, 0, 0),
    new THREE.Vector3(0, -s * 1.1, 0), new THREE.Vector3(0, s * 1.1, 0),
    new THREE.Vector3(0, s * 0.55, 0), new THREE.Vector3(s * 0.55, s * 0.55, 0),
    new THREE.Vector3(s * 0.55, s * 0.55, 0), new THREE.Vector3(s * 0.55, 0, 0),
  ];
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createPolarGeom(s, THREE) {
  const d = s * 0.85;
  const pts = [
    new THREE.Vector3(-d, -d, 0), new THREE.Vector3(d, d, 0),
    new THREE.Vector3(-d, d, 0), new THREE.Vector3(d, -d, 0),
    new THREE.Vector3(-s * 1.15, 0, 0), new THREE.Vector3(s * 1.15, 0, 0),
  ];
  return new THREE.BufferGeometry().setFromPoints(pts);
}

export class CadSnapOverlay {
  constructor(THREE = globalThis.THREE) {
    this.THREE = THREE;
    this.group = THREE ? new THREE.Group() : { name: 'CadSnapMarkerGroup', children: [], add(c) { this.children.push(c); }, remove(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); }, clear() { this.children = []; } };
    if (this.group) {
      this.group.name = 'CadSnapMarkerGroup';
      this.group.renderOrder = 1000;
    }

    this._material = THREE ? new THREE.LineBasicMaterial({
      color: SNAP_COLOR,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0.95,
      linewidth: 2,
    }) : null;

    this._geometries = THREE ? {
      END: createSquareGeom(1, THREE),
      MID: createTriangleGeom(1, THREE),
      CEN: createCircleGeom(1, THREE),
      INT: createCrossGeom(1, THREE),
      PERP: createPerpGeom(1, THREE),
      QUAD: createDiamondGeom(1, THREE),
      NEA: createHourglassGeom(1, THREE),
      ORTHO: createOrthoGeom(1, THREE),
      POLAR: createPolarGeom(1, THREE),
    } : {};

    this._markerMesh = null;
    this._currentMode = null;
  }

  setSnapGlyph(candidate, camera, viewportHeight = 800, isCadMode = true) {
    if (!candidate || !candidate.point || !candidate.mode) {
      this.clear();
      return;
    }

    const THREE = this.THREE || globalThis.THREE;
    if (!THREE) return;

    const mode = String(candidate.mode).toUpperCase();
    const geom = this._geometries[mode] || this._geometries.END;

    if (!this._markerMesh || this._currentMode !== mode) {
      if (this._markerMesh) this.group.remove(this._markerMesh);
      const isSegments = mode === 'INT' || mode === 'PERP' || mode === 'NEA' || mode === 'ORTHO' || mode === 'POLAR';
      this._markerMesh = isSegments
        ? new THREE.LineSegments(geom, this._material)
        : new THREE.Line(geom, this._material);
      this._markerMesh.renderOrder = 1000;
      this.group.add(this._markerMesh);
      this._currentMode = mode;
    }

    // Scale to maintain constant screen size (~14px)
    let markerScale = 14;
    if (camera && camera.isOrthographicCamera) {
      const frustumHeight = (camera.top - camera.bottom) / (camera.zoom || 1);
      markerScale = (frustumHeight / Math.max(viewportHeight, 1)) * 14;
    } else if (camera && camera.isPerspectiveCamera) {
      markerScale = 0.05;
    }

    this._markerMesh.scale.set(markerScale, markerScale, markerScale);

    const pt = candidate.point;
    if (isCadMode) {
      this._markerMesh.position.set(pt.x, pt.y, (pt.z || 0) + 0.5);
    } else {
      const s = 0.001;
      this._markerMesh.position.set(pt.y * s, (pt.z || 0) * s, pt.x * s);
    }
    this._markerMesh.visible = true;
  }

  clear() {
    if (this._markerMesh) {
      this._markerMesh.visible = false;
    }
  }

  destroy() {
    this.clear();
    if (this._markerMesh) {
      this.group.remove(this._markerMesh);
      this._markerMesh = null;
    }
    for (const geom of Object.values(this._geometries)) {
      geom?.dispose?.();
    }
    this._material?.dispose?.();
    this.group.clear();
  }
}
