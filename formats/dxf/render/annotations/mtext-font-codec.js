/**
 * formats/dxf/render/annotations/mtext-font-codec.js
 *
 * Bidirectional codec isolating AutoCAD MTEXT inline font/formatting tags from plain text data.
 * Pure JS: zero DOM, zero Three.js, zero CEG dependencies.
 */

import { cleanMTextFormatting } from './mtext-format.js';

const PARAM_CODES = new Set(['f', 'F', 'c', 'C', 'h', 'H', 'w', 'W', 'q', 'Q', 's', 'S', 'a', 'A', 't', 'T']);
const TOGGLE_CODES = new Set(['l', 'L', 'o', 'O', 'k', 'K']);

function findParamTerminator(raw, startIdx) {
  let j = startIdx;
  while (j < raw.length) {
    const ch = raw[j];
    if (ch === ';') return { end: j, consumedSemicolon: true };
    if (ch === '\\' || ch === '}') return { end: j, consumedSemicolon: false };
    j++;
  }
  return { end: raw.length, consumedSemicolon: false };
}

function parseFontTag(tagContent) {
  const parts = String(tagContent || '').split('|');
  const family = parts[0] || '';
  let bold = false;
  let italic = false;
  let charset = null;
  let pitch = null;
  const extras = [];
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i];
    if (!p) continue;
    if (/^b[01]$/i.test(p)) bold = p[1] === '1';
    else if (/^i[01]$/i.test(p)) italic = p[1] === '1';
    else if (/^c\d+$/i.test(p)) charset = p.slice(1);
    else if (/^p\d+$/i.test(p)) pitch = p.slice(1);
    else extras.push(p);
  }
  return { family, bold, italic, charset, pitch, extras };
}

function formatFontTag(meta) {
  const parts = [meta.family || 'Arial'];
  if (meta.bold != null || meta.italic != null || meta.charset != null || meta.pitch != null) {
    parts.push(`b${meta.bold ? 1 : 0}`);
    parts.push(`i${meta.italic ? 1 : 0}`);
    if (meta.charset != null) parts.push(`c${meta.charset}`);
    if (meta.pitch != null) parts.push(`p${meta.pitch}`);
  }
  if (Array.isArray(meta.extras)) parts.push(...meta.extras);
  return `\\f${parts.join('|')};`;
}

function escapePlainForMText(plainText, isMText = true) {
  const s = String(plainText ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}');
  return isMText ? s.replace(/\r?\n/g, '\\P') : s.replace(/\r?\n/g, ' ');
}

function unwrapOuterBraces(raw) {
  const s = String(raw ?? '');
  if (!s.startsWith('{') || !s.endsWith('}')) return { inner: s, wrapped: false };
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') { i++; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0 && i < s.length - 1) return { inner: s, wrapped: false };
    }
  }
  return depth === 0 ? { inner: s.slice(1, -1), wrapped: true } : { inner: s, wrapped: false };
}

function hasInlineFormattingTokens(str) {
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '{' || ch === '}') return true;
    if (ch === '\\') {
      const next = str[i + 1];
      if (!next) continue;
      if (next === '\\' || next === '{' || next === '}' || next === 'P' || next === '~') {
        i++;
        continue;
      }
      if (PARAM_CODES.has(next) || TOGGLE_CODES.has(next)) return true;
      i++;
    }
  }
  return false;
}

/**
 * Split raw DXF MTEXT/TEXT string into isolated clean editable data + structured font/formatting envelope.
 * @param {string} rawText
 * @returns {{ data: string, envelope: Object, raw: string }}
 */
