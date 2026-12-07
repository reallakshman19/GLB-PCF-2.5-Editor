/**
 * macro/macro-cad-bridge-shapes.js
 *
 * Modular CAD Macro Engine handlers for POLYGON, ELLIPSE, LEADER, and HATCH
 * keeping macro-cad-bridge.js concise and under the 600-line gate.
 */

import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { AddEntityCommand, CompositeCadCommand, CreateBlockCommand } from '../core/commands/cad/index.js';
import { buildRegularPolygonVertices, buildEllipseGeometry } from '../core/geometry/cad-primitive-generators.js';
import { isolateLayers, turnOffLayers, turnAllLayersOn } from '../js/ui/cad/cad-layer-quick-ops.js';
import { DxfRenderAdapter } from '../formats/dxf/render/dxf-render-adapter.js';

export function executeShapeMacroCommand(cmdName, args, ctx, helpers) {
  const { target, values, opts, layerId, parseCadPoint, resolvePointSequence, commitEntity, splitArgsAndOpts } = helpers;
  const { session, renderer } = target;
  const doc = session.document;

  if (cmdName === 'RAY' || cmdName === 'XLINE') {
    if (values.length < 2) throw new Error(`${cmdName} requires origin and direction point: ${cmdName} x1,y1 x2,y2`);
    const p1 = parseCadPoint(values[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const p2 = parseCadPoint(values[1], p1);
    const dx = p2.x - p1.x, dy = p2.y - p1.y, dz = (p2.z || 0) - (p1.z || 0);
    const len = Math.hypot(dx, dy, dz);
    if (!(len > 1e-9)) throw new Error(`${cmdName} requires two distinct points`);
    const ent = new DxfEntity({
      type: cmdName, layerId,
      geometry: { point: p1, direction: { x: dx / len, y: dy / len, z: dz / len } },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, ent, ctx, `CAD ${cmdName} created`, { lastPoint: p1 });
  }

  if (cmdName === 'POLYGON') {
    const polyVals = values.filter((v) => !/^(CIRCUMSCRIBED|INSCRIBED)$/i.test(v));
    const inscribed = !values.some((v) => /^CIRCUMSCRIBED$/i.test(v)) && !/^CIRCUMSCRIBED$/i.test(String(opts.FIT || ''));
    const rOpt = Number(opts.R ?? opts.RADIUS);
    if (!polyVals.length || (polyVals.length < 2 && !(Number.isFinite(rOpt) && rOpt > 0))) {
      throw new Error('POLYGON requires center and vertex/radius point: POLYGON cx,cy rx,ry [SIDES=6]');
    }
    const center = parseCadPoint(polyVals[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    let ref;
    const scalar = polyVals[1]?.match(/^(?:R\s*=\s*)?([+-]?\d+(?:\.\d+)?)$/i);
    if (Number.isFinite(rOpt) && rOpt > 0 && !polyVals[1]) {
      ref = { x: center.x + rOpt, y: center.y, z: center.z || 0 };
    } else if (scalar && Number(scalar[1]) > 0) {
      ref = { x: center.x + Number(scalar[1]), y: center.y, z: center.z || 0 };
    } else {
      ref = parseCadPoint(polyVals[1], center);
    }
    const sides = Number(opts.SIDES ?? polyVals[2] ?? 6);
    const vertices = buildRegularPolygonVertices(center, ref, sides, { inscribed });
    const poly = new DxfEntity({
      type: 'LWPOLYLINE',
      layerId,
      geometry: { vertices, closed: true },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, poly, ctx, `CAD POLYGON (${vertices.length} sides) created`, { lastPoint: center });
  }

  if (cmdName === 'ELLIPSE') {
    if (values.length < 2) throw new Error('ELLIPSE requires center and major axis point: ELLIPSE cx,cy mx,my [RATIO=0.5|px,py]');
    const center = parseCadPoint(values[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const majorPt = parseCadPoint(values[1], center);
    const majorLen = Math.hypot(majorPt.x - center.x, majorPt.y - center.y);
    let minorInput = majorLen * 0.5;
    if (opts.RATIO != null) {
      minorInput = Number(opts.RATIO) * majorLen;
    } else if (values[2]) {
      const mScalar = values[2].match(/^([+-]?\d+(?:\.\d+)?)$/);
      minorInput = mScalar ? Number(mScalar[1]) : parseCadPoint(values[2], center);
    }
    const geom = buildEllipseGeometry(center, majorPt, minorInput);
    const ellipse = new DxfEntity({
      type: 'ELLIPSE',
      layerId,
      geometry: geom,
      state: { generated: true, modified: true },
    });
    return commitEntity(target, ellipse, ctx, `CAD ELLIPSE created (ratio=${geom.ratio.toFixed(3)})`, { lastPoint: center });
  }

  if (cmdName === 'LEADER') {
    const lv = args.filter((t) => !/^(?:H|HEIGHT|LAYER)=\S+$/i.test(String(t)));
    if (lv.length < 2) throw new Error('LEADER requires tip and landing points: LEADER x1,y1 x2,y2 ["NOTE"]');
    const tip = parseCadPoint(lv[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const landing = parseCadPoint(lv[1], tip);
    const noteText = lv.slice(2).join(' ').replace(/^["']|["']$/g, '').trim() || 'NOTE';
    const height = Math.max(10, Number(opts.H ?? opts.HEIGHT ?? 220));
    const dx = landing.x - tip.x;
    const leader = new DxfEntity({
      type: 'LEADER',
      layerId,
      geometry: { vertices: [tip, landing] },
      state: { generated: true, modified: true },
    });
    const mtext = new DxfEntity({
      type: 'MTEXT',
      layerId,
      geometry: { insertionPoint: { x: landing.x + (dx >= 0 ? 40 : -40), y: landing.y + height * 0.5, z: landing.z || 0 }, direction: { x: 1, y: 0, z: 0 }, extrusion: { x: 0, y: 0, z: 1 } },
      attributes: { text: noteText, height, rotation: 0, attachmentPoint: dx >= 0 ? 1 : 3, width: Math.max(1200, noteText.length * height * 0.8) },
      state: { generated: true, modified: true },
    });
    const cmd = new CompositeCadCommand([new AddEntityCommand(leader), new AddEntityCommand(mtext)], 'ADD_LEADER', 'Create Leader Callout');
    const res = session.executeCommand(cmd);
    renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    ctx.lastPoint = { ...landing };
    ctx.lastEntities = [leader, mtext];
    return { cadEntity: leader, cadEntities: [leader, mtext], renderModel: res.renderModel, message: `CAD LEADER created ("${noteText}")` };
  }

  if (cmdName === 'HATCH') {
    const cleanVals = values.filter((v) => !/^SOLID$/i.test(v));
    const isSolid = values.some((v) => /^SOLID$/i.test(v)) || String(opts.PATTERN || '').toUpperCase() === 'SOLID' || Boolean(opts.SOLID);
    const patternName = String(opts.PATTERN || (isSolid ? 'SOLID' : 'ANSI31'));
    const angle = Number(opts.ANGLE ?? 45);
    const scale = Number(opts.SCALE ?? 1) || 1;
    let boundaryPts = [];
    let elev = 0;

    const selId = !cleanVals.length ? (session.selectionManager?.getIds?.()?.[0] || '') : '';
    const entityRef = cleanVals.length === 1 ? cleanVals[0] : selId;
    if (entityRef && doc.getEntity(entityRef)) {
      const ent = doc.getEntity(entityRef);
      if (ent.type === 'CIRCLE' && ent.geometry?.center && ent.geometry?.radius > 0) {
        boundaryPts = buildRegularPolygonVertices(ent.geometry.center, { x: ent.geometry.center.x + ent.geometry.radius, y: ent.geometry.center.y }, 48);
      } else if (Array.isArray(ent.geometry?.vertices) && ent.geometry.vertices.length >= 3) {
        boundaryPts = ent.geometry.vertices.map((v) => ({ x: v.x, y: v.y, z: v.z ?? ent.geometry.elevation ?? 0 }));
        elev = ent.geometry.elevation ?? 0;
      }
    } else if (cleanVals.length >= 3) {
      boundaryPts = resolvePointSequence(cleanVals, opts, ctx).points;
    }

    if (boundaryPts.length < 3) throw new Error('HATCH requires boundary entityId or >= 3 polygon points');
    const hatch = new DxfEntity({
      type: 'HATCH',
      layerId,
      geometry: { boundaries: [{ points: boundaryPts }], elevation: elev },
      attributes: { patternName, isSolid, angle, scale },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, hatch, ctx, `CAD HATCH (${patternName}) created`, { lastPoint: boundaryPts.at(-1) });
  }

  if (cmdName === 'BLOCK') {
    if (!values.length) throw new Error('BLOCK requires name: BLOCK <name> [ids...] [BASE=x,y]');
    const blockName = values[0];
    const base = opts.BASE ? parseCadPoint(opts.BASE, { x: 0, y: 0, z: 0 }) : { x: 0, y: 0, z: 0 };
    const selIds = session.selectionManager?.getIds?.() || [];
    const targetIds = values.slice(1).length
      ? values.slice(1).flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter(Boolean)
      : (selIds.length ? selIds : (ctx.lastEntities || []).map((e) => e?.id).filter(Boolean));
    if (!targetIds.length) throw new Error('BLOCK requires selected or listed entity IDs');
    const cmd = new CreateBlockCommand(blockName, targetIds, base, { layerId });
    const res = session.executeCommand(cmd);
    renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    ctx.lastPoint = { ...base };
    ctx.lastEntities = cmd.createdEntity ? [cmd.createdEntity] : [];
    return { cadEntity: cmd.createdEntity, cadBlock: cmd.createdBlock, renderModel: res.renderModel, message: `CAD BLOCK '${blockName}' created (${targetIds.length} entities)` };
  }

  if (cmdName === 'INSERT') {
    if (values.length < 2) throw new Error('INSERT requires blockName and point: INSERT <name> x,y [ROT=0] [SCALE=1]');
    const blockName = values[0];
    if (!doc.getBlock(blockName)) throw new Error(`Unknown DXF block: ${blockName}`);
    const pt = parseCadPoint(values[1], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const rot = Number(opts.ROT ?? opts.ANGLE ?? 0) || 0;
    const scale = Number(opts.SCALE ?? 1) || 1;
    const ins = new DxfEntity({
      type: 'INSERT',
      layerId,
      geometry: { insertionPoint: pt, scale: { x: scale, y: scale, z: scale }, rotation: rot },
      attributes: { blockName },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, ins, ctx, `CAD INSERT '${blockName}' at (${Math.round(pt.x)}, ${Math.round(pt.y)})`, { lastPoint: pt });
  }

  if (cmdName === 'LAYISO' || cmdName === 'LAYOFF' || cmdName === 'LAYON' || cmdName === 'LAYCUR') {
    if (cmdName === 'LAYCUR') {
      const targetLayer = values[0] || session.getEntity(session.selectionManager?.getIds?.()?.[0])?.layerId || '0';
      if (!doc.getLayer(targetLayer)) throw new Error(`Layer not found: ${targetLayer}`);
      session.setActiveLayer?.(targetLayer);
      target.coordinator?.layerManager?.refresh?.();
      return { message: `LAYCUR: active layer set to '${targetLayer}'` };
    }
    if (cmdName === 'LAYON') turnAllLayersOn(doc);
    else if (cmdName === 'LAYISO') isolateLayers(doc, values.length ? values : [session.activeLayer || '0'], session);
    else if (cmdName === 'LAYOFF') turnOffLayers(doc, values.length ? values : [session.activeLayer || '0'], session);
    session.renderModel = DxfRenderAdapter.buildRenderModel(doc);
    renderer?.renderCadModel?.(session.renderModel, { autoFit: false });
    target.coordinator?.layerManager?.refresh?.();
    return { message: `${cmdName} applied`, renderModel: session.renderModel };
  }

  return null;
}
