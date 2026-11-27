/**
 * core/geometry/cad-constraints.js
 *
 * Pure geometric drafting constraints (ORTHO and POLAR tracking) for 2D CAD.
 * Invariant: Zero DOM, Three.js, or CEG imports.
 */

export const CAD_POLAR_INCREMENTS = Object.freeze([15, 30, 45, 90]);

const normZero = (v) => (Math.abs(v) < 1e-9 ? 0 : v);

function toFinitePoint(pt, fallbackZ = 0) {
  return {
    x: Number(pt?.x) || 0,
    y: Number(pt?.y) || 0,
    z: Number.isFinite(pt?.z) ? Number(pt.z) : fallbackZ,
  };
}

/**
 * Constrain `rawPoint` orthogonally (0, 90, 180, or 270 deg) relative to `basePoint`.
 * Selects the horizontal or vertical axis with the larger absolute delta.
 */
export function constrainPointOrtho(rawPoint, basePoint) {
  const base = toFinitePoint(basePoint);
  const raw = toFinitePoint(rawPoint, base.z);
  const dx = raw.x - base.x;
  const dy = raw.y - base.y;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  if (absX < 1e-9 && absY < 1e-9) {
    return {
      point: { x: base.x, y: base.y, z: raw.z },
      mode: 'ORTHO',
      axis: 'X',
      angleDeg: 0,
      distance: 0,
      isConstrained: true,
    };
  }

  const horizontal = absX >= absY;
  const point = horizontal
    ? { x: normZero(raw.x), y: normZero(base.y), z: normZero(raw.z) }
    : { x: normZero(base.x), y: normZero(raw.y), z: normZero(raw.z) };
  const angleDeg = horizontal ? (dx >= 0 ? 0 : 180) : (dy >= 0 ? 90 : 270);
  const distance = horizontal ? absX : absY;

  return {
    point,
    mode: 'ORTHO',
    axis: horizontal ? 'X' : 'Y',
    angleDeg,
    distance,
    isConstrained: true,
  };
}

/**
 * Snap displacement vector from `basePoint` to `rawPoint` onto the nearest polar
 * increment ray when cursor angle lies within `toleranceDeg`.
 */
export function constrainPointPolar(rawPoint, basePoint, incrementDeg = 45, toleranceDeg = 6) {
  const base = toFinitePoint(basePoint);
  const raw = toFinitePoint(rawPoint, base.z);
  const dx = raw.x - base.x;
  const dy = raw.y - base.y;
  const distance = Math.hypot(dx, dy);

  if (distance < 1e-9) {
    return {
      point: { x: raw.x, y: raw.y, z: raw.z },
      mode: null,
      angleDeg: 0,
      distance: 0,
      isConstrained: false,
    };
  }

  const inc = Number.isFinite(Number(incrementDeg)) && Number(incrementDeg) > 0
    ? Number(incrementDeg)
    : 45;
  const tol = Number.isFinite(Number(toleranceDeg)) && Number(toleranceDeg) >= 0
    ? Number(toleranceDeg)
    : 6;

  const rawAngleDeg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  const nearestStep = Math.round(rawAngleDeg / inc) * inc;
  const snappedAngleDeg = ((nearestStep % 360) + 360) % 360;
  let delta = Math.abs(rawAngleDeg - nearestStep);
  if (delta > 180) delta = 360 - delta;

  if (delta > tol) {
    return {
      point: { x: raw.x, y: raw.y, z: raw.z },
      mode: null,
      angleDeg: rawAngleDeg,
      distance,
      isConstrained: false,
    };
  }

  const rad = (snappedAngleDeg * Math.PI) / 180;
  return {
    point: {
      x: normZero(base.x + distance * Math.cos(rad)),
      y: normZero(base.y + distance * Math.sin(rad)),
      z: normZero(raw.z),
    },
    mode: 'POLAR',
    angleDeg: snappedAngleDeg,
    distance,
    isConstrained: true,
  };
}

/**
 * Apply active drafting constraints (`ortho` takes priority over `polar`)
 * when a `basePoint` is present.
 */
export function applyDraftingConstraints(rawPoint, basePoint, options = {}) {
  const base = basePoint ? toFinitePoint(basePoint) : null;
  const raw = toFinitePoint(rawPoint, base?.z ?? 0);

  if (!base) {
    return { point: raw, mode: null, angleDeg: null, distance: 0, isConstrained: false };
  }

  if (options.ortho) {
    return constrainPointOrtho(raw, base);
  }

  if (options.polar) {
    return constrainPointPolar(
      raw,
      base,
      options.polarIncrementDeg ?? 45,
      options.polarToleranceDeg ?? 6,
    );
  }

  const dx = raw.x - base.x;
  const dy = raw.y - base.y;
  const dist = Math.hypot(dx, dy);
  const angleDeg = dist > 1e-9 ? (((Math.atan2(dy, dx) * 180) / Math.PI) + 360) % 360 : null;
  return { point: raw, mode: null, angleDeg, distance: dist, isConstrained: false };
}
