import {sectionPropertyReport} from '../core/geometry/cad-section-properties.js';
import {contourMeasurement} from '../core/geometry/cad-contours.js';
import { nativeMeasurementUnits } from '../formats/dxf/native-units.js';
/**
 * macro/macro-cad-bridge.js
 *
 * Bridges Macro Engine / Macro Terminal commands directly to the native 2D CAD
 * DxfDocument & CadCommand stack (lossless Undo/Redo + native DXF export).
 * Pure ES module (no DOM or Three.js imports); operates through ctx.getCadCoordinator() or ctx.cadSession.
 */

import { parseDraftCommandOrThrow } from '../editor/draft-command-parser.js';
import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { DxfBlock } from '../formats/dxf/model/dxf-block.js';
import { computeEntityAreaAndPerimeter, computePolygonAreaAndPerimeter, documentMeasurement } from '../core/geometry/cad-area-math.js';
import { executeShapeMacroCommand } from './macro-cad-bridge-shapes.js';
import { executeModifyMacroCommand } from './macro-cad-bridge-modify.js';
import {
  AddEntityCommand,
  ArrayEntitiesCommand,
  CreateLayerCommand,
  CopyEntitiesCommand,
  RotateEntitiesCommand,
  ScaleEntitiesCommand,
  MirrorEntitiesCommand,
  FilletCommand,
  ChamferCommand,
  OffsetCommand,
  TrimEntitiesCommand,
  ExtendEntitiesCommand,
  BreakEntityCommand,
  ExplodeCommand,
  JoinCommand,
  MatchPropertiesCommand,
  AutoBendPolylineCommand,
  AutoTeeCommand,
} from '../core/commands/cad/index.js';

const clonePt = (p) => ({ x: Number(p?.x) || 0, y: Number(p?.y) || 0, z: Number(p?.z) || 0 });
const normAngle = (deg) => ((Number(deg) % 360) + 360) % 360;
const dist3 = (a, b) => Math.hypot((b.x || 0) - (a.x || 0), (b.y || 0) - (a.y || 0), (b.z || 0) - (a.z || 0));

function buildClampedKnots(n, degree) {
  const knots = [];
  const spans = Math.max(1, n - degree);
  for (let i = 0; i <= degree; i++) knots.push(0);
  for (let i = 1; i < spans; i++) knots.push(i);
  for (let i = 0; i <= degree; i++) knots.push(spans);
  return knots;
}

const KNOWN_OPT_KEYS = new Set([
  'START', 'END', 'AXIS', 'LAYER', 'RADIUS', 'R', 'ROT', 'H', 'HEIGHT',
  'D', 'D1', 'D2', 'DISTANCE', 'OD', 'BORE', 'PLANE', 'TYPE', 'COLOR',
  'SIDES', 'RATIO', 'PATTERN', 'ANGLE', 'SCALE', 'SOLID', 'SIZE', 'RATING', 'SUBTYPE', 'BOX',
]);

function splitArgsAndOpts(args = [], knownKeysOnly = false) {
  const opts = {};
  const values = [];
  for (const raw of args) {
    const token = String(raw || '').trim();
    if (!token) continue;
    const eq = token.indexOf('=');
    const key = eq > 0 ? token.slice(0, eq).trim().toUpperCase() : '';
    if (eq > 0 && !token.startsWith('@') && (!knownKeysOnly || KNOWN_OPT_KEYS.has(key))) {
      opts[key] = token.slice(eq + 1).trim();
    } else {
      values.push(token);
    }
  }
  return { opts, values };
}

export function resolveCadTarget(ctx = {}) {
  const coordinator = ctx.getCadCoordinator?.() || null;
  const session = coordinator?.session || ctx.cadSession || null;
  const renderer = coordinator?._ctx?.renderer || ctx.renderer || null;
  return { coordinator, session, renderer, hasDoc: Boolean(session?.hasDocument?.()) };
}

export function isCadMacroMode(ctx = {}) {
  if (ctx?.routeState?.active) return false;
  return resolveCadTarget(ctx).hasDoc;
}

export function parseCadPoint(token, basePoint = { x: 0, y: 0, z: 0 }, axisLock = 'X') {
  const text = String(token || '').trim();
  if (!text) throw new Error('Missing CAD coordinate token');
  const parsed = parseDraftCommandOrThrow(text, clonePt(basePoint), { axisLock });
  return clonePt(parsed.toPoint);
}

function resolvePointSequence(values, opts, ctx) {
  const origin = clonePt(ctx.workingOrigin || { x: 0, y: 0, z: 0 });
  const points = [];
  let closed = false;
  let cursor = clonePt(ctx.lastPoint || origin);
  if (opts.START) {
    const first = parseCadPoint(opts.START, cursor, opts.AXIS || 'X');
    points.push(first);
    cursor = first;
  }
  for (const tok of values) {
    const upper = tok.toUpperCase();
    if (upper === 'C' || upper === 'CLOSE') { closed = true; continue; }
    const pt = parseCadPoint(tok, cursor, opts.AXIS || 'X');
    points.push(pt);
    cursor = pt;
  }
  return { points, closed };
}

