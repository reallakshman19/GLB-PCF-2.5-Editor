/**
 * js/renderer/cad-snap-controller.js
 * Unified CAD Object Snap and Grid Snap controller.
 * Orchestrates CadSnapService, screen-to-world aperture calculation,
 * active route nodes, DXF entities, and UI snapbar telemetry.
 */

import { CadSnapService, CadSnapMode } from '../../core/geometry/cad-snaps.js';
import { applyDraftingConstraints, constrainPointOrtho } from '../../core/geometry/cad-constraints.js';

export class CadSnapController {
  constructor({ shellApi = null, renderer = null, tolerancePx = 14 } = {}) {
    this.shellApi = shellApi;
    this.renderer = renderer;
    this.tolerancePx = tolerancePx;
    this.snapService = new CadSnapService();
    this.snapEnabled = true;
    this.orthoEnabled = false;
    this.polarEnabled = false;
    this.polarIncrementDeg = 45;
    this.gridStep = 100; // default 100mm grid snap
    this.activeModes = [
      CadSnapMode.END,
      CadSnapMode.MID,
      CadSnapMode.CEN,
      CadSnapMode.QUAD,
      CadSnapMode.INT,
      CadSnapMode.PERP,
    ];
    this.lastCandidate = null;
  }

  setSnapEnabled(enabled) {
    this.snapEnabled = Boolean(enabled);
    if (!this.snapEnabled) {
      this.lastCandidate = null;
    }
    this.updateSnapbarUI(this.lastCandidate);
  }

  isSnapEnabled() {
    return this.snapEnabled;
  }

  toggleSnap() {
    this.setSnapEnabled(!this.snapEnabled);
    return this.snapEnabled;
  }

  setOrthoEnabled(enabled) {
    this.orthoEnabled = Boolean(enabled);
    if (this.orthoEnabled) this.polarEnabled = false;
    this.updateSnapbarUI(this.lastCandidate);
  }

  isOrthoEnabled() {
    return this.orthoEnabled;
  }

  toggleOrtho() {
    this.setOrthoEnabled(!this.orthoEnabled);
    return this.orthoEnabled;
  }

  setPolarEnabled(enabled) {
    this.polarEnabled = Boolean(enabled);
    if (this.polarEnabled) this.orthoEnabled = false;
    this.updateSnapbarUI(this.lastCandidate);
  }

  isPolarEnabled() {
    return this.polarEnabled;
  }

  setPolarIncrementDeg(deg) {
    const n = Number(deg);
    if (Number.isFinite(n) && n > 0 && n <= 90) {
      this.polarIncrementDeg = n;
      this.updateSnapbarUI(this.lastCandidate);
    }
  }

  togglePolar() {
    this.setPolarEnabled(!this.polarEnabled);
    return this.polarEnabled;
  }

  shouldResolvePoint(shiftKey = false) {
    return Boolean(this.snapEnabled || this.orthoEnabled || this.polarEnabled || shiftKey);
  }

  setGridStep(stepMm) {
    if (Number.isFinite(stepMm) && stepMm > 0) {
      this.gridStep = stepMm;
    }
  }

  calculateWorldTolerance(camera, viewportHeight = 800) {
    if (!camera) return 50;
    if (camera.isOrthographicCamera) {
      const frustumHeight = (camera.top - camera.bottom) / (camera.zoom || 1);
      return Math.max((this.tolerancePx / Math.max(viewportHeight, 1)) * frustumHeight, 1);
    }
    return 50;
  }

