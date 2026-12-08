import {colorForMaterial,heatMapColor} from './pipe-geometry.js';
import {componentOutsideDiameter} from '../core/engineering/physical-dimensions.js';
export function heatmapValue(comp,field){
  if(field==='OD')return componentOutsideDiameter(comp);
  const raw=field==='bore'?(comp.geometry?.bore??comp.attributes?.BORE??comp.raw?.BORE):comp.attributes?.[field];
  if(raw===undefined||raw===null||raw==='')return null;
  const n=Number(raw);return Number.isFinite(n)?n:null;
}

export function buildHeatmapRange(components, field) {
  let min = Infinity;
  let max = -Infinity;

  for (const comp of components) {
    const val = heatmapValue(comp,field);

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
    const val = heatmapValue(comp,field);

    if (val !== null && !isNaN(val)) {
      const normalized = (val - range.min) / rangeDiff;
      colorHex = heatMapColor(normalized);
    }
  }

  return colorHex;
}

