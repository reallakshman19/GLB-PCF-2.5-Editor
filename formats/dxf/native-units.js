const INSUNITS_MM = {
  1: 25.4,
  2: 304.8,
  3: 1609344,
  4: 1,
  5: 10,
  6: 1000,
  7: 1000000,
  8: 0.0000254,
  9: 0.0254,
  10: 914.4,
  11: 1e-7,
  12: 1e-6,
  13: 0.001,
  14: 100,
  15: 10000,
  16: 100000,
  17: 1e12,
  18: 149597870700000,
  19: 9.4607304725808e18,
  20: 3.0856775814913673e19,
  21: 1200000 / 3937,
  22: 100000 / 3937,
  23: 3600000 / 3937,
  24: 6336000000 / 3937,
};

const INSUNITS_SYMBOLS = {
  1: 'in', 2: 'ft', 3: 'mi', 4: 'mm', 5: 'cm', 6: 'm', 7: 'km',
  8: 'µin', 9: 'mil', 10: 'yd', 11: 'Å', 12: 'nm', 13: 'µm', 14: 'dm',
  15: 'dam', 16: 'hm', 17: 'Gm', 18: 'au', 19: 'ly', 20: 'pc',
  21: 'US survey ft', 22: 'US survey in', 23: 'US survey yd', 24: 'US survey mi',
};

/** Unitless documents retain native values. Absent context preserves legacy mm calls. */
export function nativeMeasurementUnits(document) {
  if (!document) return { unit: 'mm', mmPerUnit: 1 };
  const code = Number(document.units?.insunits ?? 0);
  return {
    unit: INSUNITS_SYMBOLS[code] || 'drawing units',
    mmPerUnit: code === 0 ? null : (INSUNITS_MM[code] ?? null),
  };
}

/** Numeric chronological DXF version rank (e.g. AC2.6 -> 2.6, AC1009 -> 1009, AC1021 -> 1021). */
export function dxfVersionNumber(version) {
  const clean = String(version || '').trim();
  const m = /^AC(\d+(?:\.\d+)?)$/i.exec(clean);
  if (m) return Number(m[1]);
  if (/^MC\d+(?:\.\d+)?$/i.test(clean)) return 0;
  return null;
}