  collectEntities(rawHit = null, tolerance = 100) {
    const entities = [];

    // 1. Collect DXF entities from current CAD model (onboard IR RenderModel or DxfDocument)
    const cadModel = this.renderer?._lastCadModel;
    if (Array.isArray(cadModel?.primitives) && cadModel.primitives.length > 0) {
      const px = rawHit?.x;
      const py = rawHit?.y;
      const pad = tolerance * 2;
      const checkBounds = Number.isFinite(px) && Number.isFinite(py);

      for (let i = 0; i < cadModel.primitives.length; i++) {
        const prim = cadModel.primitives[i];
        if (!prim || prim.style?.visible === false) continue;
        const type = String(prim.type || '').toUpperCase();

        if (type === 'LINE') {
          const s = prim.start || prim.points?.[0];
          const e = prim.end || prim.points?.[1];
          if (!s || !e) continue;
          if (checkBounds) {
            const minX = Math.min(s.x, e.x) - pad, maxX = Math.max(s.x, e.x) + pad;
            const minY = Math.min(s.y, e.y) - pad, maxY = Math.max(s.y, e.y) + pad;
            if (px < minX || px > maxX || py < minY || py > maxY) continue;
          }
          entities.push({
            id: prim.primitiveId || prim.sourceEntityId || `prim-${i}`,
            type: 'LINE',
            handle: prim.handle || `H${i}`,
            geometry: {
              start: { x: s.x, y: s.y, z: s.z || 0 },
              end: { x: e.x, y: e.y, z: e.z || 0 },
            },
          });
        } else if (type === 'CIRCLE' || type === 'ARC') {
          const c = prim.center;
          const r = Number(prim.radius) || 0;
          if (!c || r <= 0) continue;
          if (checkBounds) {
            if (px < c.x - r - pad || px > c.x + r + pad || py < c.y - r - pad || py > c.y + r + pad) continue;
          }
          if (type === 'CIRCLE') {
            entities.push({
              id: prim.primitiveId || prim.sourceEntityId || `prim-${i}`,
              type: 'CIRCLE',
              handle: prim.handle || `H${i}`,
              geometry: { center: { x: c.x, y: c.y, z: c.z || 0 }, radius: r },
            });
          } else {
            entities.push({
              id: prim.primitiveId || prim.sourceEntityId || `prim-${i}`,
              type: 'ARC',
              handle: prim.handle || `H${i}`,
              geometry: {
                center: { x: c.x, y: c.y, z: c.z || 0 },
                radius: r,
                startAngle: prim.startAngle ?? 0,
                endAngle: prim.endAngle ?? 360,
              },
            });
          }
        } else if (type === 'ELLIPSE' && prim.center) {
          const major = prim.majorAxis || prim.axisX;
          if (!major) continue;
          const axisLen = Math.hypot(major.x, major.y, major.z || 0);
          let ratio = Number(prim.sourceRatio ?? prim.ratio);
          if (!Number.isFinite(ratio) && prim.axisY && axisLen > 0) {
            ratio = Math.hypot(prim.axisY.x, prim.axisY.y, prim.axisY.z || 0) / axisLen;
          }
          if (!axisLen || !Number.isFinite(ratio) || ratio <= 0) continue;
          const extX = Math.max(axisLen, 1) + pad;
          if (checkBounds && (px < prim.center.x - extX || px > prim.center.x + extX || py < prim.center.y - extX || py > prim.center.y + extX)) continue;
          entities.push({
            id: prim.primitiveId || prim.sourceEntityId || `prim-${i}`,
            type: 'ELLIPSE',
            handle: prim.handle || `H${i}`,
            geometry: {
              center: { x: prim.center.x, y: prim.center.y, z: prim.center.z || 0 },
              majorAxis: { x: major.x, y: major.y, z: major.z || 0 },
              ratio: Math.min(1, ratio),
              startParam: prim.startParam ?? ((prim.startAngle ?? 0) * Math.PI) / 180,
              endParam: prim.endParam ?? ((prim.endAngle ?? 360) * Math.PI) / 180,
            },
          });
        } else if (type === 'SPLINE' && Array.isArray(prim.controlPoints) && prim.controlPoints.length >= 2) {
          entities.push({
            id: prim.primitiveId || prim.sourceEntityId || `prim-${i}`,
            type: 'SPLINE',
            handle: prim.handle || `H${i}`,
            geometry: {
              degree: prim.degree || 3,
              knots: prim.knots || [],
              controlPoints: prim.controlPoints,
              weights: prim.weights || [],
              fitPoints: prim.fitPoints || [],
            },
          });
        } else if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
          if (Array.isArray(prim.vertices) && prim.vertices.some((v) => Number(v?.bulge))) {
            entities.push({
              id: prim.primitiveId || prim.sourceEntityId || `prim-${i}`,
              type: 'LWPOLYLINE',
              handle: prim.handle || `H${i}`,
              geometry: {
                vertices: prim.vertices,
                closed: Boolean(prim.closed),
              },
            });
            continue;
          }
          const pts = prim.points || [];
          if (pts.length >= 2) {
            for (let j = 0; j < pts.length - 1; j++) {
              const s = pts[j], e = pts[j + 1];
              if (checkBounds) {
                const minX = Math.min(s.x, e.x) - pad, maxX = Math.max(s.x, e.x) + pad;
                const minY = Math.min(s.y, e.y) - pad, maxY = Math.max(s.y, e.y) + pad;
                if (px < minX || px > maxX || py < minY || py > maxY) continue;
              }
              entities.push({
                id: `${prim.sourceEntityId || 'poly'}-seg-${j}`,
                type: 'LINE',
                handle: `${prim.handle || 'H'}_${j}`,
                geometry: {
                  start: { x: s.x, y: s.y, z: s.z || 0 },
                  end: { x: e.x, y: e.y, z: e.z || 0 },
                },
              });
            }
          }
        }
      }
    } else if (cadModel?.document?.entities) {
      for (const ent of cadModel.document.entities) {
        if (ent && !ent.state?.deleted) entities.push(ent);
      }
    } else {
      const doc = this.shellApi?.getDomain?.()?.document;
      if (doc?.entities) {
        for (const ent of doc.entities) {
          if (ent && !ent.state?.deleted) entities.push(ent);
        }
      }
    }

