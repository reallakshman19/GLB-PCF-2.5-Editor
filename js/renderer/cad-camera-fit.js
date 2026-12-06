/**
 * js/renderer/cad-camera-fit.js
 *
 * Extracted bounding-box & ortho-frustum fit helpers for SceneRenderer.
 */

export function computeSceneBoundsBox(THREE, meshGroup, symbolGroup) {
  if (meshGroup.children.length === 0 && symbolGroup.children.length === 0) return null;
  const box = new THREE.Box3();
  if (meshGroup.children.length > 0) box.expandByObject(meshGroup);
  if (symbolGroup.children.length > 0) box.expandByObject(symbolGroup);
  return box.isEmpty() ? null : box;
}

export function computeSceneBoundsSphere(THREE, meshGroup, symbolGroup) {
  const box = computeSceneBoundsBox(THREE, meshGroup, symbolGroup);
  if (!box) return null;
  const sphere = new THREE.Sphere();
  box.getBoundingSphere(sphere);
  return sphere;
}

export function syncOrthoFrustum(renderer, radius) {
  const width = Math.max(renderer._container.clientWidth, 1);
  const height = Math.max(renderer._container.clientHeight, 1);
  const aspect = width / height;
  const r = Math.max(radius, 0.001);
  renderer._orthoRadius = r;
  renderer._orthoCamera.left = -r * aspect;
  renderer._orthoCamera.right = r * aspect;
  renderer._orthoCamera.top = r;
  renderer._orthoCamera.bottom = -r;
  renderer._orthoCamera.updateProjectionMatrix();
}

export function perspectiveFitDistance(THREE, renderer, radius) {
  const r = Math.max(radius, 0.001);
  const aspect = Math.max(renderer._container.clientWidth, 1) / Math.max(renderer._container.clientHeight, 1);
  const vFov = THREE.MathUtils.degToRad(renderer._perspectiveCamera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
  return Math.max(r / Math.sin(vFov / 2), r / Math.sin(hFov / 2)) * 1.15;
}

export function fitCameraToBox(THREE, renderer, box, marginRatio = 0.04) {
  if (!box || box.isEmpty?.()) return;
  const center = new THREE.Vector3();
  box.getCenter(center);
  const size = new THREE.Vector3();
  box.getSize(size);

  const width = Math.max(renderer._container.clientWidth, 1);
  const height = Math.max(renderer._container.clientHeight, 1);
  const aspect = width / height;
  const boxW = Math.max(size.x, 0.001);
  const boxH = Math.max(size.y, 0.001);
  const orthoRadius = aspect >= (boxW / boxH) ? (boxH / 2) * (1 + marginRatio) : ((boxW / aspect) / 2) * (1 + marginRatio);

  renderer._orthoRadius = orthoRadius;
  renderer._orthoCamera.left = -orthoRadius * aspect;
  renderer._orthoCamera.right = orthoRadius * aspect;
  renderer._orthoCamera.top = orthoRadius;
  renderer._orthoCamera.bottom = -orthoRadius;
  renderer._orthoCamera.updateProjectionMatrix();

  const dist = Math.max(orthoRadius * 2, 500);
  if (renderer._isCadMode) renderer._camera.up.set(0, 1, 0);
  renderer._camera.position.set(center.x, center.y, center.z + dist);
  renderer._camera.lookAt(center);
  renderer._controls.target.copy(center);
  renderer._controls.update();
  renderer.updateGrid();
  renderer.renderNow?.();
}
