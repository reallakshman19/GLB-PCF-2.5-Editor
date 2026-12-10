/**
 * editor/draft-command-parser.js
 * Shared precision token parser for HUD + Macro + future command palette.
 */

import { addPoint3, clonePoint3, distancePoint3, toPoint3 } from '../core/geometry/point3.js';

export const DRAFT_COMMAND_PARSER_VERSION = 'M4-DRAFT-PARSER-1.0.0';

function parseNumberStrict(token, label) {
  const value = Number(token);
  if (!Number.isFinite(value)) throw new Error(`Invalid ${label}: ${token}`);
  return value;
}

function normalizeAxisLock(axisLock) {
  const value = String(axisLock || '').trim().toUpperCase();
  if (value === 'X' || value === 'Y' || value === 'Z') return value;
  return 'X';
}

function buildResult(commandText, mode, fromPoint, toPoint, delta, axisLock, angleDeg, diagnostics) {
  return {
    ok: true,
    mode,
    fromPoint: clonePoint3(fromPoint),
    toPoint: clonePoint3(toPoint),
    delta: clonePoint3(delta),
    lengthMm: distancePoint3(fromPoint, toPoint),
    axisLock: axisLock || null,
    angleDeg: Number.isFinite(Number(angleDeg)) ? Number(angleDeg) : null,
    commandText,
    diagnostics: Array.isArray(diagnostics) ? diagnostics : [],
    parserVersion: DRAFT_COMMAND_PARSER_VERSION,
  };
}

