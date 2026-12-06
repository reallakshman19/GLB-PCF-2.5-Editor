import {contourMeasurement} from '../../core/geometry/cad-contours.js';
import { nativeMeasurementUnits } from '../../formats/dxf/native-units.js';
/**
 * js/renderer/cad-utility-tools-controller.js
 *
 * Delegated interactive Modify & Inquiry tools for CadModifyController:
 * - EXPLODE (X): Explodes pre-selected or picked INSERT / LWPOLYLINE / POLYLINE entities.
 * - MATCHPROP (MA): Copies source layer & DXF styling onto clicked targets continuously.
 * - DIST (DI): Non-destructive O-Snapped / Ortho / Polar two-point distance & angle inquiry.
 */

import { ArrayEntitiesCommand, CompositeCadCommand, CreateLayerCommand, ExplodeCommand, MatchPropertiesCommand } from '../../core/commands/cad/index.js';
import { computeEntityAreaAndPerimeter, computePolygonAreaAndPerimeter, documentMeasurement } from '../../core/geometry/cad-area-math.js';

export const CadUtilityTool = Object.freeze({
  EXPLODE: 'EXPLODE',
  MATCHPROP: 'MATCHPROP',
  DIST: 'DIST',
  AREA: 'AREA',
  ARRAY: 'ARRAY',
  SELECTSIMILAR: 'SELECTSIMILAR',
});

const EXPLODABLE_TYPES = new Set(['LWPOLYLINE', 'POLYLINE', 'INSERT']);

export function formatDistanceMeasurement(p1, p2, cadDoc = null) {
  const dx = (Number(p2?.x) || 0) - (Number(p1?.x) || 0);
  const dy = (Number(p2?.y) || 0) - (Number(p1?.y) || 0);
  const dz = (Number(p2?.z) || 0) - (Number(p1?.z) || 0);
  const distance = Math.hypot(dx, dy, dz);
  const {unit,mmPerUnit}=nativeMeasurementUnits(cadDoc);
  const angleDeg = distance > 1e-9 ? (((Math.atan2(dy, dx) * 180) / Math.PI) + 360) % 360 : 0;
  return {
    p1: { x: Number(p1?.x) || 0, y: Number(p1?.y) || 0, z: Number(p1?.z) || 0 },
    p2: { x: Number(p2?.x) || 0, y: Number(p2?.y) || 0, z: Number(p2?.z) || 0 },
    dx,
    dy,
    dz,
    distance,unit,distanceMm:mmPerUnit==null?null:distance*mmPerUnit,
    angleDeg,
    summary: `DIST: L=${distance.toFixed(2)} ${unit} | ΔX=${dx.toFixed(2)} ΔY=${dy.toFixed(2)} ΔZ=${dz.toFixed(2)} | ∠=${angleDeg.toFixed(2)}°`,
  };
}

export class CadUtilityToolsController {
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    overlay = null,
    gripController = null,
    snapController = null,
    onPromptChange = null,
    onSelectSimilar = null,
    emit = null,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.overlay = overlay;
    this.gripController = gripController;
    this.snapController = snapController;
    this.onPromptChange = onPromptChange || (() => {});
    this.onSelectSimilar = onSelectSimilar || null;
    this.emit = emit || (() => {});

