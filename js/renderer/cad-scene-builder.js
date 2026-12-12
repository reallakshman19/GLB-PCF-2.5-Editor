/**
 * js/renderer/cad-scene-builder.js
 *
 * Translates pure CAD RenderModel primitives into Three.js visual objects.
 * Supports lines, polylines, arcs, circles, ellipses, splines, points, and text.
 * Each Three.js object carries stable source identifiers in userData for raycast picking.
 */

import { buildCadPlanarText } from './cad-text-builder.js';
import { CadTextAtlas } from './cad-text-atlas.js';
import { computeHatchPatternLines } from '../../core/geometry/cad-primitive-generators.js';

const DEFAULT_LINE_COLOR = 0xffffff;

export function resolveColor(prim, theme = 'NavisDark') {
  const isLight = theme === 'DraftLight' || theme === 'DrawLight';
  if (prim.style && Number.isFinite(prim.style.color)) {
    if ((prim.style.colorIndex === 7 || prim.style.color === 0xffffff) && isLight) {
      return 0x0f172a;
    }
    if (prim.style.color === 0x000000 && !isLight) {
      return 0xffffff;
    }
    return prim.style.color;
  }
  return isLight ? 0x0f172a : DEFAULT_LINE_COLOR;
}

function createTextObject(prim, THREE, options) {
  return buildCadPlanarText(prim, THREE, options);
}

function createLineMesh(pts, color, prim, THREE) {
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const pattern = prim.style?.lineTypePattern;
  if (pattern && pattern.isDashed) {
    const mat = new THREE.LineDashedMaterial({
      color,
      dashSize: Number(pattern.dashSize) || 2.0,
      gapSize: Number(pattern.gapSize) || 1.0,
      scale: 1,
    });
    const line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    return line;
  }
  const mat = new THREE.LineBasicMaterial({ color });
  return new THREE.Line(geo, mat);
}