export function splitMTextFontAndData(rawText) {
  const raw = String(rawText ?? '');
  const { inner, wrapped } = unwrapOuterBraces(raw);
  const tokens = [];
  const meta = {
    wrappedBraces: wrapped,
    font: null,
    bold: false,
    italic: false,
    charset: null,
    pitch: null,
    extras: [],
    hasExplicitFontTag: false,
    tracking: null,
    trackingRaw: null,
    oblique: null,
    obliqueRaw: null,
    colorTag: null,
    heightTag: null,
    widthTag: null,
    alignTag: null,
    underline: false,
    overline: false,
    strike: false,
    mixedInline: false,
    tokens,
  };

  let i = 0;
  while (i < inner.length) {
    if (inner[i] !== '\\') break;
    const code = inner[i + 1];
    if (!code || code === '\\' || code === '{' || code === '}' || code === 'P' || code === '~') break;
    if (PARAM_CODES.has(code)) {
      if (code === 's' || code === 'S') break; // stacked fraction is inline content data
      const { end, consumedSemicolon } = findParamTerminator(inner, i + 2);
      const val = inner.slice(i + 2, end);
      const rawToken = inner.slice(i, end + (consumedSemicolon ? 1 : 0));
      tokens.push({ code, val, rawToken, hasSemicolon: consumedSemicolon });
      const upper = code.toUpperCase();
      if (upper === 'F') {
        const parsed = parseFontTag(val);
        meta.font = parsed.family || null;
        meta.bold = parsed.bold;
        meta.italic = parsed.italic;
        meta.charset = parsed.charset;
        meta.pitch = parsed.pitch;
        meta.extras = parsed.extras;
        meta.hasExplicitFontTag = true;
      } else if (upper === 'T') {
        const num = parseFloat(val);
        meta.tracking = Number.isFinite(num) ? num : null;
        meta.trackingRaw = rawToken;
      } else if (upper === 'Q') {
        const num = parseFloat(val);
        meta.oblique = Number.isFinite(num) ? num : null;
        meta.obliqueRaw = rawToken;
      } else if (upper === 'C') meta.colorTag = rawToken;
      else if (upper === 'H') meta.heightTag = rawToken;
      else if (upper === 'W') meta.widthTag = rawToken;
      else if (upper === 'A') meta.alignTag = rawToken;
      i = end + (consumedSemicolon ? 1 : 0);
      continue;
    }
    if (TOGGLE_CODES.has(code)) {
      const rawToken = inner.slice(i, i + 2);
      tokens.push({ code, val: '', rawToken, hasSemicolon: false });
      if (code === 'L') meta.underline = true;
      else if (code === 'l') meta.underline = false;
      else if (code === 'O') meta.overline = true;
      else if (code === 'o') meta.overline = false;
      else if (code === 'K') meta.strike = true;
      else if (code === 'k') meta.strike = false;
      i += 2;
      continue;
    }
    break;
  }

  let bodyRaw = inner.slice(i);
  // Check trailing underline/overline/strike off markers right before outer closing brace
  if (wrapped) {
    while (/\\(l|o|k)$/.test(bodyRaw)) {
      bodyRaw = bodyRaw.slice(0, -2);
    }
  }
  meta.mixedInline = hasInlineFormattingTokens(bodyRaw);
  const data = cleanMTextFormatting(bodyRaw);
  meta.cleanPrefix = inner.slice(0, i);

  return { data, envelope: meta, raw };
}

/**
 * Re-compose plain edited text data back into raw DXF MTEXT string with font/style metadata preserved or updated.
 *
 * @param {Object|null} envelope
 * @param {string} plainData
 * @param {Object|null} [overrides]
 * @param {{ isMText?: boolean, stripFormatting?: boolean }} [opts]
 * @returns {string}
 */
