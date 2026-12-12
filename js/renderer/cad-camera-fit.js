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
  renderer._orthoCamera.zoom = 1;
  renderer._orthoCamera.updateProjectionMatrix();
}

export function settleOrbitControlsAndResetZoom(renderer) {
  const controls = renderer?._controls;
  if (controls) {
    const prevDamping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    if (renderer._orthoCamera) {
      renderer._orthoCamera.zoom = 1;
      renderer._orthoCamera.updateProjectionMatrix();
    }
    controls.update();
    controls.enableDamping = prevDamping;
  } else if (renderer?._orthoCamera) {
    renderer._orthoCamera.zoom = 1;
    renderer._orthoCamera.updateProjectionMatrix();
  }
}

export function perspectiveFitDistance(THREE, renderer, radius) {
  const r = Math.max(radius, 0.001);
  const aspect = Math.max(renderer._container.clientWidth, 1) / Math.max(renderer._container.clientHeight, 1);
  const vFov = THREE.MathUtils.degToRad(renderer._perspectiveCamera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
  return Math.max(r / Math.sin(vFov / 2), r / Math.sin(hFov / 2)) * 1.15;
}

// Construct the perspective direction in camera-local space before applying
// world rotation. Unprojecting a world point then subtracting the camera
// position loses significant digits at distant WCS origins.
export function setPreciseCadRay(THREE,raycaster,camera,ndcX,ndcY){
 camera.updateMatrixWorld(true);
 if(camera.isPerspectiveCamera){raycaster.ray.origin.setFromMatrixPosition(camera.matrixWorld);raycaster.ray.direction.set(ndcX,ndcY,.5).applyMatrix4(camera.projectionMatrixInverse).transformDirection(camera.matrixWorld);raycaster.camera=camera;}
 else raycaster.setFromCamera({x:ndcX,y:ndcY},camera);
 return raycaster;
}
export function projectPreciseCadPoint(THREE,camera,point){camera.updateMatrixWorld(true);const origin=new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld),rotation=new THREE.Matrix3().setFromMatrix4(camera.matrixWorldInverse);return point.clone().sub(origin).applyMatrix3(rotation).applyMatrix4(camera.projectionMatrix);}
// The CAD document owns WCS coordinates, not an arbitrary global extent limit.
export function pickNativeCadPlane(THREE,camera,ndcX,ndcY,planeCoord=0){
  if(!camera||![ndcX,ndcY,planeCoord].every(Number.isFinite))return null;
  camera.updateMatrixWorld(true);
  const raycaster=setPreciseCadRay(THREE,new THREE.Raycaster(),camera,ndcX,ndcY);
  const plane=new THREE.Plane(new THREE.Vector3(0,0,1),-planeCoord),hit=new THREE.Vector3();
  if(Math.abs(raycaster.ray.direction.dot(plane.normal))<1e-4||!raycaster.ray.intersectPlane(plane,hit)||![hit.x,hit.y,hit.z].every(Number.isFinite))return null;
  return {x:hit.x,y:hit.y,z:hit.z};
}
export function pickViewPlanePoint(THREE, renderer, ndcX, ndcY, anchorPoint = null) {
  const cam = renderer?._camera;
  if (!cam || !THREE?.Raycaster || !THREE?.Plane || !THREE?.Vector3) return null;
  const camDir = new THREE.Vector3();
  cam.getWorldDirection?.(camDir);
  if (Math.abs(camDir.z) >= 0.7 && typeof renderer.pickPlane === 'function') {
    return renderer.pickPlane(ndcX, ndcY, anchorPoint?.z ?? 0);
  }
  const raycaster = new THREE.Raycaster();
  if(renderer._isCadMode)setPreciseCadRay(THREE,raycaster,cam,ndcX,ndcY);else raycaster.setFromCamera({ x: ndcX, y: ndcY }, cam);
  const t = renderer._controls?.target;
  const anchor = (anchorPoint && Number.isFinite(anchorPoint.x))
    ? new THREE.Vector3(anchorPoint.x, anchorPoint.y || 0, anchorPoint.z || 0)
    : new THREE.Vector3(t?.x || 0, t?.y || 0, t?.z || 0);
  const normal = camDir.lengthSq() > 1e-8 ? camDir.clone().normalize() : new THREE.Vector3(0, 0, -1);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, anchor);
  const hit = new THREE.Vector3();
  if (!raycaster.ray.intersectPlane(plane, hit)) return null;
  if (!Number.isFinite(hit.x) || !Number.isFinite(hit.y) || !Number.isFinite(hit.z)) return null;
  if (!renderer._isCadMode && (Math.abs(hit.x) > 1e7 || Math.abs(hit.y) > 1e7 || Math.abs(hit.z) > 1e7)) return null;
  return { x: hit.x, y: hit.y, z: hit.z };
}

