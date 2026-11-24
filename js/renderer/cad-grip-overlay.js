/**
 * js/renderer/cad-grip-overlay.js
 * High-visibility interactive CAD grip overlay for Three.js.
 * Renders screen-space invariant square handles (COLD blue, WARM amber, HOT red)
 * and dynamic rubber-band stretch preview lines with depthTest: false.
 */

const GRIP_COLORS = Object.freeze({
  COLD_FILL: 0x2563eb,    // AutoCAD Classic Grip Blue
  COLD_BORDER: 0x1d4ed8,
  WARM_FILL: 0xf59e0b,    // Amber hover highlight
  WARM_BORDER: 0xffffff,
  HOT_FILL: 0xef4444,     // Active Red
  HOT_BORDER: 0xffffff,
  RUBBERBAND: 0x38bdf8,   // Sky blue stretch guide
});

function createSquareOutlineGeom(halfSize, THREE) {
  const pts = [
    new THREE.Vector3(-halfSize, -halfSize, 0),
    new THREE.Vector3(halfSize, -halfSize, 0),
    new THREE.Vector3(halfSize, halfSize, 0),
    new THREE.Vector3(-halfSize, halfSize, 0),
    new THREE.Vector3(-halfSize, -halfSize, 0),
  ];
  return new THREE.BufferGeometry().setFromPoints(pts);
}

export class CadGripOverlay {
  constructor(THREE = globalThis.THREE) {
    this.THREE = THREE;
    this.group = THREE ? new THREE.Group() : {
      name: 'CadGripOverlayGroup',
      children: [],
      add(c) { this.children.push(c); },
      remove(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); },
      clear() { this.children = []; },
    };

    if (this.group) {
      this.group.name = 'CadGripOverlayGroup';
      this.group.renderOrder = 1010;
    }

    this._fillGeom = THREE ? new THREE.PlaneGeometry(1, 1) : null;
    this._borderGeom = THREE ? createSquareOutlineGeom(0.5, THREE) : null;

    this._materials = THREE ? {
      coldFill: new THREE.MeshBasicMaterial({ color: GRIP_COLORS.COLD_FILL, depthTest: false, depthWrite: false, transparent: true, opacity: 0.9 }),
      coldBorder: new THREE.LineBasicMaterial({ color: GRIP_COLORS.COLD_BORDER, depthTest: false, depthWrite: false, transparent: true }),
      warmFill: new THREE.MeshBasicMaterial({ color: GRIP_COLORS.WARM_FILL, depthTest: false, depthWrite: false, transparent: true, opacity: 0.95 }),
      warmBorder: new THREE.LineBasicMaterial({ color: GRIP_COLORS.WARM_BORDER, depthTest: false, depthWrite: false, transparent: true }),
      hotFill: new THREE.MeshBasicMaterial({ color: GRIP_COLORS.HOT_FILL, depthTest: false, depthWrite: false, transparent: true, opacity: 0.95 }),
      hotBorder: new THREE.LineBasicMaterial({ color: GRIP_COLORS.HOT_BORDER, depthTest: false, depthWrite: false, transparent: true }),
      rubberband: new THREE.LineBasicMaterial({ color: GRIP_COLORS.RUBBERBAND, depthTest: false, depthWrite: false, transparent: true, opacity: 0.85, linewidth: 2 }),
    } : {};