function createPrimitiveObject(prim, THREE, options = {}) {
  const color = resolveColor(prim, options.theme);
  const type = String(prim.type || '').toLowerCase();

  switch (type) {
    case 'text':
    case 'mtext':
    case 'attrib':
    case 'attdef':
      return createTextObject(prim, THREE, options);

    case 'point': {
      const p = prim.points?.[0] || prim.position || { x: 0, y: 0, z: 0 };
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(p.x, p.y, p.z || 0),
      ]);
      const mat = new THREE.PointsMaterial({ color, size: 3 });
      return new THREE.Points(geo, mat);
    }

    case 'line': {
      const rawPoints = Array.isArray(prim.points) && prim.points.length >= 2
        ? prim.points
        : [prim.start || { x: 0, y: 0, z: 0 }, prim.end || { x: 0, y: 0, z: 0 }];
      const pts = rawPoints.map((p) => new THREE.Vector3(p.x, p.y, p.z || 0));
      return createLineMesh(pts, color, prim, THREE);
    }

    case 'leader': {
      const rawPoints = Array.isArray(prim.points) ? prim.points : [];
      if (rawPoints.length < 2) return null;
      const grp = new THREE.Group();
      const stemPts = rawPoints.map((p) => new THREE.Vector3(p.x, p.y, p.z || 0));
      grp.add(createLineMesh(stemPts, color, prim, THREE));
      if (prim.arrow?.tip && prim.arrow?.left && prim.arrow?.right) {
        const aPts = [
          prim.arrow.tip,
          prim.arrow.left,
          prim.arrow.right,
          prim.arrow.tip,
        ].map((p) => new THREE.Vector3(p.x, p.y, p.z || 0));
        grp.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(aPts), new THREE.LineBasicMaterial({ color })));
      }
      if (prim.text && rawPoints.length >= 2) {
        const tip = rawPoints[rawPoints.length - 1];
        const txt = createTextObject({ text: prim.text, position: { x: tip.x + 80, y: tip.y, z: tip.z || 0 }, height: prim.height || 180, style: prim.style }, THREE, options);
        if (txt) { txt.userData = { ...(txt.userData || {}), isCadLabel: true }; grp.add(txt); }
      }
      return grp;
    }

    case 'hatch': {
      const bounds = Array.isArray(prim.boundaries) && prim.boundaries.length
        ? prim.boundaries
        : (Array.isArray(prim.points) && prim.points.length >= 3 ? [{ points: prim.points }] : []);
      if (!bounds.length) return null;
      const grp = new THREE.Group();
      for (const b of bounds) {
        const bPts = b?.points || [];
        if (bPts.length < 3) continue;
        const closedPts = [...bPts, bPts[0]].map((p) => new THREE.Vector3(p.x, p.y, p.z || 0));
        grp.add(createLineMesh(closedPts, color, prim, THREE));
        if (prim.isSolid && typeof THREE.Shape === 'function' && typeof THREE.ShapeGeometry === 'function') {
          const shape = new THREE.Shape(bPts.map((p) => new THREE.Vector2(p.x, p.y)));
          const fillGeo = new THREE.ShapeGeometry(shape);
          const fillMat = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.24,
            side: THREE.DoubleSide ?? 2,
          });
          const fillMesh = new THREE.Mesh(fillGeo, fillMat);
          fillMesh.position.z = Number(bPts[0]?.z) || 0;
          grp.add(fillMesh);
        }
      }
      if (!prim.isSolid) {
        const hatchSegs = computeHatchPatternLines(bounds, {
          angleDeg: prim.angle ?? 45,
          spacing: Math.max(10, 120 * (Number(prim.scale) || 1)),
        });
        if (hatchSegs.length) {
          const flat = [];
          for (const [a, b] of hatchSegs) {
            flat.push(new THREE.Vector3(a.x, a.y, a.z || 0), new THREE.Vector3(b.x, b.y, b.z || 0));
          }
          grp.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(flat), new THREE.LineBasicMaterial({ color })));
        }
      }
      return grp.children.length ? grp : null;
    }

    case 'dimension': {
      const dp = prim.defPoints || {};
      const dt = (prim.dimType ?? 0) & 7;
      const grp = new THREE.Group();
      const segPts = [];
      let labelPos = dp.p11, rotDeg = 0, span = 1000;
      if (dt === 4 && dp.p10 && (dp.p14 || dp.p11)) {
        const tip = dp.p14 || dp.p11;
        segPts.push(dp.p10, tip);
        labelPos = tip;
        span = Math.hypot(tip.x - dp.p10.x, tip.y - dp.p10.y) || 600;
      } else if (dp.p13 && dp.p14 && dp.p10) {
        const z = dp.p10.z ?? 0;
        const horiz = dt === 0 && Math.abs(dp.p10.x - dp.p14.x) < 1e-3 && Math.abs(dp.p10.y - dp.p14.y) >= 1e-3;
        const vert = dt === 0 && Math.abs(dp.p10.y - dp.p14.y) < 1e-3 && Math.abs(dp.p10.x - dp.p14.x) >= 1e-3;
        const ext1 = horiz ? { x: dp.p13.x, y: dp.p10.y, z } : vert ? { x: dp.p10.x, y: dp.p13.y, z }
          : { x: dp.p13.x + (dp.p10.x - dp.p14.x), y: dp.p13.y + (dp.p10.y - dp.p14.y), z };
        const ext2 = dp.p10;
        const ddx = ext2.x - ext1.x, ddy = ext2.y - ext1.y;
        span = Math.hypot(ddx, ddy) || 500;
        const ux = ddx / span, uy = ddy / span, nx = -uy, ny = ux;
        const tk = Math.max(70, Math.min(span * 0.04, 150));
        segPts.push(dp.p13, ext1, dp.p14, ext2, ext1, ext2);
        segPts.push({ x: ext1.x - (ux + nx) * tk * 0.5, y: ext1.y - (uy + ny) * tk * 0.5, z }, { x: ext1.x + (ux + nx) * tk * 0.5, y: ext1.y + (uy + ny) * tk * 0.5, z });
        segPts.push({ x: ext2.x - (ux + nx) * tk * 0.5, y: ext2.y - (uy + ny) * tk * 0.5, z }, { x: ext2.x + (ux + nx) * tk * 0.5, y: ext2.y + (uy + ny) * tk * 0.5, z });
        const h = Math.max(120, Math.min(span * 0.075, 220));
        labelPos = { x: (ext1.x + ext2.x) / 2 + nx * h * 0.75, y: (ext1.y + ext2.y) / 2 + ny * h * 0.75, z };
        rotDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
        if (rotDeg > 90 || rotDeg <= -90) rotDeg = ((rotDeg + 180) % 360 + 360) % 360;
      }
      if (segPts.length >= 2) {
        const geo = new THREE.BufferGeometry().setFromPoints(segPts.map((p) => new THREE.Vector3(p.x, p.y, p.z || 0)));
        grp.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color })));
      }
      if (prim.text && labelPos) {
        const h = Math.max(120, Math.min(span * 0.075, 220));
        const txt = createTextObject({ text: prim.text, position: labelPos, height: h, rotation: rotDeg, style: prim.style }, THREE, options);
        if (txt) {
          txt.userData = { ...(txt.userData || {}), isCadLabel: true };
          grp.add(txt);
        }
      }
      return grp.children.length ? grp : null;
    }

    case 'solid': {
      const triangles=prim.triangles||[],outline=prim.points||[];
      const group=new THREE.Group();
      if(triangles.length){
        const pts=triangles.flat().map(p=>new THREE.Vector3(p.x,p.y,p.z??0));
        const geometry=new THREE.BufferGeometry().setFromPoints(pts);
        const material=new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide??2});
        group.add(new THREE.Mesh(geometry,material));
      }
      for(let i=0;i+1<outline.length;i++){
        const bit=outline.length===4&&i===2?3:i;
        if(prim.hiddenEdges?.[i]||((prim.invisibleEdges??0)&(1<<bit)))continue;
        const pts=[outline[i],outline[i+1]].map(p=>new THREE.Vector3(p.x,p.y,p.z??0));
        group.add(createLineMesh(pts,color,prim,THREE));
      }
      return group.children.length?group:null;
    }

    case 'polyline':
    case 'lwpolyline': {
      if(prim.strokeTriangles?.length){
        const pts=prim.strokeTriangles.flat().map(p=>new THREE.Vector3(p.x,p.y,p.z??0));
        const geometry=new THREE.BufferGeometry().setFromPoints(pts);
        const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide??2}));
        if(!prim.strokeCenterlineSegments?.length)return mesh;
        const group=new THREE.Group();group.add(mesh);
        for(const s of prim.strokeCenterlineSegments){const pts=s.points.map(p=>new THREE.Vector3(p.x,p.y,p.z??0));if(pts.length>=2)group.add(createLineMesh(pts,color,prim,THREE));}
        return group;
      }
      const raw=prim.points||[];return raw.length>=2?createLineMesh(raw.map(p=>new THREE.Vector3(p.x,p.y,p.z??0)),color,prim,THREE):null;
    }
    case 'arc':
    case 'circle':
    case 'ellipse':
    case 'spline':
    default: {
      const rawPoints = Array.isArray(prim.points) ? prim.points : [];
      if (rawPoints.length < 2) return null;
      const pts = rawPoints.map((p) => new THREE.Vector3(p.x, p.y, p.z || 0));
      return createLineMesh(pts, color, prim, THREE);
    }
  }
}

