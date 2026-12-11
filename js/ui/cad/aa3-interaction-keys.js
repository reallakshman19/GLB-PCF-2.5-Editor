// Selective port from AA3 a8650bbe, topology-edit-interaction-controller-runtime.js.
// Standalone helpers preserve the source keyboard contract without AA3 topology/session dependencies.
const KEYBOARD_NUDGES = Object.freeze({
  ArrowLeft: Object.freeze({ axis: 'X', directionSign: -1 }),
  ArrowRight: Object.freeze({ axis: 'X', directionSign: 1 }),
  ArrowDown: Object.freeze({ axis: 'Y', directionSign: -1 }),
  ArrowUp: Object.freeze({ axis: 'Y', directionSign: 1 }),
  PageDown: Object.freeze({ axis: 'Z', directionSign: -1 }),
  PageUp: Object.freeze({ axis: 'Z', directionSign: 1 }),
});

export function axisDirection(axisInput) {
  const axis = String(axisInput ?? '').trim().toUpperCase();
  if (!['X', 'Y', 'Z'].includes(axis)) {
    throw new RangeError('Axis must be X, Y or Z.');
  }
  return {
    x: axis === 'X' ? 1 : 0,
    y: axis === 'Y' ? 1 : 0,
    z: axis === 'Z' ? 1 : 0,
  };
}

export function topologyEditKeyboardNudge(key) {
  return KEYBOARD_NUDGES[String(key ?? '')] ?? null;
}

export function isTopologyEditTextControl(target) {
  const name = String(target?.tagName ?? '').toUpperCase();
  return Boolean(
    target?.isContentEditable
    || ['INPUT', 'TEXTAREA', 'SELECT'].includes(name),
  );
}