function commitEntity(target, entity, ctx, message, extra = {}) {
  const { session, renderer } = target;
  const layerId = entity.layerId || session.activeLayer || '0';
  entity.layerId = layerId;
  const res = session.executeCommand(new AddEntityCommand(entity, extra.commandOptions || {}));
  renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
  if (extra.lastPoint) ctx.lastPoint = clonePt(extra.lastPoint);
  ctx.lastEntities = [entity];
  return { cadEntity: entity, cadEntities: [entity], renderModel: res.renderModel, message };
}

function commitCommand(target, cmd, ctx, message) {
  const { session, renderer } = target;
  const res = session.executeCommand(cmd);
  renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
  const outEntities = cmd.createdEntities?.length ? cmd.createdEntities : (cmd.createdPolyline ? [cmd.createdPolyline] : []);
  if (outEntities.length) ctx.lastEntities = outEntities;
  return { cadEntities: outEntities, renderModel: res.renderModel, message };
}

function buildSymbolBlockFallback(compType, blockName) {
  const mkLine = (x1, y1, x2, y2) => new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: x1, y: y1, z: 0 }, end: { x: x2, y: y2, z: 0 } } });
  const mkCircle = (cx, cy, r) => new DxfEntity({ type: 'CIRCLE', layerId: '0', geometry: { center: { x: cx, y: cy, z: 0 }, radius: r } });
  const map = {
    VALVE: [mkLine(-150, -90, 150, 90), mkLine(-150, 90, 150, -90), mkLine(-150, -90, -150, 90), mkLine(150, -90, 150, 90)],
    FLANGE: [mkLine(-35, -140, -35, 140), mkLine(35, -140, 35, 140), mkLine(-150, 0, -35, 0), mkLine(35, 0, 150, 0)],
    TEE: [mkLine(-150, 0, 150, 0), mkLine(0, 0, 0, 200), mkLine(-60, 200, 60, 200), mkCircle(0, 0, 25)],
    SUPPORT: [mkLine(-120, -120, 120, 120), mkLine(-120, 120, 120, -120), mkCircle(0, 0, 90)],
  };
  return new DxfBlock({ name: blockName, basePoint: { x: 0, y: 0, z: 0 }, entities: map[compType] || map.VALVE });
}