    this.activeTool = null;
    this.step = 0;
    this.sourceEntity = null;
    this.firstPoint = null;
    this.areaPoints = [];
    this.arraySourceIds = [];
    this.lastMeasurement = null;
  }

  activateTool(toolName) {
    const upper = String(toolName || '').toUpperCase();
    if (!Object.values(CadUtilityTool).includes(upper)) return false;
    this.cancelTool(false);

    const preIds = this.cadSession?.selectionManager?.getIds?.() || [];
    if (upper === CadUtilityTool.EXPLODE) {
      const explodable = preIds.filter((id) => {
        const ent = this.cadSession?.getEntity?.(id);
        return ent && !ent.state?.deleted && EXPLODABLE_TYPES.has(String(ent.type).toUpperCase());
      });
      if (explodable.length > 0) return this._executeExplode(explodable);
    }

    if(upper===CadUtilityTool.AREA&&preIds.length>1){
      const cm=contourMeasurement(preIds.map(id=>this.cadSession?.getEntity?.(id)).filter(Boolean));
      if(cm?.complete&&cm.areaMm2!=null){
        const m=documentMeasurement(cm,this.cadSession?.document);
        this.lastMeasurement=m;this.onPromptChange(m.summary);this.emit('debug:trace',{scope:'cad-modify',event:'AREA_MEASURE',ok:true,details:m});return {ok:true,stage:'complete',measurement:m};
      }
    }
    if (upper === CadUtilityTool.AREA && preIds.length === 1) {
      const pre = this.cadSession?.getEntity?.(preIds[0]);
      const preArea = documentMeasurement(computeEntityAreaAndPerimeter(pre),this.cadSession?.document);
      if (preArea) {
        this.lastMeasurement = preArea;
        this.emit('debug:trace', { scope: 'cad-modify', event: 'AREA_MEASURE', ok: true, timestamp: Date.now(), details: preArea });
        this.onPromptChange(preArea.summary);
        return { ok: true, stage: 'complete', measurement: preArea };
      }
    }

    if (upper === CadUtilityTool.SELECTSIMILAR && preIds.length >= 1) {
      const seed = this.cadSession?.getEntity?.(preIds[0]);
      if (seed && !seed.state?.deleted && typeof this.onSelectSimilar === 'function') {
        return this.onSelectSimilar(seed);
      }
    }

    this.activeTool = upper;
    this.step = 1;
    if (upper === CadUtilityTool.MATCHPROP && preIds.length === 1) {
      const pre = this.cadSession?.getEntity?.(preIds[0]);
      if (pre && !pre.state?.deleted) {
        this.sourceEntity = pre;
        this.step = 2;
      }
    } else if (upper === CadUtilityTool.ARRAY && preIds.length > 0) {
      this.arraySourceIds = preIds.filter((id) => {
        const e = this.cadSession?.getEntity?.(id);
        return e && !e.state?.deleted;
      });
      if (this.arraySourceIds.length > 0) this.step = 2;
    }

    if (this.container) this.container.style.cursor = 'crosshair';
    this.onPromptChange(this.getStatusPrompt());
    return true;
  }

  cancelTool(notify = true) {
    const had = Boolean(this.activeTool);
    this.activeTool = null;
    this.step = 0;
    this.sourceEntity = null;
    this.firstPoint = null;
    this.areaPoints = [];
    this.arraySourceIds = [];
    this.overlay?.clearPreviewStretch?.();
    this.renderer?.clearSnapGlyph?.();
    if (this.container) this.container.style.cursor = '';
    if (had && notify) this.onPromptChange('');
  }

  getStatusPrompt() {
    if (!this.activeTool) return '';
    if (this.activeTool === CadUtilityTool.EXPLODE) return 'EXPLODE: Click Polyline or Block Insert to explode [Esc: Cancel]';
    if (this.activeTool === CadUtilityTool.SELECTSIMILAR) return 'SELECTSIMILAR: Click source entity to match type & layer [Esc: Cancel]';
    if (this.activeTool === CadUtilityTool.MATCHPROP) {
      return this.step === 1
        ? 'MATCHPROP: Select source entity [Esc: Cancel]'
        : `MATCHPROP (${this.sourceEntity?.type || 'SRC'}): Click target entity to match properties [Esc: Done]`;
    }
    if (this.activeTool === CadUtilityTool.DIST) {
      return this.step === 1 ? 'DIST: Specify first point [Esc: Cancel]' : 'DIST: Specify second point [Esc: Cancel]';
    }
    if (this.activeTool === CadUtilityTool.AREA) {
      return this.areaPoints.length === 0
        ? 'AREA: Click Circle/Polyline or specify first corner point [Esc: Cancel]'
        : `AREA: Specify next vertex (${this.areaPoints.length} pts) [Enter=Compute, Esc=Cancel]`;
    }
    if (this.activeTool === CadUtilityTool.ARRAY) {
      return this.step === 1
        ? 'ARRAY: Click source entity to pattern [Esc: Cancel]'
        : `ARRAY (${this.arraySourceIds.length} sel): Type "RECT rows cols dx dy" or "POLAR count cx,cy [angle]" [Esc: Cancel]`;
    }
    return '';
  }

  _getTolerance() {
    return Math.max(80, this.snapController?.calculateWorldTolerance?.(this.renderer?._camera, this.container?.clientHeight || 800) || 250);
  }

  _pickEntityAt(ev, fallbackPt = null) {
    if (this.renderer && this.container && ev) {
      const rect = this.container.getBoundingClientRect();
      if (rect.width && rect.height) {
        const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        const hit = this.renderer.pick(ndcX, ndcY);
        if (hit?.comp && this.cadSession?.hasDocument?.()) {
          const ent = this.cadSession.getEntity(hit.comp.sourceEntityId || hit.comp.id);
          if (ent && !ent.state?.deleted) return ent;
        }
      }
    }
    if (!fallbackPt || !this.cadSession?.hasDocument?.()) return null;
    const ids = this.cadSession.spatialIndex?.searchPoint?.(fallbackPt.x, fallbackPt.y, this._getTolerance(), { preferSmallest: true }) || [];
    for (const id of ids) {
      const ent = this.cadSession.getEntity(id);
      if (ent && !ent.state?.deleted) return ent;
    }
    return null;
  }

  _pickWorldPoint(ev, planeZ = 0) {
    if (!this.renderer || !this.container || !ev) return null;
    const rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    return this.renderer.pickPlane ? this.renderer.pickPlane(ndcX, ndcY, planeZ) : null;
  }

  _resolvePoint(rawPt, basePt = null, shiftKey = false) {
    if (!rawPt) return null;
    const shouldResolve = this.snapController?.shouldResolvePoint?.(shiftKey) ?? this.snapController?.isSnapEnabled?.();
    if (!shouldResolve) return { point: rawPt, mode: null };
    return this.snapController.resolveSnap(rawPt, basePt, { shiftKey }) || { point: rawPt, mode: null };
  }

  _executeExplode(entityIds) {
    try {
      const doc = this.cadSession?.document;
      const missingLayers = [];
      const seenLayers = new Set();
      const trackLayer = (layerId) => {
        const name = String(layerId || '0');
        if (name !== '0' && !seenLayers.has(name) && doc && !doc.getLayer?.(name)) {
          seenLayers.add(name);
          missingLayers.push(name);
        }
      };
      for (const id of entityIds) {
        const ent = doc?.getEntity?.(id);
        if (!ent) continue;
        trackLayer(ent.layerId);
        if (String(ent.type).toUpperCase() === 'INSERT' && ent.attributes?.blockName) {
          const blk = doc.getBlock?.(ent.attributes.blockName);
          for (const child of blk?.entities || []) trackLayer(child?.layerId);
        }
      }
      const explodeCmd = new ExplodeCommand(entityIds);
      const cmd = missingLayers.length
        ? new CompositeCadCommand([...missingLayers.map((name) => new CreateLayerCommand({ name })), explodeCmd], 'EXPLODE', `Explode ${entityIds.length} entities`)
        : explodeCmd;
      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
      const created = explodeCmd.createdEntities || [];
      const createdIds = created.map((e) => e.id);
      this.cadSession.selectionManager?.select?.(createdIds);
      this.gripController?.setSelectedEntities?.(created, this.cadSession.document);
      this.renderer?.highlightEntityIds?.(createdIds);
      this.activeTool = null;
      this.step = 0;
      if (this.container) this.container.style.cursor = '';
      this.emit('debug:trace', {
        scope: 'cad-modify',
        event: 'EXPLODE_COMMIT',
        ok: true,
        timestamp: Date.now(),
        details: { entityIds, createdIds },
      });
      this.onPromptChange('');
      return { ok: true, entities: created, renderModel: res.renderModel };
    } catch (err) {
      this.onPromptChange(`EXPLODE error: ${err?.message || err}`);
      return { ok: false, error: err?.message || String(err) };
    }
  }

  handlePointerClick(ev) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return;
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar')) return;

    const rawPt = this._pickWorldPoint(ev, 0) || { x: 0, y: 0, z: 0 };
    const snap = this._resolvePoint(rawPt, this.firstPoint, Boolean(ev?.shiftKey));
    const clickPt = snap?.point || rawPt;
    let hitEntity = this._pickEntityAt(ev, clickPt);
    if (!hitEntity && snap?.entityId) hitEntity = this.cadSession.getEntity(snap.entityId);

    this.processAction(hitEntity, clickPt);
    ev.stopPropagation?.();
  }

  processAction(hitEntity, clickPoint) {
    if (!this.activeTool || !this.cadSession?.hasDocument?.()) return null;

    if (this.activeTool === CadUtilityTool.EXPLODE) {
      const target = hitEntity || this._pickEntityAt(null, clickPoint);
      if (!target) {
        this.onPromptChange('EXPLODE: Click a valid Polyline or Block Insert [Esc: Cancel]');
        return null;
      }
      if (!EXPLODABLE_TYPES.has(String(target.type || '').toUpperCase())) {
        this.onPromptChange(`EXPLODE: ${target.type} is already primitive — click a Polyline or Block Insert [Esc: Cancel]`);
        return { ok: false, error: 'Not explodable' };
      }
      return this._executeExplode([target.id]);
    }

    if (this.activeTool === CadUtilityTool.MATCHPROP) {
      const picked = hitEntity || this._pickEntityAt(null, clickPoint);
      if (!picked) {
        this.onPromptChange(this.getStatusPrompt());
        return null;
      }
      if (this.step === 1 || !this.sourceEntity) {
        this.sourceEntity = picked;
        this.step = 2;
        this.renderer?.highlightEntityIds?.([picked.id]);
        this.onPromptChange(this.getStatusPrompt());
        return { ok: true, stage: 'source', sourceEntity: picked };
      }
      if (picked.id === this.sourceEntity.id) return null;
      try {
        const cmd = new MatchPropertiesCommand(this.sourceEntity.id, [picked.id]);
        const res = this.cadSession.executeCommand(cmd);
        this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
        this.cadSession.selectionManager?.select?.([picked.id]);
        this.gripController?.setSelectedEntities?.([picked], this.cadSession.document);
        this.renderer?.highlightEntityIds?.([this.sourceEntity.id, picked.id]);
        this.emit('debug:trace', {
          scope: 'cad-modify',
          event: 'MATCHPROP_COMMIT',
          ok: true,
          timestamp: Date.now(),
          details: { sourceId: this.sourceEntity.id, targetId: picked.id },
        });
        this.onPromptChange(this.getStatusPrompt());
        return { ok: true, entity: picked, renderModel: res.renderModel };
      } catch (err) {
        this.onPromptChange(`MATCHPROP error: ${err?.message || err}`);
        return { ok: false, error: err?.message || String(err) };
      }
    }

    if (this.activeTool === CadUtilityTool.DIST) {
      if (!clickPoint) return null;
      if (this.step === 1 || !this.firstPoint) {
        this.firstPoint = { x: clickPoint.x, y: clickPoint.y, z: clickPoint.z || 0 };
        this.step = 2;
        this.onPromptChange(this.getStatusPrompt());
        return { ok: true, stage: 'first-point', point: this.firstPoint };
      }
      const m = formatDistanceMeasurement(this.firstPoint, clickPoint,this.cadSession?.document);
      this.lastMeasurement = m;
      this.activeTool = null;
      this.step = 0;
      this.firstPoint = null;
      this.overlay?.clearPreviewStretch?.();
      this.renderer?.clearSnapGlyph?.();
      if (this.container) this.container.style.cursor = '';
      this.emit('debug:trace', {
        scope: 'cad-modify',
        event: 'DIST_MEASURE',
        ok: true,
        timestamp: Date.now(),
        details: m,
      });
      this.onPromptChange(m.summary);
      return { ok: true, stage: 'complete', measurement: m };
    }

    if (this.activeTool === CadUtilityTool.AREA) {
      if (this.areaPoints.length === 0 && hitEntity) {
        const entityArea = documentMeasurement(computeEntityAreaAndPerimeter(hitEntity),this.cadSession?.document);
        if (entityArea) {
          this.lastMeasurement = entityArea;
          this.activeTool = null;
          this.step = 0;
          this.areaPoints = [];
          this.overlay?.clearPreviewStretch?.();
          this.renderer?.clearSnapGlyph?.();
          if (this.container) this.container.style.cursor = '';
          this.emit('debug:trace', { scope: 'cad-modify', event: 'AREA_MEASURE', ok: true, timestamp: Date.now(), details: entityArea });
          this.onPromptChange(entityArea.summary);
          return { ok: true, stage: 'complete', measurement: entityArea };
        }
      }
      if (!clickPoint) return null;
      this.areaPoints.push({ x: clickPoint.x, y: clickPoint.y, z: clickPoint.z || 0 });
      this.firstPoint = this.areaPoints.at(-1);
      this.onPromptChange(this.getStatusPrompt());
      return { ok: true, stage: 'vertex', count: this.areaPoints.length };
    }

    if (this.activeTool === CadUtilityTool.ARRAY) {
      if (this.step === 1 || !this.arraySourceIds.length) {
        const picked = hitEntity || this._pickEntityAt(null, clickPoint);
        if (!picked) {
          this.onPromptChange(this.getStatusPrompt());
          return null;
        }
        this.arraySourceIds = [picked.id];
        this.cadSession.selectionManager?.select?.([picked.id]);
        this.renderer?.highlightEntityIds?.([picked.id]);
        this.step = 2;
        this.onPromptChange(this.getStatusPrompt());
        return { ok: true, stage: 'source', entityIds: this.arraySourceIds };
      }
      return null;
    }

    if (this.activeTool === CadUtilityTool.SELECTSIMILAR) {
      const picked = hitEntity || this._pickEntityAt(null, clickPoint);
      if (!picked || typeof this.onSelectSimilar !== 'function') return null;
      this.activeTool = null;
      this.step = 0;
      if (this.container) this.container.style.cursor = '';
      return this.onSelectSimilar(picked);
    }

    return null;
  }

  finishAreaContour() {
    if (this.activeTool !== CadUtilityTool.AREA || this.areaPoints.length < 3) return null;
    const m = documentMeasurement(computePolygonAreaAndPerimeter(this.areaPoints, true),this.cadSession?.document);
    this.lastMeasurement = m;
    this.activeTool = null;
    this.step = 0;
    this.firstPoint = null;
    this.areaPoints = [];
    this.overlay?.clearPreviewStretch?.();
    this.renderer?.clearSnapGlyph?.();
    if (this.container) this.container.style.cursor = '';
    this.emit('debug:trace', { scope: 'cad-modify', event: 'AREA_MEASURE', ok: true, timestamp: Date.now(), details: m });
    this.onPromptChange(m.summary);
    return { ok: true, stage: 'complete', measurement: m };
  }

  executeArray(params = {}) {
    const ids = this.arraySourceIds.length ? this.arraySourceIds : (this.cadSession?.selectionManager?.getIds?.() || []);
    if (!ids.length) {
      this.onPromptChange('ARRAY: Select entities first');
      return { ok: false, error: 'No source entities selected' };
    }
    try {
      const cmd = new ArrayEntitiesCommand(ids, params);
      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
      const created = cmd.createdEntities || [];
      const createdIds = created.map((e) => e.id);
      this.cadSession.selectionManager?.select?.(createdIds);
      this.gripController?.setSelectedEntities?.(created, this.cadSession.document);
      this.renderer?.highlightEntityIds?.(createdIds);
      this.activeTool = null;
      this.step = 0;
      this.arraySourceIds = [];
      if (this.container) this.container.style.cursor = '';
      this.emit('debug:trace', { scope: 'cad-modify', event: 'ARRAY_COMMIT', ok: true, timestamp: Date.now(), details: { mode: cmd.mode, count: created.length } });
      this.onPromptChange(`ARRAY: Created ${created.length} copies`);
      return { ok: true, entities: created, renderModel: res.renderModel };
    } catch (err) {
      this.onPromptChange(`ARRAY error: ${err?.message || err}`);
      return { ok: false, error: err?.message || String(err) };
    }
  }

  handlePointerMove(ev) {
    if (!this.activeTool) return;
    const rawPt = this._pickWorldPoint(ev, this.firstPoint?.z || 0);
    if (!rawPt) return;

    const snap = this._resolvePoint(rawPt, this.firstPoint, Boolean(ev?.shiftKey));
    const pt = snap?.point || rawPt;
    if (snap?.isObjectSnap || snap?.isConstrained) {
      this.renderer?.setSnapGlyph?.(snap);
    } else {
      this.renderer?.clearSnapGlyph?.();
    }

    if (this.activeTool === CadUtilityTool.DIST && this.step === 2 && this.firstPoint) {
      this.overlay?.setPreviewStretch?.(this.firstPoint, pt);
      const m = formatDistanceMeasurement(this.firstPoint, pt,this.cadSession?.document);
      this.onPromptChange(`DIST: L=${m.distance.toFixed(1)} ${m.unit} (ΔX=${m.dx.toFixed(1)}, ΔY=${m.dy.toFixed(1)}, ∠=${m.angleDeg.toFixed(1)}°)`);
    } else if (this.activeTool === CadUtilityTool.AREA && this.areaPoints.length >= 1) {
      this.overlay?.setPreviewStretch?.(this.areaPoints.at(-1), pt);
      if (this.areaPoints.length >= 2) {
        const live = documentMeasurement(computePolygonAreaAndPerimeter([...this.areaPoints, pt], true),this.cadSession?.document);
        this.onPromptChange(`AREA: ${live.nativeArea.toFixed(1)} ${live.unit}² (${this.areaPoints.length} pts) [Enter=Compute]`);
      }
    }
  }

  handleKeyDown(ev) {
    if (!this.activeTool) return false;
    if (ev.key === 'Enter' && this.activeTool === CadUtilityTool.AREA && this.areaPoints.length >= 3) {
      const isTyping = /input|textarea|select/i.test(ev.target?.tagName || '');
      if (!isTyping) {
        this.finishAreaContour();
        ev.preventDefault?.();
        ev.stopPropagation?.();
        return true;
      }
    }
    if (ev.key === 'Escape') {
      this.cancelTool();
      ev.preventDefault?.();
      ev.stopPropagation?.();
      return true;
    }
    return false;
  }

  destroy() {
    this.cancelTool(false);
  }
}