export function composeMTextWithFont(envelope, plainData, overrides = null, opts = {}) {
  const isMText = opts?.isMText !== false;
  const body = escapePlainForMText(plainData, isMText);
  if (opts?.stripFormatting) return body;
  if (!isMText) return body;

  const base = envelope || {};
  const next = {
    wrappedBraces: base.wrappedBraces ?? false,
    font: overrides?.font !== undefined ? overrides.font : base.font,
    bold: overrides?.bold !== undefined ? Boolean(overrides.bold) : Boolean(base.bold),
    italic: overrides?.italic !== undefined ? Boolean(overrides.italic) : Boolean(base.italic),
    charset: overrides?.charset !== undefined ? overrides.charset : base.charset,
    pitch: overrides?.pitch !== undefined ? overrides.pitch : base.pitch,
    extras: base.extras || [],
    tracking: overrides?.tracking !== undefined ? overrides.tracking : base.tracking,
    oblique: overrides?.oblique !== undefined ? overrides.oblique : base.oblique,
    underline: overrides?.underline !== undefined ? Boolean(overrides.underline) : Boolean(base.underline),
    overline: overrides?.overline !== undefined ? Boolean(overrides.overline) : Boolean(base.overline),
    strike: overrides?.strike !== undefined ? Boolean(overrides.strike) : Boolean(base.strike),
    colorTag: overrides?.colorTag !== undefined ? overrides.colorTag : base.colorTag,
    heightTag: overrides?.heightTag !== undefined ? overrides.heightTag : base.heightTag,
    widthTag: overrides?.widthTag !== undefined ? overrides.widthTag : base.widthTag,
    alignTag: overrides?.alignTag !== undefined ? overrides.alignTag : base.alignTag,
    tokens: Array.isArray(base.tokens) ? base.tokens : [],
  };

  const formatChanged = Boolean(
    overrides && (
      overrides.font !== undefined || overrides.bold !== undefined || overrides.italic !== undefined
      || overrides.underline !== undefined || overrides.overline !== undefined || overrides.strike !== undefined
      || overrides.tracking !== undefined || overrides.oblique !== undefined
    )
  );

  if (!formatChanged && !overrides && base.cleanPrefix !== undefined) {
    if (!base.cleanPrefix && !next.wrappedBraces) return body;
    return next.wrappedBraces ? `{${base.cleanPrefix}${body}}` : `${base.cleanPrefix}${body}`;
  }

  const prefixParts = [];
  const emittedTypes = new Set();

  // Preserve original token ordering when rebuilding modified tokens
  for (const tok of next.tokens) {
    const up = tok.code.toUpperCase();
    emittedTypes.add(up);
    if (up === 'F') {
      if (next.font) prefixParts.push(formatFontTag({ family: next.font, bold: next.bold, italic: next.italic, charset: next.charset, pitch: next.pitch, extras: next.extras }));
    } else if (up === 'T') {
      if (next.tracking != null && next.tracking !== '') {
        prefixParts.push(overrides?.tracking !== undefined ? `\\T${next.tracking};` : tok.rawToken);
      }
    } else if (up === 'Q') {
      if (next.oblique != null && next.oblique !== '') {
        prefixParts.push(overrides?.oblique !== undefined ? `\\Q${next.oblique};` : tok.rawToken);
      }
    } else if (up === 'L') {
      if (next.underline) prefixParts.push('\\L');
    } else if (up === 'O') {
      if (next.overline) prefixParts.push('\\O');
    } else if (up === 'K') {
      if (next.strike) prefixParts.push('\\K');
    } else {
      prefixParts.push(tok.rawToken);
    }
  }

  if (!emittedTypes.has('F') && (next.font || next.bold || next.italic)) {
    prefixParts.unshift(formatFontTag({ family: next.font || 'Arial', bold: next.bold, italic: next.italic, charset: next.charset, pitch: next.pitch, extras: next.extras }));
  }
  if (!emittedTypes.has('T') && next.tracking != null && next.tracking !== '') prefixParts.push(`\\T${next.tracking};`);
  if (!emittedTypes.has('Q') && next.oblique != null && next.oblique !== '') prefixParts.push(`\\Q${next.oblique};`);
  if (!emittedTypes.has('L') && next.underline) prefixParts.push('\\L');
  if (!emittedTypes.has('O') && next.overline) prefixParts.push('\\O');
  if (!emittedTypes.has('K') && next.strike) prefixParts.push('\\K');

  const prefix = prefixParts.join('');
  if (!prefix && !next.wrappedBraces) return body;
  const shouldWrap = Boolean(next.wrappedBraces || prefix.length > 0);
  return shouldWrap ? `{${prefix}${body}}` : `${prefix}${body}`;
}
