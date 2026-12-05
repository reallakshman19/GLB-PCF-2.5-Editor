export const DXF_INSUNITS = {
  0: { label: 'Unitless', mmPerUnit: 1 },
  1: { label: 'Inches', mmPerUnit: 25.4 },
  2: { label: 'Feet', mmPerUnit: 304.8 },
  4: { label: 'Millimetres', mmPerUnit: 1 },
  5: { label: 'Centimetres', mmPerUnit: 10 },
  6: { label: 'Metres', mmPerUnit: 1000 },
  7: { label: 'Kilometres', mmPerUnit: 1000000 },
  10: { label: 'Yards', mmPerUnit: 914.4 },
};

function finiteNumber(value, fallback = null) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function resolveDxfUnits(header = {}, options = {}) {
  const insunits = finiteNumber(header.$INSUNITS, 0) ?? 0;
  const known = DXF_INSUNITS[insunits];
  const fallbackMmPerUnit = finiteNumber(options.defaultMmPerUnit, 1) || 1;

  return {
    insunits,
    label: known?.label || `Unknown INSUNITS ${insunits}`,
    mmPerUnit: known?.mmPerUnit || fallbackMmPerUnit,
    measurement: finiteNumber(header.$MEASUREMENT, null),
    isKnown: Boolean(known),
    canonicalUnit: 'mm',
  };
}

export function scalePointToMm(point, mmPerUnit = 1) {
  if (!point || typeof point !== 'object') return null;
  return {
    x: Number(point.x || 0) * mmPerUnit,
    y: Number(point.y || 0) * mmPerUnit,
    z: Number(point.z || 0) * mmPerUnit,
    ...(point.bulge != null ? { bulge: Number(point.bulge || 0) } : {}),
  };
}

export function scaleLengthToMm(value, mmPerUnit = 1) {
  const n = Number(value);
  return Number.isFinite(n) ? n * mmPerUnit : value;
}

/** Unitless documents retain native values. Absent context preserves legacy mm calls. */
export function nativeMeasurementUnits(document) {
  if(!document)return {unit:'mm',mmPerUnit:1};
  const code=Number(document.units?.insunits??0);
  const symbols={1:'in',2:'ft',3:'mi',4:'mm',5:'cm',6:'m',7:'km',8:'µin',9:'mil',10:'yd',11:'Å',12:'nm',13:'µm',14:'dm',15:'dam',16:'hm',17:'Gm',18:'au',19:'ly',20:'pc',21:'US survey ft',22:'US survey in',23:'US survey yd',24:'US survey mi'};
  const scales={3:1609344,8:0.0000254,9:0.0254,11:1e-7,12:1e-6,13:0.001,14:100,15:10000,16:100000,17:1e12,18:149597870700000,19:9.4607304725808e18,20:3.0856775814913673e19,21:1200000/3937,22:100000/3937,23:3600000/3937,24:6336000000/3937};
  return {unit:symbols[code]||'drawing units',mmPerUnit:code===0?null:(DXF_INSUNITS[code]?.mmPerUnit??scales[code]??null)};
}