export function fitCameraToBox(THREE, renderer, box, marginRatio = 0.04, options = {}) {
  if (!box || box.isEmpty?.()) return;
  const center = new THREE.Vector3();
  box.getCenter(center);
  const size = new THREE.Vector3();
  box.getSize(size);

  const width = Math.max(renderer._container.clientWidth, 1);
  const height = Math.max(renderer._container.clientHeight, 1);
  const aspect = width / height;

  const preserve = Boolean(options?.preserveOrientation && renderer._camera && renderer._controls?.target);
  const curDir = preserve ? renderer._camera.position.clone().sub(renderer._controls.target) : null;
  if (preserve && curDir && curDir.lengthSq() > 1e-8) {
    const viewDir = curDir.clone().normalize();
    let up = (renderer._camera.up?.clone?.() || new THREE.Vector3(0, 1, 0)).normalize();
    const right = new THREE.Vector3().crossVectors(up, viewDir);
    if (right.lengthSq() < 1e-8) {
      up = Math.abs(viewDir.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
      right.crossVectors(up, viewDir);
    }
    right.normalize();
    const camUp = new THREE.Vector3().crossVectors(viewDir, right).normalize();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const rel = new THREE.Vector3(x - center.x, y - center.y, z - center.z);
      const px = rel.dot(right), py = rel.dot(camUp);
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (py < minY) minY = py; if (py > maxY) maxY = py;
    }
    const rawW = maxX - minX;
    const rawH = maxY - minY;
    const degenerateFloor = Math.max(rawW, rawH) < 1e-3 ? 1 : 0.001;
    const boxW = Math.max(rawW, degenerateFloor);
    const boxH = Math.max(rawH, degenerateFloor);
    const orthoRadius = aspect >= (boxW / boxH) ? (boxH / 2) * (1 + marginRatio) : ((boxW / aspect) / 2) * (1 + marginRatio);
    syncOrthoFrustum(renderer, orthoRadius);
    const dist = renderer._camera === renderer._perspectiveCamera
      ? perspectiveFitDistance(THREE, renderer, Math.max(boxW, boxH) / 2)
      : Math.max(orthoRadius * 2, curDir.length(), 500);
    if (renderer._camera === renderer._perspectiveCamera) {
      renderer._perspectiveCamera.near = Math.max(0.01, dist - Math.max(boxW, boxH, 1) * 6);
      renderer._perspectiveCamera.far = Math.max(1000, dist + Math.max(boxW, boxH, 1) * 10);
      renderer._perspectiveCamera.updateProjectionMatrix();
    }
    renderer._camera.position.copy(center).add(viewDir.multiplyScalar(dist));
    renderer._camera.lookAt(center);
    renderer._controls.target.copy(center);
    settleOrbitControlsAndResetZoom(renderer);
    renderer.updateGrid();
    renderer.renderNow?.();
    return;
  }

  const rawW = size.x;
  const rawH = size.y;
  const degenerateFloor = Math.max(rawW, rawH) < 1e-3 ? 1 : 0.001;
  const boxW = Math.max(rawW, degenerateFloor);
  const boxH = Math.max(rawH, degenerateFloor);
  const orthoRadius = aspect >= (boxW / boxH) ? (boxH / 2) * (1 + marginRatio) : ((boxW / aspect) / 2) * (1 + marginRatio);
  syncOrthoFrustum(renderer, orthoRadius);

  const dist = renderer._camera === renderer._perspectiveCamera
    ? perspectiveFitDistance(THREE, renderer, Math.max(boxW, boxH) / 2)
    : Math.max(orthoRadius * 2, 500);
  if (renderer._isCadMode) { renderer._camera.up.set(0, 1, 0); renderer._activeViewPreset = 'plan'; }
  else { renderer._activeViewPreset = 'front'; }
  renderer._camera.position.set(center.x, center.y, center.z + dist);
  renderer._camera.lookAt(center);
  renderer._controls.target.copy(center);
  settleOrbitControlsAndResetZoom(renderer);
  renderer.updateGrid();
  renderer.renderNow?.();
}