const NUM_PAT = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?';
const EL_RE = new RegExp(`^EL(${NUM_PAT})/**
 * editor/draft-command-parser.js
 * Shared precision token parser for HUD + Macro + future command palette.
 */

import { addPoint3, clonePoint3, distancePoint3, toPoint3 } from '../core/geometry/point3.js';

export const DRAFT_COMMAND_PARSER_VERSION = 'M4-DRAFT-PARSER-1.0.0';

function parseNumberStrict(token, label) {
  const value = Number(token);
  if (!Number.isFinite(value)) throw new Error(`Invalid ${label}: ${token}`);
  return value;
}

function normalizeAxisLock(axisLock) {
  const value = String(axisLock || '').trim().toUpperCase();
  if (value === 'X' || value === 'Y' || value === 'Z') return value;
  return 'X';
}

function buildResult(commandText, mode, fromPoint, toPoint, delta, axisLock, angleDeg, diagnostics) {
  return {
    ok: true,
    mode,
    fromPoint: clonePoint3(fromPoint),
    toPoint: clonePoint3(toPoint),
    delta: clonePoint3(delta),
    lengthMm: distancePoint3(fromPoint, toPoint),
    axisLock: axisLock || null,
    angleDeg: Number.isFinite(Number(angleDeg)) ? Number(angleDeg) : null,
    commandText,
    diagnostics: Array.isArray(diagnostics) ? diagnostics : [],
    parserVersion: DRAFT_COMMAND_PARSER_VERSION,
  };
}

const NUM_PAT = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?';
, 'i');
const AXIS_RE = new RegExp(`^([XYZRD])(${NUM_PAT})$`, 'i');
const RELATIVE_RE = new RegExp(`^@(${NUM_PAT})\\s*,\\s*(${NUM_PAT})(?:\\s*,\\s*(${NUM_PAT}))?$`);
const ABSOLUTE_RE = new RegExp(`^(${NUM_PAT})\\s*,\\s*(${NUM_PAT})(?:\\s*,\\s*(${NUM_PAT}))?$`);
const BEARING_RE = new RegExp(`^@(${NUM_PAT})\\s*<\\s*(${NUM_PAT})$`);
const SCALAR_RE = new RegExp(`^(${NUM_PAT})$`);

function axisDelta(axis, value) {
  if (axis === 'X') return { x: value, y: 0, z: 0 };
  if (axis === 'Y') return { x: 0, y: value, z: 0 };
  return { x: 0, y: 0, z: value };
}

function parseAxisToken(commandText, fromPoint, token) {
  const match = token.match(AXIS_RE);
  if (!match) return null;
  const key = String(match[1]).toUpperCase();
  const numericValue = parseNumberStrict(match[2], 'axis value');
  let axis = key;
  let value = numericValue;
  if (key === 'R') {
    axis = 'Z';
    value = Math.abs(numericValue);
  } else if (key === 'D') {
    axis = 'Z';
    value = -Math.abs(numericValue);
  }
  const delta = axisDelta(axis, value);
  const toPoint = addPoint3(fromPoint, delta);
  return buildResult(commandText, 'axis', fromPoint, toPoint, delta, axis, null, []);
}

function parseRelativeVector(commandText, fromPoint, token) {
  const match = token.match(RELATIVE_RE);
  if (!match) return null;
  const delta = {
    x: parseNumberStrict(match[1], 'relative x'),
    y: parseNumberStrict(match[2], 'relative y'),
    z: match[3] !== undefined ? parseNumberStrict(match[3], 'relative z') : 0,
  };
  const toPoint = addPoint3(fromPoint, delta);
  return buildResult(commandText, 'relative', fromPoint, toPoint, delta, null, null, []);
}

function parseAbsoluteVector(commandText, fromPoint, token) {
  const match = token.match(ABSOLUTE_RE);
  if (!match) return null;
  const toPoint = {
    x: parseNumberStrict(match[1], 'absolute x'),
    y: parseNumberStrict(match[2], 'absolute y'),
    z: match[3] !== undefined ? parseNumberStrict(match[3], 'absolute z') : (fromPoint?.z ?? 0),
  };
  const delta = {
    x: toPoint.x - fromPoint.x,
    y: toPoint.y - fromPoint.y,
    z: toPoint.z - fromPoint.z,
  };
  return buildResult(commandText, 'absolute', fromPoint, toPoint, delta, null, null, []);
}

function parseRelativeBearing(commandText, fromPoint, token) {
  const match = token.match(BEARING_RE);
  if (!match) return null;
  const length = parseNumberStrict(match[1], 'bearing length');
  const angleDeg = parseNumberStrict(match[2], 'bearing angle');
  const angleRad = angleDeg * (Math.PI / 180);
  const delta = {
    x: length * Math.cos(angleRad),
    y: length * Math.sin(angleRad),
    z: 0,
  };
  const toPoint = addPoint3(fromPoint, delta);
  return buildResult(commandText, 'bearing', fromPoint, toPoint, delta, null, angleDeg, []);
}

function parseScalarLength(commandText, fromPoint, token, axisLock) {
  const match = token.match(SCALAR_RE);
  if (!match) return null;
  const length = parseNumberStrict(match[1], 'length');
  const axis = normalizeAxisLock(axisLock);
  const diagnostics = [];
  if (!axisLock) diagnostics.push('AXIS_LOCK_DEFAULTED_TO_X');
  const delta = axisDelta(axis, length);
  const toPoint = addPoint3(fromPoint, delta);
  return buildResult(commandText, 'length', fromPoint, toPoint, delta, axis, null, diagnostics);
}

/**
 * Parse one precision drafting token against a start point.
 */
export function parseDraftCommand(commandText, fromPoint, options) {
  const sourcePoint = toPoint3(fromPoint);
  const unresolved=fromPoint?.elevationBasis==='UNRESOLVED';
  const preserve=(result,explicitZ=false)=>{
    if(unresolved){result.fromPoint.elevationBasis='UNRESOLVED';if(!explicitZ&&result.toPoint)result.toPoint.elevationBasis='UNRESOLVED';}
    return result;
  };
  const sourceText = String(commandText || '').trim();
  const token = sourceText.toUpperCase();
  const opts = options && typeof options === 'object' ? options : {};

  if (!sourceText) {
    return {
      ok: false,
      mode: null,
      fromPoint: clonePoint3(sourcePoint),
      toPoint: null,
      delta: null,
      lengthMm: null,
      axisLock: null,
      angleDeg: null,
      commandText: sourceText,
      diagnostics: ['EMPTY_COMMAND'],
      parserVersion: DRAFT_COMMAND_PARSER_VERSION,
    };
  }

  const el=token.match(EL_RE);
  if(el){const z=parseNumberStrict(el[1],'absolute centreline elevation'),toPoint={...sourcePoint,z};return preserve(buildResult(sourceText,'absolute',sourcePoint,toPoint,{x:0,y:0,z:z-sourcePoint.z},'Z',null,[]),true);}

  const parsedBearing = parseRelativeBearing(sourceText, sourcePoint, token);
  if (parsedBearing) return preserve(parsedBearing);

  const parsedRelative = parseRelativeVector(sourceText, sourcePoint, token);
  if (parsedRelative) return preserve(parsedRelative);

  const parsedAbsolute = parseAbsoluteVector(sourceText, sourcePoint, token);
  if (parsedAbsolute) return preserve(parsedAbsolute,token.split(',').length===3);

  const parsedAxis = parseAxisToken(sourceText, sourcePoint, token);
  if (parsedAxis) return preserve(parsedAxis);

  const parsedLength = parseScalarLength(sourceText, sourcePoint, token, opts.axisLock);
  if (parsedLength) return preserve(parsedLength);

  return {
    ok: false,
    mode: null,
    fromPoint: clonePoint3(sourcePoint),
    toPoint: null,
    delta: null,
    lengthMm: null,
    axisLock: null,
    angleDeg: null,
    commandText: sourceText,
    diagnostics: ['UNSUPPORTED_COMMAND_TOKEN'],
    parserVersion: DRAFT_COMMAND_PARSER_VERSION,
  };
}

export function parseDraftCommandOrThrow(commandText, fromPoint, options) {
  const parsed = parseDraftCommand(commandText, fromPoint, options);
  if (!parsed.ok) {
    const reason = parsed.diagnostics?.join(', ') || 'Invalid token';
    throw new Error(`Draft command parse failed: ${reason} (${commandText})`);
  }
  return parsed;
}

/**
 * Canonical single-token entry point — alias for parseDraftCommand.
 * Use this in all new consumers (HUD, macro, recorder).
 *
 * @param {string} token    - single drafting token, e.g. "X1000", "@1000<45"
 * @param {object} context  - { fromPoint, axisLock? }
 */
export function parseDraftToken(token, context) {
  const ctx = context && typeof context === 'object' ? context : {};
  return parseDraftCommand(String(token || ''), ctx.fromPoint || { x: 0, y: 0, z: 0 }, ctx);
}

/**
 * Parse a sequence of draft tokens from a shared startPoint.
 * Each token is resolved relative to the toPoint of the previous token.
 *
 * @param {string[]} tokens     - array of drafting tokens
 * @param {object}   fromPoint  - start point { x, y, z }
 * @param {object}   [options]  - passed to parseDraftCommand for each token
 * @returns {{ ok: boolean, segments: object[], points: object[], diagnostics: string[] }}
 */
export function parseDraftTokens(tokens, fromPoint, options) {
  const segments = [];
  const points   = [{ ...(fromPoint || { x: 0, y: 0, z: 0 }) }];
  const diagnostics = [];
  let cursor = { ...(fromPoint || { x: 0, y: 0, z: 0 }) };
  let ok = true;

  for (const token of (tokens || [])) {
    const result = parseDraftCommand(String(token || ''), cursor, options);
    if (!result.ok) {
      ok = false;
      diagnostics.push(`Token "${token}": ${(result.diagnostics || []).join(', ')}`);
      break;
    }
    segments.push(result);
    cursor = result.toPoint;
    points.push({ ...cursor });
  }

  return { ok, segments, points, diagnostics };
}

/**
 * Like parseDraftTokens but throws on first invalid token.
 */
export function parseDraftTokensOrThrow(tokens, fromPoint, options) {
  const result = parseDraftTokens(tokens, fromPoint, options);
  if (!result.ok) {
    throw new Error(`Draft token sequence failed: ${result.diagnostics.join('; ')}`);
  }
  return result;
}
