/**
 * js/renderer/cad-viewport-controls.js
 *
 * Manages CAD viewport mouse bindings, Spacebar temporary pan, viewport lock,
 * and safe GLB blob download delivery without bloating SceneRenderer.
 */

export function applyCadMouseMapping(controls, THREE, {
  profileName = 'draft2d',
  isCadMode = false,
  spacePanning = false,
  viewLocked = false,
} = {}) {
  if (!controls || !THREE?.MOUSE) return;
  const is3d = profileName === '3d';

  controls.enabled = !viewLocked;
  controls.enableRotate = is3d;
  controls.screenSpacePanning = !is3d;

  if (isCadMode) {
    controls.mouseButtons = spacePanning
      ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }
      : (is3d
        ? { LEFT: null, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN }
        : { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN });
    return;
  }

  controls.mouseButtons = is3d
    ? { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
    : { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
}

export function setViewportLocked(controls, locked, setViewerStatus = null) {
  const isLocked = Boolean(locked);
  if (controls) controls.enabled = !isLocked;
  setViewerStatus?.(isLocked ? 'View locked' : 'View unlocked', isLocked ? 'active' : 'idle');
  return isLocked;
}

export function installSpacePanArbitrator({
  container,
  renderer,
  cadSession,
  onRightClick = null,
} = {}) {
  if (!container || typeof window === 'undefined') {
    return { isSpacePanning: () => false, destroy() {} };
  }

  let spaceHeld = false;
  let rightDownPos = null;
  let panningGrab = false;
  let deferredRelease = false;

  const setSpaceState = (active) => {
    const next = Boolean(active);
    if (next && renderer?._viewLocked) return;
    if (spaceHeld === next) return;
    spaceHeld = next;
    renderer?.setSpacePanning?.(next);
    if (!panningGrab) {
      container.style.cursor = next && !renderer?._viewLocked ? 'grab' : '';
    }
  };

  const onKeyDown = (ev) => {
    if (ev.code !== 'Space') return;
    const tag = document.activeElement?.tagName?.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (!cadSession?.hasDocument?.()) return;
    ev.preventDefault();
    deferredRelease = false;
    setSpaceState(true);
  };

  const onKeyUp = (ev) => {
    if (ev.code !== 'Space') return;
    if (panningGrab) {
      deferredRelease = true;
      return;
    }
    setSpaceState(false);
  };

  const onBlur = () => {
    deferredRelease = false;
    panningGrab = false;
    setSpaceState(false);
  };

  const onPointerDown = (ev) => {
    if (!renderer?._viewLocked && spaceHeld && ev.button === 0) {
      panningGrab = true;
      container.style.cursor = 'grabbing';
    }
    if (ev.button === 2) {
      rightDownPos = { x: ev.clientX, y: ev.clientY, target: ev.target };
    }
  };

  const onPointerUp = (ev) => {
    if (panningGrab && ev.button === 0) {
      panningGrab = false;
      if (deferredRelease) {
        deferredRelease = false;
        setSpaceState(false);
      }
      container.style.cursor = spaceHeld ? 'grab' : '';
    }
    if (ev.button === 2 && rightDownPos) {
      const dist = Math.hypot(ev.clientX - rightDownPos.x, ev.clientY - rightDownPos.y);
      const target = rightDownPos.target;
      rightDownPos = null;
      if (dist < 4 && cadSession?.hasDocument?.() && typeof onRightClick === 'function') {
        onRightClick(ev, target);
      }
    }
  };

  const onContextMenu = (ev) => {
    if (cadSession?.hasDocument?.()) ev.preventDefault();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  container.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointerup', onPointerUp);
  container.addEventListener('contextmenu', onContextMenu);

  return {
    isSpacePanning: () => spaceHeld,
    destroy() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      container.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', onPointerUp);
      container.removeEventListener('contextmenu', onContextMenu);
      setSpaceState(false);
    },
  };
}

export function attachWebGLContextRecovery(domElement, { onLost, onRestored } = {}) {
  if (!domElement || typeof domElement.addEventListener !== 'function') return () => {};
  const handleLost = (ev) => {
    ev?.preventDefault?.();
    onLost?.(ev);
  };
  const handleRestored = (ev) => {
    onRestored?.(ev);
  };
  domElement.addEventListener('webglcontextlost', handleLost, false);
  domElement.addEventListener('webglcontextrestored', handleRestored, false);
  return () => {
    domElement.removeEventListener('webglcontextlost', handleLost, false);
    domElement.removeEventListener('webglcontextrestored', handleRestored, false);
  };
}

export function triggerSafeBlobDownload(blob, filename = 'scene.glb') {
  if (!blob || typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body?.appendChild?.(a);
  a.click();
  setTimeout(() => {
    try { URL.revokeObjectURL(url); } catch (_) {}
    try { a.remove(); } catch (_) {}
  }, 1000);
  return true;
}