/**
 * Builds a Three.js Group containing all visual representations of the RenderModel.
 *
 * @param {import('../../formats/dxf/render/dxf-geometry-sampler.js').RenderModel} renderModel
 * @param {typeof import('three')} THREE
 * @param {Object} [options]
 * @returns {import('three').Group}
 */
export function buildCadScene(renderModel, THREE, options = {}) {
  const root = new THREE.Group();
  root.name = 'cad-scene-root';

  if (!renderModel || !Array.isArray(renderModel.primitives)) {
    return root;
  }

  const ownedAtlas = !options.textAtlas && typeof THREE?.CanvasTexture === 'function'
    ? new CadTextAtlas(THREE, { maxTextureSize: options.maxTextureSize })
    : null;
  if (ownedAtlas) {
    root.userData = { ...(root.userData || {}), _ownedTextAtlas: ownedAtlas };
  }
  const sceneOptions = options.textAtlas
    ? options
    : { ...options, textAtlas: ownedAtlas };

  for (const prim of renderModel.primitives) {
    if (!prim) continue;
    const obj = createPrimitiveObject(prim, THREE, sceneOptions);
    if (!obj) continue;

    if (prim.style && prim.style.visible === false) {
      obj.visible = false;
    }

    const sourceEntityId = prim.sourceEntityId || `dxf:entity:unknown`;
    const isLabelType = prim.type === 'text' || prim.type === 'mtext' || prim.type === 'attrib' || prim.type === 'attdef';
    obj.userData = {
      compId: sourceEntityId,
      sourceEntityId,
      primitiveId: prim.id || '',
      type: prim.type || 'unknown',
      layer: prim.layer || '0',
      style: prim.style || null,
      length: prim.length,
      radius: prim.radius,
      text: prim.text,
      isCadLabel: isLabelType,
      position: prim.position,
      start: prim.start,
      end: prim.end,
    };
    if (options.labelsVisible === false) {
      if (isLabelType) obj.visible = false;
      else obj.traverse?.((c) => { if (c.userData?.isCadLabel) c.visible = false; });
    }

    root.add(obj);
  }

  return root;
}
