/**
 * normalizePcfModel.js
 * Converts splitPcfBlocks output into a normalized component model.
 * Each component has: id, type, ep1, ep2, coOrds, cp, bp, bore, attributes{}, raw{}.
 */

const GEOMETRY_KEYS = new Set(['END-POINT', 'CO-ORDS', 'CENTRE-POINT', 'BRANCH1-POINT']);

function parsePoint(str, includeBore) {
  const parts = String(str || '').trim().split(/\s+/).map(Number);
  if (parts.length < 3 || !parts.slice(0, 3).every(Number.isFinite)) return null;
  const pt = { x: parts[0], y: parts[1], z: parts[2] };
  if (includeBore) pt.bore = Number.isFinite(parts[3]) ? parts[3] : 0;
  return pt;
}

function normalizeBlock(block, log, idx) {
  const comp = {
    id: `comp_${idx}`,
    type: block.type,
    raw: block.rawAttrs,     // raw key-value pairs from splitPcfBlocks
    attributes: { ...block.rawAttrs },  // inherit all raw attributes, we will clean geometry keys
    ep1: null,
    ep2: null,
    coOrds: null,            // support placement coordinate — separate from pipe endpoints
    cp: null,                // CENTRE-POINT (elbows, bends)
    bp: null,                // BRANCH1-POINT (tees, olets)
    bore: null,
    warnings: [],
  };

  // Clean geometry keys from attributes
  GEOMETRY_KEYS.forEach(k => delete comp.attributes[k]);

  const endPoints = [];

  // Skip block.lines[0] — it is the type keyword itself
  for (const line of block.lines.slice(1)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (trimmed.startsWith('END-POINT')) {
      const match = trimmed.match(/^END-POINT\s*(.*)$/);
      if (match) {
        const val = match[1];
        if (val.includes(' TO ')) {
          const parts = val.split(' TO ');
          const pt1 = parsePoint(parts[0], true);
          const pt2 = parsePoint(parts[1], true);
          if (pt1) endPoints.push(pt1);
          if (pt2) endPoints.push(pt2);
        } else {
          const pt = parsePoint(val, true);
          if (pt) endPoints.push(pt);
        }
      }

    } else if (trimmed.startsWith('CO-ORDS')) {
      // Support placement — NOT a pipe endpoint
      const pt = parsePoint(trimmed.replace(/^CO-ORDS\s*/, ''), true);
      if (pt) comp.coOrds = pt;

    } else if (trimmed.startsWith('CENTRE-POINT')) {
      const pt = parsePoint(trimmed.replace(/^CENTRE-POINT\s*/, ''), false);
      if (pt) comp.cp = { x: pt.x, y: pt.y, z: pt.z };

    } else if (trimmed.startsWith('BRANCH1-POINT')) {
      const pt = parsePoint(trimmed.replace(/^BRANCH1-POINT\s*/, ''), true);
      if (pt) comp.bp = { x: pt.x, y: pt.y, z: pt.z, bore: pt.bore || 0 };

    } else {
      // Attribute line — support both plain keys and angle-bracket keys like <SUPPORT_NAME>
      const kv = trimmed.match(/^(<[^>]+>|[A-Z][A-Z0-9_\-]*)\s+(.*)/);
      if (kv) {
        comp.attributes[kv[1]] = kv[2].trim();
      } else {
        const single = trimmed.match(/^(<[^>]+>|[A-Z][A-Z0-9_\-]*)$/);
        if (single) comp.attributes[single[1]] = '';
      }
    }
  }

  // The optional role extension identifies a lone downstream endpoint without
  // inventing an upstream endpoint. Standard PCF otherwise uses line order.
  if(comp.attributes['ENGINEERING-ENDPOINT-ROLES']){
    try{
      const roles=JSON.parse(comp.attributes['ENGINEERING-ENDPOINT-ROLES']);
      if(!Array.isArray(roles)||roles.length!==endPoints.length||roles.length>2||roles.some(r=>!['EP1','EP2'].includes(r))||new Set(roles).size!==roles.length)throw Error('invalid roles');
      roles.forEach((r,i)=>{comp[r.toLowerCase()]=endPoints[i];});
    }catch{comp.warnings.push('Invalid ENGINEERING-ENDPOINT-ROLES; native endpoint ordering retained');comp.ep1=endPoints[0]||null;comp.ep2=endPoints[1]||null;}
  }else{comp.ep1=endPoints[0]||null;comp.ep2=endPoints[1]||null;}
  if(comp.attributes['ENGINEERING-CLOSURE']==='BLIND_INLET'&&endPoints.length===1){
    const back=parsePoint(comp.attributes['ENGINEERING-BLIND-BACK-FACE'],false);if(back)comp.ep2=back;else comp.warnings.push('Blind physical back face unavailable');
  }
  if(endPoints.length>2)comp.warnings.push('Additional PCF endpoints retained in original source; two-port projection is incomplete');

  if (comp.attributes['BORE'] && Number.isFinite(parseFloat(comp.attributes['BORE']))) {
    comp.bore = parseFloat(comp.attributes['BORE']);
  } else {
    comp.bore = (comp.ep1 && Number.isFinite(comp.ep1.bore)) ? comp.ep1.bore : 0;
  }

  // MESSAGE-CIRCLE: circleCoord from CO-ORDS, text from TEXT attribute
  if (block.type === 'MESSAGE-CIRCLE') {
    const co = comp.coOrds;
    comp.circleCoord = co ? { x: co.x, y: co.y, z: co.z } : null;
    comp.circleText = comp.attributes['TEXT'] || '';
  }

  // MESSAGE-SQUARE: annotation text is the first non-blank content line
  if (block.type === 'MESSAGE-SQUARE') {
    const textLine = block.lines.slice(1).find(l => l.trim());
    if (textLine) comp.squareText = textLine.trim();
  }

  return comp;
}

export function normalizePcfModel(parsed, log) {
  const components = [];

  // Keep track of header attributes to inherit
  const headerAttrs = {};
  if (parsed.blocks.length > 0 && !parsed.blocks[0].type) {
     // Assuming split blocks correctly isolates headers
  }

  const usedIds=new Set();
  parsed.blocks.forEach((block, idx) => {
    const comp = normalizeBlock(block, log, idx);
    if (!comp)return;
    const requested=String(comp.attributes['ENGINEERING-ID']||comp.id);
    let id=requested;
    if(['__proto__','constructor','prototype'].includes(id)||usedIds.has(id)){
      let suffix=0;do{id='comp_'+idx+':'+(++suffix);}while(usedIds.has(id));
      comp.warnings.push('Duplicate or reserved engineering ID retained as source attribute: '+requested);
    }
    usedIds.add(id);comp.id=id;components.push(comp);
  });

  // Post process to inherit pipeline references, temps, etc. from headers if not present
  // But wait, splitPcfBlocks doesn't return header blocks. It returns blocks array where each block is a component.
  // Wait, let's see how splitPcfBlocks parses attributes before the first block.

  // Post-process MESSAGE-SQUARE: assign squarePos from the next real component's ep1
  for (let i = 0; i < components.length; i++) {
    if (components[i].type === 'MESSAGE-SQUARE' && components[i].squareText) {
      for (let j = i + 1; j < components.length; j++) {
        const next = components[j];
        if (next.type !== 'MESSAGE-SQUARE' && next.type !== 'MESSAGE-CIRCLE') {
          const pt = next.ep1 || next.ep2 || next.coOrds;
          if (pt) components[i].squarePos = { x: pt.x, y: pt.y, z: pt.z };
          break;
        }
      }
    }
  }

  return {
    meta: parsed.meta,
    components,
  };
}