export function executeCadMacroCommand(name, args, ctx) {
  const cmdName = String(name || '').toUpperCase();
  const target = resolveCadTarget(ctx);
  if (cmdName === 'CAD_NEW') {
    if (!target.coordinator) throw new Error('CAD coordinator is unavailable');
    const fileName = args[0] || 'drawing-2d.dxf';
    target.coordinator.newBlankDocument(fileName);
    ctx.lastPoint = { x: 0, y: 0, z: 0 };
    ctx.lastEntities = [];
    return { message: `CAD_NEW: Started blank 2D DXF (${fileName})`, cadEntities: [] };
  }
  if (!target.hasDoc) throw new Error(`${cmdName} requires an active 2D CAD document (click New 2D or run CAD_NEW)`);
  const { coordinator, session, renderer } = target;
  const doc = session.document;
  const { opts, values } = splitArgsAndOpts(args);
  const layerId = opts.LAYER || session.activeLayer || '0';

  if (cmdName === 'EXPORT_DXF') {
    const out = coordinator ? coordinator.saveDxf(values[0] || null) : session.saveDxf(values[0] || null);
    return { message: out.delivery==='download-failed' ? `EXPORT_DXF: Download failed (${out.error}); bytes prepared` : `EXPORT_DXF: ${out.delivery==='download-initiated'?'Download requested':'Bytes prepared'} ${out.fileName || 'drawing-2d.dxf'}`,delivery:out.delivery };
  }
  if (cmdName === 'UNDO') {
    const res = coordinator ? coordinator.undo() : session.undo();
    if (!res) return { message: 'UNDO: Nothing to undo' };
    if (!coordinator && renderer) renderer.renderCadModel?.(res.renderModel, { autoFit: false });
    return { message: `UNDO applied (${doc.entities.length} entities)` };
  }
  if (cmdName === 'REDO') {
    const res = coordinator ? coordinator.redo() : session.redo();
    if (!res) return { message: 'REDO: Nothing to redo' };
    if (!coordinator && renderer) renderer.renderCadModel?.(res.renderModel, { autoFit: false });
    return { message: `REDO applied (${doc.entities.length} entities)` };
  }
  if (cmdName === 'FIT') {
    renderer?.fitAll?.();
    return { message: 'FIT: Framed active drawing' };
  }
  const shapeRes = executeShapeMacroCommand(cmdName, args, ctx, {
    target, values, opts, layerId, parseCadPoint, resolvePointSequence, commitEntity, splitArgsAndOpts,
  });
  if (shapeRes) return shapeRes;
  const modRes = executeModifyMacroCommand(cmdName, args, ctx, { target, values, opts, parseCadPoint });
  if (modRes) return modRes;
  if (cmdName === 'LINE') {
    const { points, closed } = resolvePointSequence(values, opts, ctx);
    if (points.length < 2) throw new Error('LINE requires at least 2 points or START + displacement');
    const pts = closed && points.length >= 3 ? [...points, points[0]] : points;
    const created = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const ent = new DxfEntity({
        type: 'LINE', layerId,
        geometry: { start: clonePt(pts[i]), end: clonePt(pts[i + 1]) },
        state: { generated: true, modified: true },
      });
      commitEntity(target, ent, ctx, '', { lastPoint: pts[i + 1] });
      created.push(ent);
    }
    ctx.lastEntities = created;
    return { cadEntities: created, message: `CAD LINE created ${created.length} segment(s) -> (${Math.round(pts.at(-1).x)}, ${Math.round(pts.at(-1).y)})` };
  }
  if (cmdName === 'POLYLINE') {
    const { points, closed } = resolvePointSequence(values, opts, ctx);
    if (points.length < 2) throw new Error('POLYLINE requires at least 2 vertices');
    const poly = new DxfEntity({
      type: 'LWPOLYLINE', layerId,
      geometry: { vertices: points.map((p) => ({ x: p.x, y: p.y })), closed },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, poly, ctx, `CAD LWPOLYLINE created (${points.length} vertices${closed ? ', closed' : ''})`, { lastPoint: points.at(-1) });
  }
  if (cmdName === 'RECTANGLE' || cmdName === 'RECT') {
    if (values.length < 2 && !opts.START) throw new Error('RECTANGLE requires two corner points: RECTANGLE x1,y1 x2,y2');
    const { points } = resolvePointSequence(values, opts, ctx);
    if (points.length < 2) throw new Error('RECTANGLE requires two valid corners');
    const c1 = points[0], c2 = points[1];
    const rectPoly = new DxfEntity({
      type: 'LWPOLYLINE', layerId,
      geometry: {
        vertices: [{ x: c1.x, y: c1.y }, { x: c2.x, y: c1.y }, { x: c2.x, y: c2.y }, { x: c1.x, y: c2.y }],
        closed: true,
      },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, rectPoly, ctx, `CAD RECTANGLE created (${Math.round(Math.abs(c2.x - c1.x))}×${Math.round(Math.abs(c2.y - c1.y))} mm)`, { lastPoint: c2 });
  }
  if (cmdName === 'SPLINE' || cmdName === 'SPLINE_GUIDE') {
    const { points, closed } = resolvePointSequence(values, opts, ctx);
    if (points.length < 2) throw new Error('SPLINE requires at least 2 control points');
    const pts = closed && points.length >= 3 ? [...points, points[0]] : points;
    const degree = Math.min(3, pts.length - 1);
    const spline = new DxfEntity({
      type: 'SPLINE', layerId,
      geometry: { degree, controlPoints: pts.map(clonePt), fitPoints: pts.map(clonePt), knots: buildClampedKnots(pts.length, degree) },
      attributes: { flags: closed ? 9 : 8 },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, spline, ctx, `CAD SPLINE created (${pts.length} control points)`, { lastPoint: pts.at(-1) });
  }
  if (cmdName === 'CIRCLE') {
    if (!values.length) throw new Error('CIRCLE requires center point');
    const center = parseCadPoint(values[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    let radius = Number(opts.RADIUS || opts.R || 0);
    if (!radius && values[1]) {
      radius = Number.isFinite(Number(values[1])) ? Number(values[1]) : dist3(center, parseCadPoint(values[1], center));
    }
    if (!Number.isFinite(radius) || radius <= 0) throw new Error('CIRCLE requires a positive radius');
    const circle = new DxfEntity({ type: 'CIRCLE', layerId, geometry: { center, radius }, state: { generated: true, modified: true } });
    return commitEntity(target, circle, ctx, `CAD CIRCLE created (r=${Math.round(radius)} mm)`, { lastPoint: center });
  }
  if (cmdName === 'ARC') {
    if (!values.length) throw new Error('ARC requires center + start + end points (or R= START= END=)');
    const center = parseCadPoint(values[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    let radius = Number(opts.RADIUS || opts.R || 0);
    let startAngle = Number(opts.START || 0);
    let endAngle = Number(opts.END || 90);
    if (values.length >= 3) {
      const p1 = parseCadPoint(values[1], center), p2 = parseCadPoint(values[2], center);
      radius = dist3(center, p1);
      startAngle = normAngle((Math.atan2(p1.y - center.y, p1.x - center.x) * 180) / Math.PI);
      endAngle = normAngle((Math.atan2(p2.y - center.y, p2.x - center.x) * 180) / Math.PI);
    }
    if (!Number.isFinite(radius) || radius <= 0) throw new Error('ARC requires a positive radius');
    const arc = new DxfEntity({ type: 'ARC', layerId, geometry: { center, radius, startAngle, endAngle }, state: { generated: true, modified: true } });
    return commitEntity(target, arc, ctx, `CAD ARC created (r=${Math.round(radius)} mm)`, { lastPoint: center });
  }
  if (['VALVE', 'FLANGE', 'TEE', 'SUPPORT'].includes(cmdName)) {
    if (!values.length) throw new Error(`${cmdName} requires placement coordinate`);
    const pt = parseCadPoint(values[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const rot = opts.ROT != null ? Number(opts.ROT) : null;
    if (coordinator?.insertController) {
      const align = rot != null && Number.isFinite(rot) ? { point: pt, angleDeg: rot } : coordinator.insertController.computeAlignment(pt);
      const ent = coordinator.insertController.insertComponent(cmdName, align.point, align.angleDeg);
      if (ent) {
        if (opts.SIZE || opts.OD) ent.attributes.size = String(opts.SIZE || opts.OD);
        if (opts.RATING) ent.attributes.rating = String(opts.RATING);
        if (opts.SUBTYPE || opts.TYPE) ent.attributes.subtype = String(opts.SUBTYPE || opts.TYPE);
      }
      ctx.lastPoint = clonePt(align.point);
      ctx.lastEntities = ent ? [ent] : [];
      return { cadEntities: ent ? [ent] : [], message: `CAD ${cmdName} inserted at (${Math.round(align.point.x)}, ${Math.round(align.point.y)})` };
    }
    const blockName = `SYM_${cmdName}`;
    const ins = new DxfEntity({
      type: 'INSERT', layerId,
      geometry: { insertionPoint: pt, scale: { x: 1, y: 1, z: 1 }, rotation: Number(rot) || 0 },
      attributes: { blockName, componentType: cmdName, ...(opts.SIZE || opts.OD ? { size: String(opts.SIZE || opts.OD) } : {}), ...(opts.RATING ? { rating: String(opts.RATING) } : {}), ...(opts.SUBTYPE || opts.TYPE ? { subtype: String(opts.SUBTYPE || opts.TYPE) } : {}) },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, ins, ctx, `CAD ${cmdName} inserted`, { lastPoint: pt, commandOptions: { ensureBlock: { name: blockName, create: () => buildSymbolBlockFallback(cmdName, blockName) } } });
  }
  if (cmdName === 'DIM_LINEAR' || cmdName === 'DIM_ALIGNED') {
    if (values.length < 3) throw new Error(`${cmdName} requires 3 points: p1 p2 placement`);
    const p1 = parseCadPoint(values[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const p2 = parseCadPoint(values[1], p1);
    const p3 = parseCadPoint(values[2], p2);
    const dx = p2.x - p1.x, dy = p2.y - p1.y, len = Math.hypot(dx, dy);
    if (len < 1e-4) throw new Error(`${cmdName}: zero-length span`);
    const isAligned = cmdName === 'DIM_ALIGNED';
    const vertical = !isAligned && Math.abs(p3.x - (p1.x + p2.x) / 2) > Math.abs(p3.y - (p1.y + p2.y) / 2);
    const val = isAligned ? len : (vertical ? Math.abs(dy) : Math.abs(dx));
    const dimText = `${Math.round(val * 100) / 100} mm`;
    const dim = new DxfEntity({
      type: 'DIMENSION', layerId,
      geometry: { defPoints: { p10: isAligned ? p3 : (vertical ? { x: p3.x, y: p2.y, z: 0 } : { x: p2.x, y: p3.y, z: 0 }), p11: p3, p13: p1, p14: p2 } },
      attributes: { dimType: isAligned ? 1 : 0, text: dimText },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, dim, ctx, `CAD ${cmdName} created (${dimText})`, { lastPoint: p3 });
  }
  if (cmdName === 'DIM_RADIUS') {
    if (values.length < 2) throw new Error('DIM_RADIUS requires curveId and placement point');
    const curve = doc.getEntity(values[0]) || session.getEntity(values[0]);
    if (!curve || !['CIRCLE', 'ARC'].includes(curve.type)) throw new Error('DIM_RADIUS requires a CIRCLE or ARC entity ID');
    const c = curve.geometry.center, r = curve.geometry.radius;
    const p3 = parseCadPoint(values[1], c);
    let dx = p3.x - c.x, dy = p3.y - c.y, d = Math.hypot(dx, dy);
    if (d < 1e-4) { dx = 1; dy = 0; d = 1; }
    const ux = dx / d, uy = dy / d, outLen = Math.max(r * 1.45, d);
    const pEdge = { x: c.x + r * ux, y: c.y + r * uy, z: c.z ?? 0 };
    const pOut = { x: c.x + outLen * ux, y: c.y + outLen * uy, z: c.z ?? 0 };
    const dimText = `R${Math.round(r * 100) / 100} mm`;
    const dim = new DxfEntity({
      type: 'DIMENSION', layerId,
      geometry: { defPoints: { p10: c, p11: pOut, p13: pEdge, p14: pOut } },
      attributes: { dimType: 4, text: dimText },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, dim, ctx, `CAD DIM_RADIUS created (${dimText})`, { lastPoint: pOut });
  }
  if (cmdName === 'MTEXT' || cmdName === 'LABEL') {
    const textVals = args.filter((t) => !/^(?:H|HEIGHT|LAYER)=\S+$/i.test(String(t)));
    const pt = parseCadPoint(textVals[0] || values[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const rawRest = textVals.slice(1);
    if (!pt || !rawRest.length) throw new Error(`${cmdName} requires coordinate and text: MTEXT x,y "note" [H=120]`);
    const text = rawRest.join(' ').replace(/^["']|["']$/g, '').trim();
    const height = Math.max(10, Number(opts.H || opts.HEIGHT || 120));
    const mtext = new DxfEntity({
      type: 'MTEXT', layerId,
      geometry: { insertionPoint: pt, direction: { x: 1, y: 0, z: 0 }, extrusion: { x: 0, y: 0, z: 1 } },
      attributes: { text, height, rotation: 0, attachmentPoint: 1, width: Math.max(1200, text.length * height * 0.8) },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, mtext, ctx, `CAD MTEXT created: ${text}`, { lastPoint: pt });
  }
  if (cmdName === 'FILLET' || cmdName === 'CHAMFER' || cmdName === 'OFFSET') {
    const mc = coordinator?.modifyController;
    if (cmdName === 'FILLET') {
      const r = Number(opts.R ?? opts.RADIUS ?? (values.length === 1 ? values[0] : NaN));
      if (Number.isFinite(r) && values.length < 2) { mc?.setParam?.('filletRadius', r); return { message: `FILLET radius set to ${r} mm` }; }
      return commitCommand(target, new FilletCommand({ entity1Id: values[0], entity2Id: values[1], radius: Number.isFinite(r) ? r : (mc?.params?.filletRadius ?? 50) }), ctx, `FILLET applied`);
    }
    if (cmdName === 'CHAMFER') {
      const d1 = Number(opts.D1 ?? opts.D ?? (values.length === 1 ? values[0] : NaN));
      const d2 = Number(opts.D2 ?? d1);
      if (Number.isFinite(d1) && values.length < 2) { mc?.setParam?.('chamferDist1', d1); mc?.setParam?.('chamferDist2', d2); return { message: `CHAMFER D1=${d1}, D2=${d2} mm` }; }
      return commitCommand(target, new ChamferCommand({ entity1Id: values[0], entity2Id: values[1], dist1: Number.isFinite(d1) ? d1 : 50, dist2: Number.isFinite(d2) ? d2 : 50 }), ctx, `CHAMFER applied`);
    }
    const d = Number(opts.D ?? opts.DISTANCE ?? (values.length === 1 ? values[0] : NaN));
    if (Number.isFinite(d) && values.length < 2) { mc?.setParam?.('offsetDistance', d); return { message: `OFFSET distance set to ${d} mm` }; }
    const sidePt = values[1] ? parseCadPoint(values[1], { x: 0, y: 0, z: 0 }) : { x: 0, y: 100, z: 0 };
    return commitCommand(target, new OffsetCommand({ entityId: values[0], distance: Number.isFinite(d) ? d : (mc?.params?.offsetDistance ?? 100), sidePoint: sidePt }), ctx, `OFFSET applied`);
  }
  if (cmdName === 'MIRROR') {
    if (values.length < 2) throw new Error('MIRROR requires axis points: MIRROR [id] p1 p2');
    const idParts = String(values[0] || '').split(',').map((s) => s.trim()).filter(Boolean);
    const hasId = values.length >= 3 && idParts.length > 0 && idParts.every((id) => doc.getEntity(id));
    const ids = hasId ? idParts : (session.selectionManager?.getIds()?.length ? session.selectionManager.getIds() : (ctx.lastEntities?.map((e) => e.id).filter(Boolean) || []));
    const p1 = parseCadPoint(hasId ? values[1] : values[0], { x: 0, y: 0, z: 0 });
    const p2 = parseCadPoint(hasId ? values[2] : values[1], p1);
    const mCmd = new MirrorEntitiesCommand(ids, p1, p2);
    const res = commitCommand(target, mCmd, ctx, `MIRROR created ${mCmd.createdEntities?.length || ids.length} entity(s)`);
    ctx.lastEntities = mCmd.createdEntities || ctx.lastEntities;
    return res;
  }
  if (cmdName === 'COPY' || cmdName === 'COPY_ENT') {
    const idParts = String(values[0] || '').split(',').map((s) => s.trim()).filter(Boolean);
    const hasId = values.length >= 2 && idParts.length > 0 && idParts.every((id) => doc.getEntity(id));
    const ids = hasId ? idParts : (session.selectionManager?.getIds()?.length ? session.selectionManager.getIds() : (ctx.lastEntities?.map((e) => e.id).filter(Boolean) || []));
    const deltaPt = parseCadPoint(hasId ? values[1] : values[0], { x: 0, y: 0, z: 0 });
    const cCmd = new CopyEntitiesCommand(ids, deltaPt.x, deltaPt.y, deltaPt.z || 0);
    const res = commitCommand(target, cCmd, ctx, `COPY created ${cCmd.createdEntities?.length || ids.length} entity(s)`);
    ctx.lastEntities = cCmd.createdEntities || ctx.lastEntities;
    return res;
  }
  if (cmdName === 'SCALE' || cmdName === 'SCALE_ENT') {
    const hasId = values.length >= 2 && Boolean(doc.getEntity(values[0]));
    const rawFactor = hasId ? values[1] : values[0];
    const axis = String(rawFactor).split(',');
    const factor = axis.length === 2 || axis.length === 3 ? { x: Number(axis[0]), y: Number(axis[1]), z: Number(axis[2] ?? 1) } : Number(rawFactor);
    const ids = hasId ? [values[0]] : (session.selectionManager?.getIds()?.length ? session.selectionManager.getIds() : (ctx.lastEntities?.map((e) => e.id).filter(Boolean) || []));
    const baseTok = hasId ? values[2] : values[1];
    const base = baseTok ? parseCadPoint(baseTok, { x: 0, y: 0, z: 0 }) : { x: 0, y: 0, z: 0 };
    return commitCommand(target, new ScaleEntitiesCommand(ids, base, factor), ctx, `SCALE (${typeof factor==='number'?factor:[factor.x,factor.y,factor.z].join(',')}x) applied`);
  }
  if (cmdName === 'ROTATE') {
    const hasId = values.length >= 2 && doc.getEntity(values[0]);
    const ids = hasId ? [values[0]] : (session.selectionManager?.getIds()?.length ? session.selectionManager.getIds() : (ctx.lastEntities?.map((e) => e.id).filter(Boolean) || []));
    const angleDeg = Number(hasId ? values[1] : values[0]);
    if (!Number.isFinite(angleDeg)) throw new Error('ROTATE requires numeric angle: ROTATE [id] angle [px,py]');
    const pivotTok = hasId ? values[2] : values[1];
    const base = pivotTok ? parseCadPoint(pivotTok, { x: 0, y: 0, z: 0 }) : { x: 0, y: 0, z: 0 };
    return commitCommand(target, new RotateEntitiesCommand(ids, base, angleDeg), ctx, `ROTATE (${angleDeg}°) applied`);
  }
  if (cmdName === 'BREAK') {
    if (values.length < 2) throw new Error('BREAK requires entityId and point1 [point2]');
    const p1 = parseCadPoint(values[1], { x: 0, y: 0, z: 0 });
    const p2 = values[2] ? parseCadPoint(values[2], p1) : null;
    const bCmd = new BreakEntityCommand({ entityId: values[0], point1: p1, point2: p2 });
    const res = commitCommand(target, bCmd, ctx, `BREAK applied to ${values[0]}`);
    if (bCmd.createdEntities?.length) ctx.lastEntities = bCmd.createdEntities;
    return res;
  }
  if (cmdName === 'JOIN') {
    const ids = values.length ? values : (session.selectionManager?.getIds()?.length ? session.selectionManager.getIds() : (ctx.lastEntities?.map((e) => e.id).filter(Boolean) || []));
    if (ids.length < 2) throw new Error('JOIN requires at least 2 entity IDs');
    const jCmd = new JoinCommand(ids);
    const res = commitCommand(target, jCmd, ctx, `JOIN merged ${ids.length} entities`);
    if (jCmd.createdPolyline) ctx.lastEntities = [jCmd.createdPolyline];
    return res;
  }
  if (cmdName === 'EXPLODE') {
    const ids = values.length ? values : (session.selectionManager?.getIds()?.length ? session.selectionManager.getIds() : (ctx.lastEntities?.map((e) => e.id).filter(Boolean) || []));
    if (!ids.length) throw new Error('EXPLODE requires at least 1 entity ID or active selection');
    const xCmd = new ExplodeCommand(ids);
    const res = commitCommand(target, xCmd, ctx, `EXPLODE expanded ${ids.length} entity(s)`);
    if (xCmd.createdEntities?.length) ctx.lastEntities = xCmd.createdEntities;
    return res;
  }
  if (cmdName === 'MATCHPROP') {
    if (!values[0]) throw new Error('MATCHPROP requires sourceId and targetId(s)');
    const srcId = values[0];
    const tgtIds = values.slice(1).length
      ? values.slice(1)
      : (session.selectionManager?.getIds()?.filter((id) => id !== srcId) || []);
    if (!tgtIds.length) throw new Error('MATCHPROP requires at least 1 target entity ID');
    const mCmd = new MatchPropertiesCommand(srcId, tgtIds);
    return commitCommand(target, mCmd, ctx, `MATCHPROP applied from ${srcId} to ${tgtIds.length} entity(s)`);
  }
  if (cmdName === 'ARRAY') {
    let idx = 0;
    let ids = [];
    if (values[0] && !/^(RECT|POLAR)$/i.test(values[0]) && doc.getEntity(values[0])) {
      ids = [values[0]];
      idx = 1;
    } else {
      ids = session.selectionManager?.getIds()?.length ? session.selectionManager.getIds() : (ctx.lastEntities?.map((e) => e.id).filter(Boolean) || []);
    }
    if (!ids.length) throw new Error('ARRAY requires source entities');
    const mode = String(values[idx] || 'RECT').toUpperCase();
    let params;
    if (mode === 'POLAR') {
      const count = Number(values[idx + 1]);
      const center = parseCadPoint(values[idx + 2] || '0,0', { x: 0, y: 0, z: 0 });
      const angTok = values[idx + 3];
      const fillAngleDeg = angTok && !/NOROTATE/i.test(angTok) ? Number(angTok) : 360;
      const rotateItems = !values.some((v) => /NOROTATE/i.test(v));
      params = { mode: 'POLAR', count, center, fillAngleDeg, rotateItems };
    } else {
      params = {
        mode: 'RECT',
        rows: Number(values[idx + 1] ?? 1),
        cols: Number(values[idx + 2] ?? 2),
        rowSpacing: Number(values[idx + 3] ?? 500),
        colSpacing: Number(values[idx + 4] ?? 500),
      };
    }
    return commitCommand(target, new ArrayEntitiesCommand(ids, params), ctx, `ARRAY (${mode}) created copies`);
  }
  if(cmdName==='SECTIONPROPS'){
    const ids=values.flatMap(x=>String(x).split(',')).filter(Boolean),selected=ids.map(id=>doc.getEntity(id));
    const report=sectionPropertyReport(selected.filter(Boolean),doc,{densityKgM3:opts.DENSITY,mmPerUnit:opts.MM_PER_UNIT});
    if(selected.some(e=>!e)){report.issues.push({code:'missing-source-entity'});report.properties=null;report.physical=null;}
    return {message:report.properties?'Section area='+report.properties.area+' '+report.unit+'²':'Section: '+report.issues.map(x=>x.code).join(', '),report};
  }
  if (cmdName === 'AREA') {
    if(values.length>1){const selected=values.map(id=>doc.getEntity(id));if(selected.every(Boolean)){const m=documentMeasurement(contourMeasurement(selected),doc);return {message:m.summary,areaMm2:m.areaMm2,perimeterMm:m.perimeterMm,nativeArea:m.nativeArea,nativePerimeter:m.nativePerimeter,unit:m.unit,issues:m.issues};}}
    if (values.length === 1) {
      const ent = doc.getEntity(values[0]) || session.getEntity(values[0]);
      const m = documentMeasurement(computeEntityAreaAndPerimeter(ent),doc);
      if (!m) throw new Error(`AREA unsupported or missing entity: ${values[0]}`);
      return { message: m.summary, areaMm2: m.areaMm2, perimeterMm: m.perimeterMm,nativeArea:m.nativeArea,nativePerimeter:m.nativePerimeter,unit:m.unit };
    }
    if (values.length < 3) throw new Error('AREA requires entityId or >= 3 polygon points');
    const { points } = resolvePointSequence(values, opts, ctx);
    const m = documentMeasurement(computePolygonAreaAndPerimeter(points, true),doc);
    return { message: m.summary, areaMm2: m.areaMm2, perimeterMm: m.perimeterMm,nativeArea:m.nativeArea,nativePerimeter:m.nativePerimeter,unit:m.unit };
  }
  if (cmdName === 'TRIM' || cmdName === 'EXTEND') {
    if (values.length < 3) throw new Error(`${cmdName} requires entityId edgeId[,edgeId2] pickX,pickY`);
    const edges = String(values[1]).split(',').map((s) => s.trim()).filter(Boolean);
    const pt = parseCadPoint(values[2], { x: 0, y: 0, z: 0 });
    const cmd = cmdName === 'TRIM'
      ? new TrimEntitiesCommand({ entityId: values[0], cuttingEdgeIds: edges, clickPoint: pt })
      : new ExtendEntitiesCommand({ entityId: values[0], boundaryEdgeIds: edges, pickPoint: pt });
    return commitCommand(target, cmd, ctx, `${cmdName} applied to ${values[0]}`);
  }
  if (cmdName === 'AUTO_BEND') {
    const optR = Number(opts.R ?? opts.RADIUS);
    if (values.length === 0 && Number.isFinite(optR)) {
      coordinator?.routingModifyController?.setBendRadius?.(optR);
      return { message: `AUTO_BEND radius set to ${optR} mm` };
    }
    if (values.length < 2) throw new Error('AUTO_BEND requires polylineId vertexIndex [R=150]');
    const radius = Number(opts.R ?? opts.RADIUS ?? values[2] ?? 150);
    return commitCommand(target, new AutoBendPolylineCommand({ entityId: values[0], vertexIndex: Number(values[1]), radius }), ctx, `AUTO_BEND applied (R=${radius})`);
  }
  if (cmdName === 'AUTO_TEE') {
    let [hId, bId] = values;
    if (!hId || !bId) {
      const lines = doc.entities.filter((e) => !e.state?.deleted && e.type === 'LINE');
      if (lines.length < 2) throw new Error('AUTO_TEE needs 2 LINE entities');
      hId = lines[lines.length - 2].id;
      bId = lines[lines.length - 1].id;
    }
    return commitCommand(target, new AutoTeeCommand({ headerId: hId, branchId: bId }), ctx, `AUTO_TEE welded (${hId}, ${bId})`);
  }
  if (cmdName === 'LIST') {
    const want = values[0] ? values[0].toUpperCase() : null;
    const list = doc.entities.filter((e) => !e.state?.deleted && (!want || e.type === want));
    return { message: `CAD ${want || 'ENTITIES'}: ${list.length}`, lines: list.slice(0, 50).map((e) => `${e.handle || e.id}  ${e.type}  layer=${e.layerId}`) };
  }
  if (cmdName === 'DIST') {
    if (values.length < 2) throw new Error('DIST requires 2 points');
    const a = parseCadPoint(values[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const b = parseCadPoint(values[1], a);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const ang = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    return { message: `DIST: ${Math.round(dist3(a, b) * 100) / 100} ${nativeMeasurementUnits(doc).unit} (ΔX=${dx.toFixed(1)}, ΔY=${dy.toFixed(1)}, ∠=${ang.toFixed(1)}°)` };
  }
  if (cmdName === 'INSPECT') {
    const ent = doc.getEntity(values[0]) || session.getEntity(values[0]);
    if (!ent) throw new Error(`No CAD entity found: ${values[0]}`);
    return { message: `${ent.handle || ent.id} ${ent.type}`, lines: [`layer=${ent.layerId}`, `geom=${JSON.stringify(ent.geometry)}`, `attrs=${JSON.stringify(ent.attributes)}`] };
  }
  if (cmdName === 'LAYER_NEW') {
    if (!values[0]) throw new Error('LAYER_NEW requires layer name: LAYER_NEW <name> [COLOR=1]');
    const colorIndex = Number(opts.COLOR ?? opts.C ?? values[1] ?? 7);
    const cmd = new CreateLayerCommand({ name: values[0], colorIndex });
    session.executeCommand(cmd);
    session.setActiveLayer?.(cmd.createdLayer.name);
    coordinator?.layerManager?.refresh?.();
    return { message: `LAYER_NEW created '${cmd.createdLayer.name}' (ACI ${cmd.createdLayer.colorIndex})` };
  }
  if (cmdName === 'LAYER_USE' || cmdName === 'LAYER_SET') {
    if (!values[0]) throw new Error(`${cmdName} requires layer name`);
    const found = doc.getLayer(values[0]);
    if (!found) throw new Error(`Layer not found: ${values[0]}`);
    session.setActiveLayer?.(found.name);
    coordinator?.layerManager?.refresh?.();
    return { message: `Active layer set to '${found.name}'` };
  }
  throw new Error(`Unsupported CAD macro command: ${cmdName}`);
}

export const CAD_MACRO_COMMANDS = Object.freeze([
  'CAD_NEW', 'EXPORT_DXF', 'UNDO', 'REDO', 'FIT',
  'RECTANGLE', 'RECT', 'POLYGON', 'ELLIPSE', 'LEADER', 'HATCH', 'RAY', 'XLINE',
  'BLOCK', 'INSERT', 'LAYISO', 'LAYOFF', 'LAYON', 'LAYCUR',
  'COPY', 'COPY_ENT', 'SCALE', 'SCALE_ENT', 'ROTATE', 'ARRAY', 'AREA', 'SECTIONPROPS',
  'DIM_LINEAR', 'DIM_ALIGNED', 'DIM_RADIUS', 'MTEXT',
  'FILLET', 'CHAMFER', 'OFFSET', 'TRIM', 'EXTEND', 'BREAK', 'JOIN', 'EXPLODE', 'MATCHPROP', 'AUTO_BEND', 'AUTO_TEE',
  'MOVE', 'STRETCH', 'DELETE', 'OCR_CONVERT',
  'LAYER_NEW', 'LAYER_USE', 'LAYER_SET',
]);

export function registerCadMacroCommands(registerFn, getExistingFn = null) {
  for (const name of CAD_MACRO_COMMANDS) {
    const existing = typeof getExistingFn === 'function' ? getExistingFn(name) : null;
    if (existing) {
      registerFn(name, (args, ctx) => (isCadMacroMode(ctx) ? executeCadMacroCommand(name, args, ctx) : existing(args, ctx)));
    } else {
      registerFn(name, (args, ctx) => executeCadMacroCommand(name, args, ctx));
    }
  }
}

