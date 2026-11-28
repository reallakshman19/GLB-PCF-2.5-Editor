/**
 * macro/macro-cad-bridge-shapes.js
 *
 * Modular CAD Macro Engine handlers for POLYGON, ELLIPSE, LEADER, and HATCH
 * keeping macro-cad-bridge.js concise and under the 600-line gate.
 */

import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { AddEntityCommand, CompositeCadCommand } from '../core/commands/cad/index.js';
import { buildRegularPolygonVertices, buildEllipseGeometry } from '../core/geometry/cad-primitive-generators.js';

export function executeShapeMacroCommand(cmdName, args, ctx, helpers) {
  const { target, values, opts, layerId, parseCadPoint, resolvePointSequence, commitEntity } = helpers;
  const { session, renderer } = target;
  const doc = session.document;

  if (cmdName === 'POLYGON') {
    if (values.length < 2) throw new Error('POLYGON requires center and vertex/radius point: POLYGON cx,cy rx,ry [SIDES=6]');
    const center = parseCadPoint(values[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    let ref;
    const scalar = values[1].match(/^(?:R\s*=\s*)?([+-]?\d+(?:\.\d+)?)$/i);
    if (scalar && Number(scalar[1]) > 0) {
      ref = { x: center.x + Number(scalar[1]), y: center.y, z: center.z || 0 };
    } else {
      ref = parseCadPoint(values[1], center);
    }
    const sides = Number(opts.SIDES ?? values[2] ?? 6);
    const inscribed = !values.some((v) => /^CIRCUMSCRIBED$/i.test(v));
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
    if (values.length < 2) throw new Error('LEADER requires tip and landing points: LEADER x1,y1 x2,y2 ["NOTE"]');
    const tip = parseCadPoint(values[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const landing = parseCadPoint(values[1], tip);
    const rawRest = args.slice(2).filter((t) => !/^(?:H|HEIGHT|LAYER)=/i.test(String(t)));
    const noteText = rawRest.join(' ').replace(/^["']|["']$/g, '').trim() || 'NOTE';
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

    if (cleanVals.length === 1 && doc.getEntity(cleanVals[0])) {
      const ent = doc.getEntity(cleanVals[0]);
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

  return null;
}