    this._meshPool = [];
    this._rubberbandMesh = null;
    this._activeGripCount = 0;
  }

  _acquireGripMesh() {
    const THREE = this.THREE || globalThis.THREE;
    if (!THREE) return null;

    if (this._meshPool.length > this._activeGripCount) {
      const item = this._meshPool[this._activeGripCount];
      item.group.visible = true;
      this._activeGripCount++;
      return item;
    }

    const itemGroup = new THREE.Group();
    itemGroup.name = `CadGrip_${this._meshPool.length}`;
    itemGroup.renderOrder = 1010;

    const fillMesh = new THREE.Mesh(this._fillGeom, this._materials.coldFill);
    fillMesh.renderOrder = 1010;

    const borderLine = new THREE.Line(this._borderGeom, this._materials.coldBorder);
    borderLine.renderOrder = 1011;

    itemGroup.add(fillMesh, borderLine);
    this.group.add(itemGroup);

    const item = { group: itemGroup, fillMesh, borderLine, gripId: null };
    this._meshPool.push(item);
    this._activeGripCount++;
    return item;
  }

  calculateGripScale(camera, viewportHeight = 800) {
    if (!camera) return 8;
    if (camera.isOrthographicCamera) {
      const frustumHeight = (camera.top - camera.bottom) / (camera.zoom || 1);
      return Math.max((frustumHeight / Math.max(viewportHeight, 1)) * 9, 0.001);
    }
    if (camera.isPerspectiveCamera) {
      return 0.035;
    }
    return 8;
  }

  setGrips(grips = [], camera = null, viewportHeight = 800, isCadMode = true) {
    const THREE = this.THREE || globalThis.THREE;
    if (!THREE) return;

    this._activeGripCount = 0;
    if (!Array.isArray(grips) || grips.length === 0) {
      this.clear();
      return;
    }

    const scale = this.calculateGripScale(camera, viewportHeight);

    for (const grip of grips) {
      if (!grip || !grip.point) continue;
      const item = this._acquireGripMesh();
      if (!item) continue;

      item.gripId = grip.id;
      const state = String(grip.state || 'COLD').toUpperCase();

      if (state === 'HOT') {
        item.fillMesh.material = this._materials.hotFill;
        item.borderLine.material = this._materials.hotBorder;
      } else if (state === 'WARM') {
        item.fillMesh.material = this._materials.warmFill;
        item.borderLine.material = this._materials.warmBorder;
      } else {
        item.fillMesh.material = this._materials.coldFill;
        item.borderLine.material = this._materials.coldBorder;
      }

      const pt = grip.point;
      const zOffset = isCadMode ? 0.6 : 0.0006;
      item.group.position.set(pt.x, pt.y, (pt.z || 0) + zOffset);
      item.group.scale.set(scale, scale, 1);
      item.group.visible = true;
    }

    for (let i = this._activeGripCount; i < this._meshPool.length; i++) {
      this._meshPool[i].group.visible = false;
    }
  }

  setPreviewStretch(basePoint, currentPoint) {
    const THREE = this.THREE || globalThis.THREE;
    if (!THREE || !basePoint || !currentPoint) {
      this.clearPreviewStretch();
      return;
    }

    const pts = [
      new THREE.Vector3(basePoint.x, basePoint.y, (basePoint.z || 0) + 0.5),
      new THREE.Vector3(currentPoint.x, currentPoint.y, (currentPoint.z || 0) + 0.5),
    ];

    if (!this._rubberbandMesh) {
      const geom = new THREE.BufferGeometry().setFromPoints(pts);
      this._rubberbandMesh = new THREE.Line(geom, this._materials.rubberband);
      this._rubberbandMesh.name = 'CadGripRubberband';
      this._rubberbandMesh.renderOrder = 1009;
      this.group.add(this._rubberbandMesh);
    } else {
      this._rubberbandMesh.geometry.setFromPoints(pts);
      this._rubberbandMesh.visible = true;
    }
  }

  clearPreviewStretch() {
    if (this._rubberbandMesh) {
      this._rubberbandMesh.visible = false;
    }
  }

  clear() {
    for (const item of this._meshPool) {
      item.group.visible = false;
      item.gripId = null;
    }
    this._activeGripCount = 0;
    this.clearPreviewStretch();
  }

  destroy() {
    this.clear();
    for (const item of this._meshPool) {
      this.group.remove(item.group);
      item.fillMesh.geometry?.dispose?.();
    }
    this._meshPool = [];
    if (this._rubberbandMesh) {
      this.group.remove(this._rubberbandMesh);
      this._rubberbandMesh.geometry?.dispose?.();
      this._rubberbandMesh = null;
    }
    this._fillGeom?.dispose?.();
    this._borderGeom?.dispose?.();
    Object.values(this._materials).forEach((m) => m?.dispose?.());
  }
}
