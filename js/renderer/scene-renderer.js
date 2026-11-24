import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { exportSceneToGLB } from '../glb/exportSceneToGLB.js';
import { buildCadScene } from './cad-scene-builder.js';
import { applyHeatmap, clearHeatmap } from '../ui/heatmap.js';
import { appLogger } from '../debug/logger.js';
import { componentFromUserData } from '../../core/component-model.js';
import { capabilities } from '../capabilities/capability-registry.js';
import { SCALE as SCENE_SCALE } from '../../geometry/pipe-geometry.js';
import { CadGridBuilder } from './cad-grid-builder.js';
import { CadSnapOverlay } from './cad-snap-overlay.js';
import { buildHudPreviewObject } from './hud-preview-builder.js';

const PAN_MOUSE = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
const ROTATE_MOUSE = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
const PRESET_ALIASES = { ne: 'iso-ne', nw: 'iso-nw', se: 'iso-se', sw: 'iso-sw', t: 'plan', top: 'plan', f: 'front', r: 'right', l: 'left', b: 'back' };
const resolvePreset = (p) => PRESET_ALIASES[String(p || '').trim().toLowerCase()] || String(p || '').trim().toLowerCase();

export class SceneRenderer {
  constructor(container) {
    this._container = container;
    this._renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this._renderer.setClearColor(0x0f172a);
    this._container.appendChild(this._renderer.domElement);
    this._css2dRenderer = new CSS2DRenderer();
    Object.assign(this._css2dRenderer.domElement.style, { position: 'absolute', top: '0px', pointerEvents: 'none' });
    this._container.appendChild(this._css2dRenderer.domElement);

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    const aspect = width / height;
    const frustumSize = 1000;
    this._orthoCamera = new THREE.OrthographicCamera((frustumSize * aspect) / -2, (frustumSize * aspect) / 2, frustumSize / 2, frustumSize / -2, -10000, 100000);
    this._orthoCamera.position.set(1, 1, 1);
    this._perspectiveCamera = new THREE.PerspectiveCamera(45, aspect, 0.01, 100000);
    this._perspectiveCamera.position.set(1, 1, 1);
    this._camera = this._orthoCamera;
    this._orthoRadius = frustumSize / 2;

    this._controls = new OrbitControls(this._camera, this._renderer.domElement);
    Object.assign(this._controls, { enablePan: true, enableZoom: true, enableDamping: true, dampingFactor: 0.08, zoomToCursor: true, mouseButtons: PAN_MOUSE });
    this._scene = new THREE.Scene();
    this._scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.5);
    dirLight.position.set(1, 1, 1);
    this._scene.add(dirLight);

