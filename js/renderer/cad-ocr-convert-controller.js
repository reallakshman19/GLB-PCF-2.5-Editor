/**
 * js/renderer/cad-ocr-convert-controller.js
 *
 * Interactive CAD OCR-to-Native Reconstruction Controller.
 * Runs dry-run analysis via core/geometry/ocr-reconstruct, renders color-coded
 * Three.js preview overlays for Circle/Ellipse/Arc/Hexagon/Line/Text clusters,
 * and executes reversible ConvertOcrToNativeCommand transactions.
 */

import { analyzeOcrConversion, autoSuggestOcrOptions, DEFAULT_OCR_OPTIONS } from '../../core/geometry/ocr-reconstruct/index.js';
import { ConvertOcrToNativeCommand } from '../../core/commands/cad/index.js';

const COLOR_BY_CATEGORY = {
  CIRCLE: 0x38bdf8,   // Cyan
  ELLIPSE: 0xe879f9,  // Magenta
  ARC: 0xf59e0b,      // Amber
  HEXAGON: 0x22c55e,  // Emerald
  POLYGON: 0x10b981,
  LINE: 0x60a5fa,     // Blue
  POLYLINE: 0x94a3b8,
  TEXT: 0xa78bfa,     // Violet
};

export class CadOcrConvertController {
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    onPromptChange = null,
    emit = null,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.onPromptChange = onPromptChange || (() => {});
    this.emit = emit || (() => {});

