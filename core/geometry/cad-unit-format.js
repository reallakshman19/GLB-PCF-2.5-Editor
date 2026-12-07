/**
 * core/geometry/cad-unit-format.js
 *
 * Shared pure formatter for document-aware CAD length/dimension readouts.
 * Reuses nativeMeasurementUnits without importing DOM, Three.js, or legacy scalers.
 */

import { nativeMeasurementUnits } from '../../formats/dxf/native-units.js';

export function getDocumentUnitLabel(cadDoc) {
  if (!cadDoc) return 'mm';
  return nativeMeasurementUnits(cadDoc).unit || 'drawing units';
}

export function formatDocLength(value, cadDoc = null, decimals = 1) {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  return `${safe.toFixed(decimals)} ${getDocumentUnitLabel(cadDoc)}`;
}