    this._meshGroup = new THREE.Group();
    this._labelGroup = new THREE.Group();
    this._symbolGroup = new THREE.Group();
    this._previewGroup = new THREE.Group();
    this._previewGroup.renderOrder = 999;
    this._grid = new CadGridBuilder(THREE);
    this._snapOverlay = new CadSnapOverlay(THREE);
    this._scene.add(this._meshGroup, this._labelGroup, this._symbolGroup, this._previewGroup, this._grid.group, this._snapOverlay.group);
    this._compIndex = new Map();
    this._meshIndex = new Map();
    this._highlighted = null;
    this._highlightedOriginalColor = null;
    this._theme = 'NavisDark';
    this._lineDiagram = false;
    this._visualProfile = 'draft2d';
    this._lastComponents = null;
    this._lastDomain = null;
    this._animId = null;
    this._isCadMode = false;
    this._lastCadModel = null;
    this.onResize();
    this._animate();
  }

  _disposeObjectTree(root) {
    root?.traverse?.((node) => {
      node.element?.remove?.();
      node.geometry?.dispose?.();
      if (Array.isArray(node.material)) node.material.forEach((material) => material?.dispose?.());
      else node.material?.dispose?.();
    });
  }

  _addComponentToScene(comp, domain) {
    const mesh = domain.buildMesh(comp, this._theme, { lineDiagram: this._lineDiagram, visualProfile: this._visualProfile });
    const symbol = domain.buildSymbol(comp);
    const label = domain.buildLabel(comp);
    if (mesh) {
      this._meshGroup.add(mesh);
      this._meshIndex.set(mesh.uuid, comp);
      this._compIndex.set(comp.id, comp);
    }
    if (symbol) {
      this._symbolGroup.add(symbol);
      this._meshIndex.set(symbol.uuid, comp);
    }
    if (label) this._labelGroup.add(label);
  }

  addComponent(comp, domain, autoFit = true) {
    if (!comp || !domain) return;
    try {
      this._addComponentToScene(comp, domain);
      if (autoFit) this.fitAll();
    } catch (err) {
      appLogger.error('SCENE_RENDER_FAIL', { compId: comp.id, message: err.message });
    }
  }

  addComponents(components, domain, autoFit = true) {
    for (const comp of components || []) {
      if (!comp) continue;
      try { this._addComponentToScene(comp, domain); }
      catch (err) { appLogger.error('SCENE_RENDER_FAIL', { compId: comp.id, message: err.message }); }
    }
    if (autoFit) this.fitAll();
  }

  _objectTreeHasComponent(root, compId) {
    let found = false;
    root?.traverse?.((node) => {
      if (node.userData?.compId === compId || node.userData?.id === compId) found = true;
    });
    return found;
  }

  removeComponentById(compId) {
    if (!compId) return 0;
    let removed = 0;
    for (const group of [this._meshGroup, this._symbolGroup, this._labelGroup, this._previewGroup]) {
      for (const child of [...(group?.children || [])]) {
        if (!this._objectTreeHasComponent(child, compId)) continue;
        group.remove(child);
        this._disposeObjectTree(child);
        removed += 1;
      }
    }
    this._compIndex.delete(compId);
    for (const [uuid, comp] of [...this._meshIndex.entries()]) if (comp?.id === compId) this._meshIndex.delete(uuid);
    if (this._highlighted && this._objectTreeHasComponent(this._highlighted, compId)) this.highlight(null);
    return removed;
  }

  replaceComponent(comp, domain, autoFit = false) {
    if (!comp?.id || !domain) return false;
    this.removeComponentById(comp.id);
    this.addComponent(comp, domain, false);
    if (autoFit) this.fitAll();
    return true;
  }

  reconcileComponents(diff = {}, domain, options = {}) {
    if (!domain) return { added: 0, updated: 0, removed: 0, changed: false };
    const removedIds = diff.removedIds || [];
    const updated = diff.updated || [];
    const added = diff.added || [];
    let removed = 0, updatedCount = 0, addedCount = 0;
    for (const compId of removedIds) removed += this.removeComponentById(compId);
    for (const comp of updated) if (this.replaceComponent(comp, domain, false)) updatedCount += 1;
    for (const comp of added) if (comp) { this.addComponent(comp, domain, false); addedCount += 1; }
    if (Array.isArray(options.allComponents)) {
      this._lastComponents = options.allComponents;
      this._lastDomain = domain;
    }
    const changed = removed > 0 || updatedCount > 0 || addedCount > 0;
    if (changed && options.autoFit) this.fitAll();
    return { added: addedCount, updated: updatedCount, removed, changed };
  }

  loadComponents(components, domain, autoFit = true) {
    this._isCadMode = false;
    this._lastCadModel = null;
    this._lastComponents = components;
    this._lastDomain = domain;
    this.clear();
    this.addComponents(components, domain, autoFit);
  }

  _setActiveCamera(camera) {
    if (!camera || camera === this._camera) return;
    const prev = this._camera;
    const prevPos = prev.position.clone();
    const prevQuat = prev.quaternion.clone();
    const prevTarget = this._controls.target.clone();
    this._camera = camera;
    this._camera.position.copy(prevPos);
    this._camera.quaternion.copy(prevQuat);
    this._controls.object = this._camera;
    this._controls.target.copy(prevTarget);
    this._controls.update();
  }

  _applyControlsForProfile(profileName) {
    this._controls.enableRotate = profileName === '3d';
    this._controls.mouseButtons = profileName === '3d' ? ROTATE_MOUSE : PAN_MOUSE;
    this._controls.screenSpacePanning = profileName !== '3d';
  }

  _applyCameraForProfile(profileName) {
    this._setActiveCamera(profileName === '3d' ? this._perspectiveCamera : this._orthoCamera);
    this.onResize();
  }

  setLineDiagramMode(flag) {
    this.applyVisualProfile(Boolean(flag) ? 'stick' : (this._visualProfile === '3d' ? '3d' : 'draft2d'));
  }

  applyVisualProfile(profileName) {
    const next = profileName === '3d' ? '3d' : (profileName === 'stick' ? 'stick' : 'draft2d');
    this._visualProfile = next;
    this._lineDiagram = next === 'stick';
    this._applyCameraForProfile(next);
    this._applyControlsForProfile(next);
    if (this._lastComponents && this._lastDomain) {
      this.loadComponents(this._lastComponents, this._lastDomain);
      if (next !== '3d') this.setView('front');
      return;
    }
    this.fitAll();
    if (next !== '3d') this.setView('front');
  }

  async loadGLB(url) {
    this._isCadMode = false;
    return new Promise((resolve, reject) => {
      new GLTFLoader().load(url, (gltf) => {
        this.clear();
        this._lastComponents = null;
        this._lastDomain = null;
        gltf.scene.traverse((node) => {
          if (node.isMesh && node.userData && node.userData.compId) {
            const comp = componentFromUserData(node.userData);
            this._meshIndex.set(node.uuid, comp);
            this._compIndex.set(comp.id, comp);
          }
        });
        this._meshGroup.add(gltf.scene);
        this.fitAll();
        resolve();
      }, undefined, (error) => {
        appLogger.error('GLB_LOAD_FAIL', { message: error.message });
        reject(error);
      });
    });
  }

  renderCadModel(renderModel, options = {}) {
    this.clear();
    this._isCadMode = true;
    this._lastCadModel = renderModel;
    this._lastComponents = null;
    this._lastDomain = null;
    const cadGroup = buildCadScene(renderModel, THREE, { ...options, theme: this._theme });
    this._meshGroup.add(cadGroup);
    cadGroup.traverse((node) => {
      if (node.userData && (node.userData.compId || node.userData.sourceEntityId)) {
        const id = node.userData.sourceEntityId || node.userData.compId;
        this._meshIndex.set(node.uuid, node.userData);
        this._compIndex.set(id, node.userData);
      }
    });
    if (options.autoFit !== false) {
      const box = this._sceneBoundsBox();
      if (box) this.fitBox(box, 0.04);
      else this.fitAll();
    }
    this.updateGrid();
    return cadGroup;
  }

  clear() {
    [this._meshGroup, this._labelGroup, this._symbolGroup, this._previewGroup].forEach((group) => {
      while (group.children.length > 0) {
        const child = group.children[0];
        group.remove(child);
        this._disposeObjectTree(child);
      }
    });
    this._compIndex.clear();
    this._meshIndex.clear();
    this.highlight(null);
  }

  setHeatmap(field, components) {
    if (field === 'none') clearHeatmap(this._scene);
    else applyHeatmap(this._scene, field, components);
  }

  setTheme(theme) {
    const normalizedTheme = theme === 'DrawLight' ? 'DraftLight' : (theme === 'DrawDark' ? 'DraftDark' : theme);
    this._theme = normalizedTheme;
    const clearColors = { DraftLight: 0xe2e8f0, Blueprint: 0x1e3a8a, MonochromeTechnical: 0x171717, HighContrastReview: 0x000000 };
    this._renderer.setClearColor(clearColors[normalizedTheme] || 0x0f172a);
    if (this._isCadMode && this._lastCadModel) {
      this.renderCadModel(this._lastCadModel, { autoFit: false });
    } else if (this._lastComponents && this._lastDomain) {
      this.loadComponents(this._lastComponents, this._lastDomain, false);
    }
  }

  setLabelsVisible(visible) { this._labelGroup.visible = visible; }

  _syncOrthoFrustum(radius) {
    const width = Math.max(this._container.clientWidth, 1);
    const height = Math.max(this._container.clientHeight, 1);
    const aspect = width / height;
    const r = Math.max(radius, 0.001);
    this._orthoRadius = r;
    this._orthoCamera.left = -r * aspect;
    this._orthoCamera.right = r * aspect;
    this._orthoCamera.top = r;
    this._orthoCamera.bottom = -r;
    this._orthoCamera.updateProjectionMatrix();
  }

  _perspectiveFitDistance(radius) {
    const r = Math.max(radius, 0.001);
    const aspect = Math.max(this._container.clientWidth, 1) / Math.max(this._container.clientHeight, 1);
    const vFov = THREE.MathUtils.degToRad(this._perspectiveCamera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    return Math.max(r / Math.sin(vFov / 2), r / Math.sin(hFov / 2)) * 1.15;
  }

  _sceneBoundsSphere() {
    if (this._meshGroup.children.length === 0 && this._symbolGroup.children.length === 0) return null;
    const box = new THREE.Box3();
    if (this._meshGroup.children.length > 0) box.expandByObject(this._meshGroup);
    if (this._symbolGroup.children.length > 0) box.expandByObject(this._symbolGroup);
    if (box.isEmpty()) return null;
    const sphere = new THREE.Sphere();
    box.getBoundingSphere(sphere);
    return sphere;
  }

  _fitCameraToSphere(sphere, preset = null) {
    const r = Math.max(sphere.radius || 1, 0.001);
    if (this._camera === this._orthoCamera) this._syncOrthoFrustum(r * (preset ? 1.05 : 1.1));
    const dist = this._camera === this._perspectiveCamera ? this._perspectiveFitDistance(r) : (r * 2.2);
    const dir = new THREE.Vector3(0, 0, 1);
    const pKey = preset ? resolvePreset(preset) : null;
    if (pKey) {
      const dirs = this._isCadMode
        ? { 'iso-ne': [1, 1, 1], 'iso-nw': [-1, 1, 1], 'iso-se': [1, -1, 1], 'iso-sw': [-1, -1, 1], plan: [0, 0, 1], front: [0, 0, 1], right: [1, 0, 0], left: [-1, 0, 0], back: [0, 0, -1] }
        : { 'iso-ne': [1, 1, 1], 'iso-nw': [-1, 1, 1], 'iso-se': [1, 1, -1], 'iso-sw': [-1, 1, -1], plan: [0, 1, 0], front: [0, 0, 1], right: [1, 0, 0], left: [-1, 0, 0], back: [0, 0, -1] };
      dir.set(...(dirs[pKey] || (this._isCadMode ? dirs.plan : dirs.front)));
    } else if (this._visualProfile === '3d') dir.set(1, 1, 1);
    const upVector = (!this._isCadMode && pKey === 'plan') ? [0, 0, -1] : [0, 1, 0];
    this._camera.up.set(...upVector);
    this._controls.object.up.set(...upVector);
    this._camera.position.copy(sphere.center).add(dir.normalize().multiplyScalar(dist));
    this._camera.lookAt(sphere.center);
    if (this._camera === this._perspectiveCamera) {
      this._perspectiveCamera.near = Math.max(0.01, dist - r * 6);
      this._perspectiveCamera.far = Math.max(1000, dist + r * 10);
      this._perspectiveCamera.updateProjectionMatrix();
    }
    this._controls.target.copy(sphere.center);
    this._controls.update();
    this.updateGrid();
  }

  setView(preset) {
    const sphere = this._sceneBoundsSphere() || new THREE.Sphere(new THREE.Vector3(0, 0, 0), 500);
    this._fitCameraToSphere(sphere, preset);
  }

  _sceneBoundsBox() {
    if (this._meshGroup.children.length === 0 && this._symbolGroup.children.length === 0) return null;
    const box = new THREE.Box3();
    if (this._meshGroup.children.length > 0) box.expandByObject(this._meshGroup);
    if (this._symbolGroup.children.length > 0) box.expandByObject(this._symbolGroup);
    if (box.isEmpty()) return null;
    return box;
  }

  fitBox(box, marginRatio = 0.04) {
    if (!box || box.isEmpty?.()) return;
    const center = new THREE.Vector3();
    box.getCenter(center);
    const size = new THREE.Vector3();
    box.getSize(size);

    const width = Math.max(this._container.clientWidth, 1);
    const height = Math.max(this._container.clientHeight, 1);
    const aspect = width / height;

    const boxW = Math.max(size.x, 0.001);
    const boxH = Math.max(size.y, 0.001);
    const boxAspect = boxW / boxH;

    let orthoRadius;
    if (aspect >= boxAspect) {
      orthoRadius = (boxH / 2) * (1 + marginRatio);
    } else {
      orthoRadius = ((boxW / aspect) / 2) * (1 + marginRatio);
    }

    this._orthoRadius = orthoRadius;
    this._orthoCamera.left = -orthoRadius * aspect;
    this._orthoCamera.right = orthoRadius * aspect;
    this._orthoCamera.top = orthoRadius;
    this._orthoCamera.bottom = -orthoRadius;
    this._orthoCamera.updateProjectionMatrix();

    const dist = Math.max(orthoRadius * 2, 500);
    if (this._isCadMode) this._camera.up.set(0, 1, 0);
    this._camera.position.set(center.x, center.y, center.z + dist);
    this._camera.lookAt(center);
    this._controls.target.copy(center);
    this._controls.update();
    this.updateGrid();
  }

  fitAll() {
    if (this._camera === this._orthoCamera) {
      const box = this._sceneBoundsBox();
      if (box) {
        this.fitBox(box, 0.04);
        return;
      }
    }
    const sphere = this._sceneBoundsSphere() || new THREE.Sphere(new THREE.Vector3(0, 0, 0), 500);
    this._fitCameraToSphere(sphere);
    this.updateGrid();
  }

  pick(ndcX, ndcY) {
    const raycaster = new THREE.Raycaster();
    const pixelSize = this._camera?.isOrthographicCamera
      ? ((this._camera.top - this._camera.bottom) / Math.max(this._container?.clientHeight || 600, 1))
      : 1;
    raycaster.params.Line.threshold = Math.max(0.05, Math.abs(pixelSize) * 8);
    raycaster.setFromCamera({ x: ndcX, y: ndcY }, this._camera);
    const intersects = raycaster.intersectObjects([...this._meshGroup.children, ...this._symbolGroup.children], true);
    if (intersects.length > 0) {
      let node = intersects[0].object;
      while (node) {
        if (node.userData && (node.userData.compId || node.userData.sourceEntityId)) {
          const comp = this._meshIndex.get(node.uuid)
            || this._compIndex.get(node.userData.compId)
            || this._compIndex.get(node.userData.sourceEntityId)
            || node.userData;
          if (comp) return { comp, mesh: node };
        }
        node = node.parent;
      }
    }
    return null;
  }

  pickPlane(ndcX, ndcY, planeCoord = 0) {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera({ x: ndcX, y: ndcY }, this._camera);
    const hit = new THREE.Vector3();

    if (this._isCadMode) {
      const cadPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -Number(planeCoord || 0));
      const denom = raycaster.ray.direction.dot(cadPlane.normal);
      if (Math.abs(denom) < 1e-4) return null;
      if (!raycaster.ray.intersectPlane(cadPlane, hit)) return null;
      if (!Number.isFinite(hit.x) || !Number.isFinite(hit.y) || Math.abs(hit.x) > 1e7 || Math.abs(hit.y) > 1e7) return null;
      return { x: hit.x, y: hit.y, z: Number.isFinite(hit.z) ? hit.z : 0 };
    }

    const camDir = new THREE.Vector3();
    this._camera.getWorldDirection(camDir);

    let planeNormal = new THREE.Vector3(0, 1, 0);
    const planeDist = -Number(planeCoord || 0) * SCENE_SCALE;

    if (Math.abs(camDir.z) > 0.7) {
      planeNormal.set(0, 0, 1);
    } else if (Math.abs(camDir.y) > 0.7) {
      planeNormal.set(0, 1, 0);
    } else if (Math.abs(camDir.x) > 0.7) {
      planeNormal.set(1, 0, 0);
    }

    const denom = raycaster.ray.direction.dot(planeNormal);
    if (Math.abs(denom) < 1e-4) {
      planeNormal.copy(camDir).negate();
    }

    const plane = new THREE.Plane(planeNormal, planeDist);
    if (!raycaster.ray.intersectPlane(plane, hit)) return null;
    if (!Number.isFinite(hit.x) || !Number.isFinite(hit.y) || !Number.isFinite(hit.z)) return null;
    if (Math.abs(hit.x) > 1e8 || Math.abs(hit.y) > 1e8 || Math.abs(hit.z) > 1e8) return null;

    return { x: hit.z / SCENE_SCALE, y: hit.x / SCENE_SCALE, z: hit.y / SCENE_SCALE };
  }

  highlight(mesh) {
    if (this._highlighted && this._highlighted !== mesh) {
      if (this._highlightOriginalMaterial && this._highlighted) {
        this._highlighted.material = this._highlightOriginalMaterial;
        this._highlightOriginalMaterial = null;
      } else if (this._highlightedOriginalColor?.material?.emissive && this._highlightedOriginalColor?.color) {
        this._highlightedOriginalColor.material.emissive.copy(this._highlightedOriginalColor.color);
      }
      this._highlighted = null;
      this._highlightedOriginalColor = null;
    }
    if (mesh && mesh !== this._highlighted) {
      this._highlighted = mesh;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const emissive = materials.find((m) => m?.emissive && typeof m.emissive.clone === 'function');
      if (emissive) {
        this._highlightedOriginalColor = { mode: 'emissive', material: emissive, color: emissive.emissive.clone() };
        emissive.emissive.setHex(0x223344);
      } else {
        const color = materials.find((m) => m?.color && typeof m.color.clone === 'function');
        if (color) {
          this._highlightOriginalMaterial = mesh.material;
          mesh.material = color.clone();
          mesh.material.color.setHex(0xf59e0b);
        } else this._highlightedOriginalColor = null;
      }
    }
  }

  async exportGLB() {
    try {
      const blob = await exportSceneToGLB(this._scene);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'scene.glb';
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) { appLogger.error('GLB_EXPORT_FAIL', { message: err.message }); }
  }

  onResize() {
    const w = this._container.clientWidth, h = this._container.clientHeight;
    if (w === 0 || h === 0) return;
    this._renderer.setSize(w, h);
    this._css2dRenderer.setSize(w, h);
    const aspect = w / h;
    this._perspectiveCamera.aspect = aspect;
    this._perspectiveCamera.updateProjectionMatrix();
    const radius = Math.max(this._orthoRadius || ((this._orthoCamera.top - this._orthoCamera.bottom) / 2 || 1), 0.001);
    this._orthoCamera.left = -radius * aspect;
    this._orthoCamera.right = radius * aspect;
    this._orthoCamera.top = radius;
    this._orthoCamera.bottom = -radius;
    this._orthoCamera.updateProjectionMatrix();
  }

  dispose() {
    if (this._animId) cancelAnimationFrame(this._animId);
    this._controls.dispose();
    this._renderer.dispose();
    this._renderer.domElement.parentNode?.removeChild(this._renderer.domElement);
    this._css2dRenderer.domElement.parentNode?.removeChild(this._css2dRenderer.domElement);
    this._grid?.destroy?.();
    this._snapOverlay?.destroy?.();
    this.clear();
  }

  setSnapGlyph(candidate) { this._snapOverlay.setSnapGlyph(candidate, this._camera, this._container.clientHeight, this._isCadMode); }
  clearSnapGlyph() { this._snapOverlay.clear(); }
  updateGrid() { const box = this._sceneBoundsBox(); if (box) this._grid.update(box, this._theme, this._isCadMode); }
  setGridVisible(visible) { this._grid.setVisible(visible); }
  getLastCadModel() { return this._lastCadModel; }
  getThree() { return THREE; }
  addOverlayGroup(group) { if (group && group.isObject3D) this._scene.add(group); }
  removeOverlayGroup(group) { if (group && group.isObject3D) this._scene.remove(group); }

  updateHudPreview(hudState) {
    while (this._previewGroup.children.length > 0) {
      const child = this._previewGroup.children[0];
      this._previewGroup.remove(child);
      child.geometry?.dispose?.();
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose?.());
      else child.material?.dispose?.();
    }
    const preview = buildHudPreviewObject(hudState, THREE, this._isCadMode);
    if (preview) this._previewGroup.add(preview);
  }

  _animate() {
    this._animId = requestAnimationFrame(() => this._animate());
    this._controls.update();
    if (typeof window !== 'undefined' && window.__hudApi) this.updateHudPreview(window.__hudApi.getState());
    this._renderer.render(this._scene, this._camera);
    this._css2dRenderer.render(this._scene, this._camera);
  }
}

if (typeof window !== 'undefined' && window.__GLB_PCF_DEV__) {
  import('./scene-self-check.js').then(({ runSceneRendererSelfCheck }) => {
    runSceneRendererSelfCheck(SceneRenderer, capabilities);
  });
}
