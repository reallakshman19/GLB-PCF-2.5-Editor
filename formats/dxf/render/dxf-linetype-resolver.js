/**
 * formats/dxf/render/dxf-linetype-resolver.js
 *
 * Resolves CAD linetype definitions and dash/gap patterns from DXF tables
 * and industry-standard fallback dictionaries (AutoCAD Standard / ISO).
 *
 * Invariant: Does NOT import Three.js, DOM, or CEG.
 */

// Standard AutoCAD / ISO fallback patterns: [dash, gap, dash, gap...]
const STANDARD_PATTERNS = Object.freeze({
  CONTINUOUS: null,
  SOLID: null,
  DASHED: { dashSize: 12.7, gapSize: 6.35, pattern: [12.7, -6.35] },
  DASHED2: { dashSize: 6.35, gapSize: 3.175, pattern: [6.35, -3.175] },
  DASHEDX2: { dashSize: 25.4, gapSize: 12.7, pattern: [25.4, -12.7] },
  HIDDEN: { dashSize: 6.35, gapSize: 3.175, pattern: [6.35, -3.175] },
  HIDDEN2: { dashSize: 3.175, gapSize: 1.5875, pattern: [3.175, -1.5875] },
  CENTER: { dashSize: 31.75, gapSize: 6.35, pattern: [31.75, -6.35, 6.35, -6.35] },
  CENTER2: { dashSize: 15.875, gapSize: 3.175, pattern: [15.875, -3.175, 3.175, -3.175] },
  DOT: { dashSize: 0.5, gapSize: 6.35, pattern: [0.5, -6.35] },
  DOT2: { dashSize: 0.25, gapSize: 3.175, pattern: [0.25, -3.175] },
  PHANTOM: { dashSize: 31.75, gapSize: 6.35, pattern: [31.75, -6.35, 6.35, -6.35, 6.35, -6.35] },
  DIVIDE: { dashSize: 25.4, gapSize: 6.35, pattern: [25.4, -6.35, 0.5, -6.35, 0.5, -6.35] },
  BORDER: { dashSize: 12.7, gapSize: 6.35, pattern: [12.7, -6.35, 12.7, -6.35, 0.5, -6.35] },
});

/**
 * Extracts raw tags 40 (pattern length) and 49 (dash elements) from an LTYPE table record.
 * @param {Object} record
 * @returns {{ patternLength: number, elements: number[] }|null}
 */
function extractLtypeElementsFromRecord(record) {
  if (!record) return null;
  const rawTags = record.source?.rawTags || record.attributes?.rawTags || [];
  if (!Array.isArray(rawTags) || rawTags.length === 0) return null;

  let patternLength = 0;
  const elements = [];

  for (const tag of rawTags) {
    if (!tag) continue;
    if (tag.code === 40) {
      patternLength = Number(tag.value) || 0;
    } else if (tag.code === 49) {
      const val = Number(tag.value);
      if (Number.isFinite(val)) {
        elements.push(val);
      }
    }
  }

  if (elements.length === 0) return null;
  return { patternLength, elements };
}

/**
 * Resolves a linetype pattern definition for a given linetype name and document.
 *
 * @param {string} lineTypeName
 * @param {import('../model/dxf-document.js').DxfDocument} [document]
 * @returns {{ name: string, isDashed: boolean, dashSize: number, gapSize: number, pattern: number[] }|null}
 */
export function resolveLineTypePattern(lineTypeName, document) {
  const name = String(lineTypeName || '').trim().toUpperCase();
  if (!name || name === 'CONTINUOUS' || name === 'SOLID' || name === 'BYLAYER' || name === 'BYBLOCK') {
    return null;
  }

  // 1. Check document LTYPE table records
  const ltypeTable = document?.tables?.lineTypes;
  let record = null;
  if (ltypeTable?.records instanceof Map) {
    record = ltypeTable.records.get(name);
  } else if (ltypeTable?.records && typeof ltypeTable.records === 'object') {
    record = ltypeTable.records[name];
  }

  if (record) {
    const extracted = extractLtypeElementsFromRecord(record);
    if (extracted && extracted.elements.length > 0) {
      // Find the first positive element (dash) and first negative element (gap)
      let primaryDash = 2.0;
      let primaryGap = 1.0;
      for (const el of extracted.elements) {
        if (el > 0 && primaryDash === 2.0) primaryDash = el;
        if (el < 0 && primaryGap === 1.0) primaryGap = Math.abs(el);
      }
      return {
        name,
        isDashed: true,
        dashSize: primaryDash,
        gapSize: primaryGap,
        pattern: extracted.elements,
        patternLength: extracted.patternLength || (primaryDash + primaryGap),
      };
    }
  }

  // 2. Check standard fallback dictionary
  if (STANDARD_PATTERNS[name]) {
    return {
      name,
      isDashed: true,
      ...STANDARD_PATTERNS[name],
    };
  }

  // 3. Name-based heuristic fallback (e.g. GTDASH -> dash 8 / gap 4, GTDOT -> dash 1.6 / gap 4.4, GT110 -> dash 2 / gap 1)
  if (name.includes('DASH') || name.startsWith('GT1')) {
    return { name, isDashed: true, dashSize: 2.0, gapSize: 1.0, pattern: [2.0, -1.0] };
  }
  if (name.includes('DOT')) {
    return { name, isDashed: true, dashSize: 0.5, gapSize: 2.0, pattern: [0.5, -2.0] };
  }
  if (name.includes('CHAIN') || name.includes('CENTER')) {
    return { name, isDashed: true, dashSize: 6.0, gapSize: 2.0, pattern: [6.0, -2.0, 1.0, -2.0] };
  }

  return null;
}
