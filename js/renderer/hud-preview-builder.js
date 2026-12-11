/**
 * js/renderer/hud-preview-builder.js
 * Dynamic CAD drafting preview builder for Line, Polyline, Spline, Circle, Arc, and Insert tools.
 * Generates Three.js preview objects with depthTest: false and high visibility.
 */

const SCENE_SCALE = 0.001;

export function buildHudPreviewObject(hudState, THREE, isCadMode) {
  if (!hudState?.visible || !hudState?.mode || hudState.mode === 'idle') return null;

  const toV = (p) => (isCadMode
    ? new THREE.Vector3(p.x, p.y, p.z || 0)
    : new THREE.Vector3(p.y * SCENE_SCALE, p.z * SCENE_SCALE, p.x * SCENE_SCALE));
  const mat = new THREE.LineBasicMaterial({ color: 0xffff00, depthTest: false });

  if (hudState.mode === 'line-draw') {
    const a = hudState.draft?.anchorPoint;
    const b = hudState.draft?.previewPoint || hudState.currentPreviewPoint;
    if (!a || !b) return null;
    const geo = new THREE.BufferGeometry().setFromPoints([toV(a), toV(b)]);
    const line = new THREE.Line(geo, mat);
    line.renderOrder = 999;
    return line;
  }

  if (hudState.mode === 'polyline-draw' || hudState.mode === 'spline-draw') {
    const pts = [...(hudState.draftPoints || [])];
    if (hudState.currentPreviewPoint) pts.push(hudState.currentPreviewPoint);
    if (pts.length < 2) return null;
    const vecs = pts.map(toV);
    const sampled = hudState.mode === 'spline-draw' && vecs.length >= 2
      ? new THREE.CatmullRomCurve3(vecs).getPoints(Math.max(60, vecs.length * 12))
      : vecs;
    const geo = new THREE.BufferGeometry().setFromPoints(sampled);
    const line = new THREE.Line(geo, mat);
    line.renderOrder = 999;
    return line;
  }

  if (hudState.mode === 'circle-draw') {
    const center = hudState.draftPoints?.[0];
    const edge = hudState.currentPreviewPoint;
    if (!center || !edge) return null;
    const r = Math.hypot(edge.x - center.x, edge.y - center.y);
    if (!(r > 1e-4)) return null;
    const vecs = [];
    for (let i = 0; i <= 36; i++) {
      const th = (i / 36) * Math.PI * 2;
      vecs.push(toV({ x: center.x + Math.cos(th) * r, y: center.y + Math.sin(th) * r, z: center.z || 0 }));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(vecs);
    const line = new THREE.Line(geo, mat);
    line.renderOrder = 999;
    return line;
  }

  if (hudState.mode === 'arc-draw') {
    const pts = hudState.draftPoints || [];
    const edge = hudState.currentPreviewPoint;
    if (!edge) return null;
    if (pts.length === 1) {
      const geo = new THREE.BufferGeometry().setFromPoints([toV(pts[0]), toV(edge)]);
      const line = new THREE.Line(geo, mat);
      line.renderOrder = 999;
      return line;
    }
    if (pts.length >= 2) {
      const [c, ep1] = pts;
      const r = Math.hypot(ep1.x - c.x, ep1.y - c.y);
      if (!(r > 1e-4)) return null;
      let a1 = Math.atan2(ep1.y - c.y, ep1.x - c.x);
      let a2 = Math.atan2(edge.y - c.y, edge.x - c.x);
      let diff = a2 - a1;
      while (diff < 0) diff += Math.PI * 2;
      const vecs = [];
      for (let i = 0; i <= 24; i++) {
        const th = a1 + (i / 24) * diff;
        vecs.push(toV({ x: c.x + Math.cos(th) * r, y: c.y + Math.sin(th) * r, z: c.z || 0 }));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(vecs);
      const line = new THREE.Line(geo, mat);
      line.renderOrder = 999;
      return line;
    }
  }

  if (hudState.mode === 'ellipse-draw') {
    const a = hudState.draftPoints?.[0] || hudState.draft?.anchorPoint;
    const b = hudState.currentPreviewPoint || hudState.draft?.previewPoint;
    if (!a || !b) return null;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([toV(a), toV(b)]), mat);
    line.renderOrder = 999;
    return line;
  }

  if (hudState.mode === 'insert-component') {
    const preview=hudState.placementPreview,g=preview?.geometry;
    if(!isCadMode&&preview?.portCount&&g?.ep1&&g?.ep2){
      const lines=[toV(g.ep1),toV(g.ep2)];if(g.bp&&g.cp)lines.push(toV(g.cp),toV(g.bp));
      const group=new THREE.Group();const line=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines),mat);line.renderOrder=999;group.add(line);
      const marks=[g.ep1,g.ep2,g.bp].filter(Boolean).map(toV);const dots=new THREE.Points(new THREE.BufferGeometry().setFromPoints(marks),new THREE.PointsMaterial({color:0xffff00,size:8,sizeAttenuation:false,depthTest:false}));dots.renderOrder=1000;group.add(dots);return group;
    }
    const pt = hudState.insertContext?.point || hudState.currentPreviewPoint;
    if (!pt) return null;
    const s = isCadMode ? 300 : 0.3;
    const crossPts = [
      toV({ x: pt.x - s, y: pt.y, z: pt.z || 0 }),
      toV({ x: pt.x + s, y: pt.y, z: pt.z || 0 }),
      toV({ x: pt.x, y: pt.y - s, z: pt.z || 0 }),
      toV({ x: pt.x, y: pt.y + s, z: pt.z || 0 }),
    ];
    const geo = new THREE.BufferGeometry().setFromPoints(crossPts);
    const line = new THREE.LineSegments(geo, mat);
    line.renderOrder = 999;
    return line;
  }

  return null;
}
