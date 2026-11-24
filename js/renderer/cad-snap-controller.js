/**
 * js/renderer/cad-snap-controller.js
 * Unified CAD Object Snap and Grid Snap controller.
 * Orchestrates CadSnapService, screen-to-world aperture calculation,
 * active route nodes, DXF entities, and UI snapbar telemetry.
 */

import { CadSnapService, CadSnapMode } from '../../core/geometry/cad-snaps.js';

export class CadSnapController {
  constructor({ shellApi = null, renderer = null, tolerancePx = 14 } = {}) {
    this.shellApi = shellApi;
    this.renderer = renderer;
    this.tolerancePx = tolerancePx;
    this.snapService = new CadSnapService();
    this.snapEnabled = true;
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
  }

  isSnapEnabled() {
    return this.snapEnabled;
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

  collectEntities() {
    const entities = [];

    // 1. Collect DXF entities from current CAD model or document
    const cadModel = this.renderer?._lastCadModel;
    if (cadModel?.document?.entities) {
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

    if (!this.snapEnabled) {
      this.lastCandidate = { point: rawHit, mode: 'OFF' };
      return this.lastCandidate;
    }

    const camera = this.renderer?._camera;
    const viewportHeight = this.renderer?._container?.clientHeight || 800;
    const tolerance = options.tolerance || this.calculateWorldTolerance(camera, viewportHeight);

    const entities = this.collectEntities();
    const candidate = this.snapService.snap({
      cursorPoint: { x: rawHit.x, y: rawHit.y, z: rawHit.z || 0 },
      basePoint: basePoint ? { x: basePoint.x, y: basePoint.y, z: basePoint.z || 0 } : null,
      entities,
      activeModes: options.activeModes || this.activeModes,
      tolerance,
    });

    if (candidate && candidate.point) {
      this.lastCandidate = {
        point: { ...candidate.point },
        mode: candidate.mode,
        entityId: candidate.entityId || null,
        distance: candidate.distance,
        isObjectSnap: true,
      };
      return this.lastCandidate;
    }

    // Grid snap fallback when no object snap within aperture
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
    }
  }
}