    this.activeTool = null;
    this.scope = 'all'; // 'all' | 'selection'
    this.options = { ...DEFAULT_OCR_OPTIONS };
    this.plan = null;
    this.THREE = renderer?.getThree?.() || (typeof window !== 'undefined' && window.THREE) || null;
    this._previewGroup = null;
    this._initPreviewGroup();
  }

  _initPreviewGroup() {
    if (!this.THREE || !this.renderer) return;
    this._previewGroup = new this.THREE.Group();
    this._previewGroup.name = 'CadOcrPreviewOverlay';
    this._previewGroup.visible = false;
    this.renderer.addOverlayGroup?.(this._previewGroup,{cadOnly:true});
  }

  isToolActive() {
    return Boolean(this.activeTool);
  }

  _getTargetEntities() {
    const doc = this.cadSession?.document;
    if (!doc) return [];
    const isEditable = (e) => {
      if (!e || e.state?.deleted) return false;
      const layer = doc.getLayer?.(e.layerId || '0');
      return !(layer?.locked || layer?.frozen);
    };
    if (this.scope === 'selection') {
      const selIds = this.cadSession.selectionManager?.getIds?.() || [];
      return selIds.map((id) => doc.getEntity(id)).filter(isEditable);
    }
    return doc.entities.filter(isEditable);
  }

  activate(opts = {}) {
    if (!this.cadSession?.hasDocument?.()) return false;
    this.activeTool = 'OCR_CONVERT';
    const selCount = this.cadSession.selectionManager?.count || 0;
    this.scope = opts.scope || (selCount > 0 ? 'selection' : 'all');
    const suggested = autoSuggestOcrOptions(this._getTargetEntities());
    this.options = { ...DEFAULT_OCR_OPTIONS, ...suggested, ...(opts.options || {}) };
    this.analyzePreview();
    this.emit('debug:trace', { scope: 'cad-ocr', event: 'OCR_ACTIVATE', ok: true, stats: this.plan?.stats });
    return true;
  }

  resetAutoTolerances() {
    const suggested = autoSuggestOcrOptions(this._getTargetEntities());
    this.options = { ...this.options, ...suggested };
    return this.analyzePreview();
  }

  setScope(scope) {
    this.scope = scope === 'selection' ? 'selection' : 'all';
    return this.analyzePreview();
  }

  setOption(key, value) {
    if (!(key in this.options)) return null;
    this.options[key] = value;
    if (key === 'circleFitTol' && Number.isFinite(Number(value))) {
      this.options.arcFitTol = Number(value);
      this.options.polygonFitTol = Number(value);
      this.options.ellipseFitTol = Math.max(Number(value) * 1.4, 0.06);
    }
    if (key === 'endpointGapTol' && Number.isFinite(Number(value))) {
      this.options.overlapDedupTol = Math.max(0.005, Number((Number(value) * 0.6).toFixed(4)));
      this.options.collinearOffsetTol = Math.max(0.005, Number((Number(value) * 0.8).toFixed(4)));
    }
    this.plan=null;
    this._clearPreview();
    return this.plan;
  }

  analyzePreview() {
    if (!this.cadSession?.hasDocument?.()) return null;
    const entities = this._getTargetEntities();
    this.plan = analyzeOcrConversion(entities, {...this.options,selectedPointSet:this.scope==='selection'});
    this._renderPreview(this.plan);
    const s = this.plan.stats;
    this.onPromptChange(
      `OCR_CONVERT: ${s.inputEntityCount} fragments (${s.inputPointCount} POINT) -> ${s.outputEntityCount} (-${s.reductionPct}%) [O:${s.circles} E:${s.ellipses} A:${s.arcs} H:${s.hexagons} L:${s.lines} T:${s.textLabels}]${s.retainedNonPlanarCount?' · '+s.retainedNonPlanarCount+' nonplanar/invalid lines retained':''}${s.sourceDeviation?.max!=null?' · max source sample deviation '+s.sourceDeviation.max.toPrecision(3):''}${s.sourceDeviation?.overTolerance?' · '+s.sourceDeviation.overTolerance+' over tolerance':''}${s.retainedPointCount?' · '+s.retainedPointCount+' points retained':''}`,
    );
    return this.plan;
  }

  applyConversion() {
    if (!this.cadSession?.hasDocument?.()) return { ok: false, error: 'No active CAD document' };
    // The document, selection and tolerances may have changed since preview.
    this.analyzePreview();
    const p = this.plan;
    if (!p || !p.sourceEntityIds.length || !p.createdSpecs.length) {
      return { ok: false, error: 'Nothing matched conversion tolerances (adjust Gap/Fit tolerances and Preview)' };
    }
    const cmd = new ConvertOcrToNativeCommand({
      sourceEntityIds: p.sourceEntityIds,
      createdSpecs: p.createdSpecs,
      replaceMode: this.options.replaceMode || 'replace',
    });
    const res = this.cadSession.executeCommand(cmd);
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    this.cadSession.selectionManager?.clear?.();
    this.renderer?.highlightEntityIds?.([]);
    this._clearPreview();
    this.plan = null;
    this.emit('debug:trace', {
      scope: 'cad-ocr',
      event: 'OCR_COMMIT',
      ok: true,
      replaceMode: this.options.replaceMode,
      stats: p.stats,
      created: cmd.createdEntities.length,
    });
    const s = p.stats;
    const msg = `OCR converted ${s.sourceEntityIds?.length ?? p.sourceEntityIds.length} frags -> ${cmd.createdEntities.length} native (Circles:${s.circles}, Ellipses:${s.ellipses}, Arcs:${s.arcs}, Hex:${s.hexagons}, Lines:${s.lines}, Text:${s.textLabels})`;
    this.activeTool = null;
    this.onPromptChange(msg);
    return { ok: true, stats: s, createdEntities: cmd.createdEntities, renderModel: res.renderModel, message: msg };
  }

  cancelTool() {
    const was = this.activeTool;
    this.activeTool = null;
    this.plan = null;
    this._clearPreview();
    if (was) {
      this.onPromptChange('');
      this.emit('debug:trace', { scope: 'cad-ocr', event: 'OCR_CANCEL', ok: true });
    }
  }

  _clearPreview() {
    if (!this._previewGroup) return;
    while (this._previewGroup.children.length > 0) {
      const c = this._previewGroup.children[0];
      this._previewGroup.remove(c);
      c.geometry?.dispose?.();
      c.material?.dispose?.();
    }
    this._previewGroup.visible = false;
    this.renderer?.renderNow?.();
  }

  _renderPreview(plan) {
    if (!this.THREE || !this._previewGroup) return;
    this._clearPreview();
    if (!plan?.createdSpecs?.length) return;

    const buckets = new Map();
    const pushSeg = (cat, ax, ay, bx, by, z = 1.5) => {
      if (!buckets.has(cat)) buckets.set(cat, []);
      buckets.get(cat).push(ax, ay, z, bx, by, z);
    };

    for (const spec of plan.createdSpecs) {
      const cat = spec.category || spec.type;
      const g = spec.geometry || {};
      if (spec.type === 'LINE' && g.start && g.end) {
        pushSeg(cat, g.start.x, g.start.y, g.end.x, g.end.y, (g.start.z || 0) + 1.5);
      } else if (spec.type === 'CIRCLE' && g.center && g.radius > 0) {
        const segs = 28, z = (g.center.z || 0) + 1.5;
        for (let i = 0; i < segs; i++) {
          const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
          pushSeg(cat, g.center.x + g.radius * Math.cos(a0), g.center.y + g.radius * Math.sin(a0), g.center.x + g.radius * Math.cos(a1), g.center.y + g.radius * Math.sin(a1), z);
        }
      } else if (spec.type === 'ELLIPSE' && g.center && g.majorAxis) {
        const segs = 32, z = (g.center.z || 0) + 1.5;
        const ux = g.majorAxis.x, uy = g.majorAxis.y;
        const vx = -uy * (g.ratio ?? 1), vy = ux * (g.ratio ?? 1);
        const t0 = g.startParam ?? 0, rawSpan = (g.endParam ?? Math.PI * 2) - t0, span = rawSpan<0?rawSpan+Math.PI*2:rawSpan;
        for (let i = 0; i < segs; i++) {
          const p0 = t0 + (i / segs) * span, p1 = t0 + ((i + 1) / segs) * span;
          pushSeg(cat,
            g.center.x + ux * Math.cos(p0) + vx * Math.sin(p0), g.center.y + uy * Math.cos(p0) + vy * Math.sin(p0),
            g.center.x + ux * Math.cos(p1) + vx * Math.sin(p1), g.center.y + uy * Math.cos(p1) + vy * Math.sin(p1), z);
        }
      } else if (spec.type === 'ARC' && g.center && g.radius > 0) {
        const segs = 16, z = (g.center.z || 0) + 1.5;
        const a0 = ((g.startAngle ?? 0) * Math.PI) / 180;
        let sweep = ((((g.endAngle ?? 360) - (g.startAngle ?? 0)) + 360) % 360) * Math.PI / 180;
        if (sweep < 1e-4) sweep = Math.PI * 2;
        for (let i = 0; i < segs; i++) {
          const p0 = a0 + (i / segs) * sweep, p1 = a0 + ((i + 1) / segs) * sweep;
          pushSeg(cat, g.center.x + g.radius * Math.cos(p0), g.center.y + g.radius * Math.sin(p0), g.center.x + g.radius * Math.cos(p1), g.center.y + g.radius * Math.sin(p1), z);
        }
      } else if (spec.type === 'LWPOLYLINE' && Array.isArray(g.vertices) && g.vertices.length >= 2) {
        const v = g.vertices, cnt = g.closed ? v.length : v.length - 1;
        for (let i = 0; i < cnt; i++) {
          const a = v[i], b = v[(i + 1) % v.length];
          pushSeg(cat, a.x, a.y, b.x, b.y, (g.elevation || 0) + 1.5);
        }
      } else if (spec.type === 'MTEXT' && g.insertionPoint) {
        const x0 = g.insertionPoint.x, y0 = g.insertionPoint.y, h = spec.attributes?.height || 1.5, w = spec.attributes?.rectWidth || h * 2;
        const y1 = y0 - h;
        pushSeg(cat, x0, y0, x0 + w, y0); pushSeg(cat, x0 + w, y0, x0 + w, y1);
        pushSeg(cat, x0 + w, y1, x0, y1); pushSeg(cat, x0, y1, x0, y0);
      }
    }

    for (const [cat, pos] of buckets) {
      if (!pos.length) continue;
      const geom = new this.THREE.BufferGeometry();
      geom.setAttribute('position', new this.THREE.Float32BufferAttribute(pos, 3));
      const mat = new this.THREE.LineBasicMaterial({ color: COLOR_BY_CATEGORY[cat] || 0x38bdf8, depthTest: false });
      this._previewGroup.add(new this.THREE.LineSegments(geom, mat));
    }
    this._previewGroup.visible = true;
    this.renderer?.renderNow?.();
  }

  destroy() {
    this.cancelTool();
    if (this._previewGroup && this.renderer) {
      this.renderer.removeOverlayGroup?.(this._previewGroup);
    }
    this._previewGroup = null;
  }
}
