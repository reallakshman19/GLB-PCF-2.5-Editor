import {colorForMaterial,heatMapColor} from './pipe-geometry.js';

export function buildHeatmapRange(components, field) {
  let min = Infinity;
  let max = -Infinity;

  for (const comp of components) {
    let val = null;
    if (field === 'OD' || field === 'bore') {
      val = comp.geometry?.bore;
      if (val === undefined && comp.attributes?.['BORE']) val = parseFloat(comp.attributes['BORE']);
      if (val === undefined && comp.raw?.['BORE']) val = parseFloat(comp.raw['BORE']);
      if (val === undefined && comp.geometry && comp.geometry.radius) val = comp.geometry.radius * 2;
    } else {
      const rawVal = comp.attributes?.[field];
      if (rawVal !== undefined && rawVal !== null) {
        const parsed = parseFloat(rawVal);
        if (!isNaN(parsed)) val = parsed;
      }
    }

    if (val !== null && !isNaN(val)) {
      if (val < min) min = val;
      if (val > max) max = val;
    }
  }

  if (min === Infinity || max === -Infinity) {
    return { min: 0, max: 1 };
  }

  return { min, max };
}

export function componentHeatmapColor(comp,field,range={min:0,max:1}){
  const rangeDiff=range.max-range.min||1;
  let colorHex = 0xb8c4d2;

  if (field === 'material') {
    let mat = 'UNKNOWN';
    if (comp.attributes?.['MATERIAL']) mat = comp.attributes['MATERIAL'];
    else if (comp.raw?.['MATERIAL']) mat = comp.raw['MATERIAL'];
    else if (comp.attributes?.['MATERIAL-1']) mat = comp.attributes['MATERIAL-1'];
    else if (comp.raw?.['MATERIAL-1']) mat = comp.raw['MATERIAL-1'];
    colorHex = colorForMaterial(mat);
  } else {
    let val = null;
    if (field === 'OD' || field === 'bore') {
      val = comp.geometry?.bore;
      if (val === undefined && comp.attributes?.['BORE']) val = parseFloat(comp.attributes['BORE']);
      if (val === undefined && comp.raw?.['BORE']) val = parseFloat(comp.raw['BORE']);
      if (val === undefined && comp.geometry?.radius) val = comp.geometry.radius * 2;
    } else {
      const rawVal = comp.attributes?.[field];
      if (rawVal !== undefined && rawVal !== null) val = parseFloat(rawVal);
    }

    if (val !== null && !isNaN(val)) {
      const normalized = (val - range.min) / rangeDiff;
      colorHex = heatMapColor(normalized);
    }
  }

  return colorHex;
}