    // 2. Synthesize entities from active piping routes
    const routeEngine = this.shellApi?.getRouteEngine?.();
    const routes = routeEngine?.getRoutes?.() || [];
    for (const route of routes) {
      const nodes = route.nodes || [];
      for (let i = 0; i < nodes.length - 1; i++) {
        const start = nodes[i];
        const end = nodes[i + 1];
        entities.push({
          id: `route-${route.id}-seg-${i}`,
          type: 'LINE',
          handle: `R_${route.id}_${i}`,
          geometry: {
            start: { x: start.x, y: start.y, z: start.z || 0 },
            end: { x: end.x, y: end.y, z: end.z || 0 },
          },
        });
      }
    }

    return entities;
  }

  resolveSnap(rawHit, basePoint = null, options = {}) {
    if (!rawHit) {
      this.lastCandidate = null;
      return null;
    }

    const shiftOrtho = Boolean(options.shiftKey && basePoint);
    const effectiveOrtho = options.ortho !== undefined
      ? Boolean(options.ortho)
      : (shiftOrtho ? !this.orthoEnabled : this.orthoEnabled);
    const effectivePolar = options.polar !== undefined ? Boolean(options.polar) : this.polarEnabled;
    const polarInc = options.polarIncrementDeg ?? this.polarIncrementDeg;

    if (!this.snapEnabled && !effectiveOrtho && !effectivePolar) {
      this.lastCandidate = { point: rawHit, mode: 'OFF' };
      return this.lastCandidate;
    }

    let objSnap = null;
    if (this.snapEnabled) {
      const camera = this.renderer?._camera;
      const viewportHeight = this.renderer?._container?.clientHeight || 800;
      const tolerance = options.tolerance || this.calculateWorldTolerance(camera, viewportHeight);

      const entities = this.collectEntities(rawHit, tolerance);
      const candidate = this.snapService.snap({
        cursorPoint: { x: rawHit.x, y: rawHit.y, z: rawHit.z || 0 },
        basePoint: basePoint ? { x: basePoint.x, y: basePoint.y, z: basePoint.z || 0 } : null,
        entities,
        activeModes: options.activeModes || this.activeModes,
        tolerance,
      });

      if (candidate && candidate.point) {
        objSnap = {
          point: { ...candidate.point },
          mode: candidate.mode,
          entityId: candidate.entityId || null,
          distance: candidate.distance,
          isObjectSnap: true,
        };
      }
    }

    if (basePoint && effectiveOrtho) {
      const sourcePt = objSnap ? objSnap.point : rawHit;
      const ortho = constrainPointOrtho(sourcePt, basePoint);
      const alreadyAligned = objSnap && Math.hypot(ortho.point.x - objSnap.point.x, ortho.point.y - objSnap.point.y) < 1e-6;
      this.lastCandidate = {
        point: ortho.point,
        mode: objSnap ? (alreadyAligned ? objSnap.mode : `${objSnap.mode}+ORTHO`) : 'ORTHO',
        angleDeg: ortho.angleDeg,
        entityId: objSnap?.entityId || null,
        isObjectSnap: Boolean(objSnap),
        isConstrained: true,
      };
      return this.lastCandidate;
    }

    if (objSnap) {
      this.lastCandidate = objSnap;
      return this.lastCandidate;
    }

    if (basePoint && effectivePolar) {
      const constrained = applyDraftingConstraints(rawHit, basePoint, {
        ortho: false,
        polar: true,
        polarIncrementDeg: polarInc,
        polarToleranceDeg: options.polarToleranceDeg ?? 8,
      });
      if (constrained.isConstrained) {
        this.lastCandidate = {
          point: constrained.point,
          mode: constrained.mode,
          angleDeg: constrained.angleDeg,
          isObjectSnap: false,
          isConstrained: true,
        };
        return this.lastCandidate;
      }
    }

    if (!this.snapEnabled) {
      this.lastCandidate = { point: rawHit, mode: 'OFF', isObjectSnap: false };
      return this.lastCandidate;
    }

    // Grid snap fallback when no object snap or angular constraint matched
    const step = this.gridStep;
    const gridPoint = {
      x: Math.round(rawHit.x / step) * step,
      y: Math.round(rawHit.y / step) * step,
      z: Number.isFinite(rawHit.z) ? Math.round(rawHit.z / step) * step : 0,
    };

    this.lastCandidate = {
      point: gridPoint,
      mode: 'GRID',
      isObjectSnap: false,
    };
    return this.lastCandidate;
  }

  updateSnapbarUI(candidate) {
    if (typeof document === 'undefined') return;

    const snapModeEl = document.getElementById('hifi-snap-mode');
    const orthoModeEl = document.getElementById('hifi-ortho-mode');
    const polarModeEl = document.getElementById('hifi-polar-mode');
    const coordEl = document.getElementById('hifi-cursor-coord');

    if (candidate?.point && coordEl) {
      const p = candidate.point;
      const xStr = Number(p.x || 0).toFixed(1);
      const yStr = Number(p.y || 0).toFixed(1);
      const zStr = Number(p.z || 0).toFixed(1);
      coordEl.innerHTML = `X ${xStr}&nbsp;&nbsp;Y ${yStr}&nbsp;&nbsp;Z ${zStr}`;
    }

    if (snapModeEl) {
      if (!this.snapEnabled) {
        snapModeEl.textContent = 'SNAP: Off';
      } else if (candidate?.isObjectSnap) {
        snapModeEl.textContent = `SNAP: ${candidate.mode}`;
      } else {
        snapModeEl.textContent = 'SNAP: Grid';
      }
      snapModeEl.classList?.toggle?.('active', Boolean(this.snapEnabled));
    }

    if (orthoModeEl) {
      orthoModeEl.textContent = `ORTHO: ${this.orthoEnabled ? 'On' : 'Off'}`;
      orthoModeEl.classList?.toggle?.('active', Boolean(this.orthoEnabled));
    }

    if (polarModeEl) {
      polarModeEl.textContent = `POLAR: ${this.polarEnabled ? `${this.polarIncrementDeg}°` : 'Off'}`;
      polarModeEl.classList?.toggle?.('active', Boolean(this.polarEnabled));
    }
  }
}
