/**
 * js/renderer/cad-ocr-convert-controller.js
 *
 * Interactive CAD OCR-to-Native Reconstruction Controller.
 * Runs dry-run analysis via core/geometry/ocr-reconstruct, renders color-coded
 * Three.js preview overlays for Circle/Ellipse/Arc/Hexagon/Line/Text clusters,
 * and executes reversible ConvertOcrToNativeCommand transactions.
 */

import { DEFAULT_OCR_OPTIONS } from '../../core/geometry/ocr-reconstruct/index.js';
import {captureOcrRecords,runOcrRequest,ocrContext,sameOcrContext} from '../../runtime/cad/ocr-analysis-protocol.js';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';
import { ConvertOcrToNativeCommand } from '../../core/commands/cad/index.js';

const COLOR_BY_CATEGORY = {
  CIRCLE: 0x38bdf8,   // Cyan
  ELLIPSE: 0xe879f9,  // Magenta
  ARC: 0xf59e0b,      // Amber
  HEXAGON: 0x22c55e,  // Emerald
  POLYGON: 0x10b981,
  LINE: 0x60a5fa,     // Blue
  POLYLINE: 0x94a3b8,
  TEXT: 0xa78bfa,
  TEXT_REVIEW:0xfbbf24,     // Violet
};

export class CadOcrConvertController {
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    onPromptChange = null,
    emit = null,
    workerFactory = typeof Worker==='function'?()=>new Worker(new URL('../../runtime/cad/ocr-analysis-worker.js',import.meta.url),{type:'module'}):null,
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
    this.analysisClient=workerFactory?new OcrAnalysisClient(workerFactory):null;
    this.analysisGeneration=0;this.planContext=null;this.pendingAnalysis=null;this.pendingContext=null;
    this.busy=false;this.executionMode=this.analysisClient?'worker':'direct';this.analysisWarning='';
    this.applyPending=null;this.committing=false;this.transcriptionContext=null;
    this.unsubscribeSession=cadSession?.subscribe?.(({reason})=>{
      if(this.activeTool&&!this.committing&&['load','clear','execute','undo','redo','layer-state'].includes(reason)){this.clearTranscription();this.invalidateAnalysis('Drawing changed; preview refreshed on next action');}
    });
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
    this.options = { ...DEFAULT_OCR_OPTIONS, ...(opts.options || {}) };
    this.transcriptionContext=this.options.textTranscription?this._context():null;
    this.analyzePreview({auto:true,overrides:opts.options||{}});
    this.emit('debug:trace', { scope: 'cad-ocr', event: 'OCR_ACTIVATE', ok: true, stats: this.plan?.stats });
    return true;
  }

  resetAutoTolerances() {
    return this.analyzePreview({auto:true});
  }

  setScope(scope) {
    const next=scope==='selection'?'selection':'all';
    if(next!==this.scope)this.clearTranscription();
    this.scope=next;
    return this.analyzePreview();
  }

  setOption(key, value) {
    if (!(key in this.options)) return null;
    if(key==='textMode'&&value!==this.options.textMode)this.clearTranscription();
    this.options[key] = value;
    if(key==='textTranscription')this.transcriptionContext=value?this._context():null;
    if (key === 'circleFitTol' && Number.isFinite(Number(value))) {
      this.options.arcFitTol = Number(value);
      this.options.polygonFitTol = Number(value);
      this.options.ellipseFitTol = Math.max(Number(value) * 1.4, 0.06);
    }
    if (key === 'endpointGapTol' && Number.isFinite(Number(value))) {
      this.options.overlapDedupTol = Math.max(0.005, Number((Number(value) * 0.6).toFixed(4)));
      this.options.collinearOffsetTol = Math.max(0.005, Number((Number(value) * 0.8).toFixed(4)));
    }
    this.invalidateAnalysis();
    return this.plan;
  }

  invalidateAnalysis(message=''){
    this.analysisGeneration++;
    this.analysisClient?.cancel();
    this.plan=null;this.planContext=null;this.pendingAnalysis=null;this.pendingContext=null;this.busy=false;
    this._clearPreview();
    if(message)this.onPromptChange(message);
  }

  clearTranscription(){this.options.textTranscription='';this.transcriptionContext=null;}

  onSelectionChanged(){
    if(this.activeTool&&this.scope==='selection'&&!this.committing){this.clearTranscription();this.invalidateAnalysis('Selection changed; use Preview or Apply');}
  }

  _context(){return ocrContext(this.cadSession,this.scope);}
  _valid(context){return this.activeTool&&sameOcrContext(context,this._context());}
  _publish(result,context,generation){
    if(generation!==this.analysisGeneration||!this._valid(context))return null;
    this.busy=false;this.pendingAnalysis=null;this.pendingContext=null;
    const {selectedPointSet,selectedTextSet,...effective}=result.options;
    this.options=effective;this.plan=result.plan;this.planContext=context;
    this._renderPreview(this.plan);
    const s=this.plan.stats;
    this.onPromptChange(
      `OCR_CONVERT: ${s.inputEntityCount} fragments (${s.inputPointCount} POINT) -> ${s.outputEntityCount} (-${s.reductionPct}%) [O:${s.circles} E:${s.ellipses} A:${s.arcs} H:${s.hexagons} L:${s.lines} T:${s.textLabels}]${s.retainedNonPlanarCount?' · '+s.retainedNonPlanarCount+' nonplanar/invalid lines retained':''}${s.continuousDeviation?.maxUpperBound!=null?' · max continuous bound '+s.continuousDeviation.maxUpperBound.toPrecision(3):''}${s.retainedProtectedCount?' · '+s.retainedProtectedCount+' protected native records retained':''}${s.sourceDeviation?.overTolerance?' · '+s.sourceDeviation.overTolerance+' over tolerance':''}${s.retainedPointCount?' · '+s.retainedPointCount+' points retained':''}${s.textReviewCount?' · '+s.textReviewCount+' unverified text groups retained':''}${this.options.textMode==='ocr-labels'&&this.scope!=='selection'?' · Text recognition uses selected scope':''}${this.plan.warnings?.length?' · '+this.plan.warnings.join(' · '):''}${this.analysisWarning?' · '+this.analysisWarning:''}`,
    );
    return this.plan;
  }

  analyzePreview({auto=false,overrides={}}={}) {
    if(!this.cadSession?.hasDocument?.()||!this.activeTool)return null;
    this.invalidateAnalysis();
    const generation=this.analysisGeneration,context=this._context();
    if(this.options.textTranscription&&!sameOcrContext(this.transcriptionContext,context))this.clearTranscription();
    const request={records:captureOcrRecords(this._getTargetEntities(),this.cadSession.document),options:{...this.options,selectedPointSet:this.scope==='selection',selectedTextSet:this.scope==='selection'},auto,overrides};
    this.analysisWarning='';
    if(!this.analysisClient){
      this.executionMode='direct';
      if(typeof window!=='undefined')this.analysisWarning='Worker unavailable; analysis runs on UI thread';
      return this._publish(runOcrRequest(request),context,generation);
    }
    this.executionMode='worker';this.busy=true;this.pendingContext=context;
    this.onPromptChange('OCR_CONVERT: analyzing '+request.records.length+' fragments in worker (Esc cancels)');
    const promise=this.analysisClient.run(request).then(result=>this._publish(result,context,generation)).catch(error=>{
      if(error.name==='AbortError'||generation!==this.analysisGeneration||!this._valid(context))return null;
      this.executionMode='direct';this.analysisWarning='Worker unavailable: '+error.message+'; using same engine on UI thread';
      this.onPromptChange(this.analysisWarning);
      try{return this._publish(runOcrRequest(request),context,generation);}
      catch(failure){this.invalidateAnalysis('OCR analysis failed: '+failure.message);return null;}
    }).finally(()=>{
      if(this.pendingAnalysis===promise){this.pendingAnalysis=null;this.pendingContext=null;this.busy=false;}
    });
    this.pendingAnalysis=promise;return promise;
  }

  applyConversion() {
    if (!this.cadSession?.hasDocument?.()) return { ok:false,error:'No active CAD document' };
    if(this.applyPending)return this.applyPending;
    const context=this._context();
    const p=this.plan&&sameOcrContext(this.planContext,context)?this.plan:
      this.pendingAnalysis&&sameOcrContext(this.pendingContext,context)?this.pendingAnalysis:this.analyzePreview();
    const result=p&&typeof p.then==='function'?p.then(plan=>this._commitPlan(plan)):this._commitPlan(p);
    if(result&&typeof result.then==='function'){
      const promise=result.finally(()=>{if(this.applyPending===promise)this.applyPending=null;});
      this.applyPending=promise;return promise;
    }
    return result;
  }

  _commitPlan(p){
    if(!this.activeTool||p!==this.plan||!this._valid(this.planContext))return {ok:false,cancelled:true,error:'Analysis superseded by document or selection change'};
    if (!p || !p.sourceEntityIds.length || !p.createdSpecs.length) {
      const message=p?.warnings?.join(' · ')||'No replacement proposed; original geometry retained';
      this.onPromptChange(message);
      return {ok:true,noChange:true,stats:p?.stats,message};
    }
    // Keep the acknowledged plan on the caller side, but retire the idle
    // analysis worker before allocating the native transaction working set.
    // Browser terminate() is synchronous; Node may return a completion promise.
    // Recheck the plan after an async handoff (Escape/new preview may intervene).
    let retirement;
    const warn=error=>{if(this.activeTool&&p===this.plan&&this._valid(this.planContext))this.analysisWarning='Worker retirement warning: '+String(error?.message||error);};
    try{retirement=this.analysisClient?.retireIdle();}catch(error){warn(error);}
    if(retirement&&typeof retirement.then==='function')return retirement.catch(warn).then(()=>this._executePlan(p));
    return this._executePlan(p);
  }

  _executePlan(p){
    if(!this.activeTool||p!==this.plan||!this._valid(this.planContext))return {ok:false,cancelled:true,error:'Analysis superseded by document or selection change'};
    const cmd = new ConvertOcrToNativeCommand({
      sourceEntityIds: p.sourceEntityIds,
      createdSpecs: p.createdSpecs,
      replaceMode: this.options.replaceMode || 'replace',
      archiveLayerName:this.options.archiveLayerName,
    });
    this.committing=true;
    let res;try{res=this.cadSession.executeCommand(cmd);}finally{this.committing=false;}
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    this.cadSession.selectionManager?.clear?.();
    this.renderer?.highlightEntityIds?.([]);
    this._clearPreview();
    this.plan = null;this.planContext=null;
    this.emit('debug:trace', {
      scope: 'cad-ocr',
      event: 'OCR_COMMIT',
      ok: true,
      replaceMode: this.options.replaceMode,
      stats: p.stats,
      created: cmd.createdEntities.length,
    });
    const s = p.stats;
    const msg = `OCR converted ${cmd.appliedSourceIds.length} frags -> ${cmd.createdEntities.length} native (Circles:${s.circles}, Ellipses:${s.ellipses}, Arcs:${s.arcs}, Hex:${s.hexagons}, Lines:${s.lines}, Text:${s.textLabels})${cmd.retainedReferencedIds.length?' · Native references preserved; affected replacements retained':''}${cmd.retainedStaleCount?' · '+cmd.retainedStaleCount+' changed/unverified sources retained':''}${cmd.retainedDuplicateCount?' · '+cmd.retainedDuplicateCount+' conflicting source claims retained':''}${cmd.retainedUnverifiedCount?' · '+cmd.retainedUnverifiedCount+' unverified output proposals retained':''}${(s.retainedAppearanceCount||0)+(cmd.retainedAppearanceCount||0)?' · '+((s.retainedAppearanceCount||0)+(cmd.retainedAppearanceCount||0))+' patterned or unresolved native stroke records retained':''}${cmd.retainedBoundaryCount?' · Shared endpoints preserved; '+cmd.retainedBoundaryCount+' original fragments retained':''}${cmd.replaceMode==='archive-layer'&&cmd.appliedSourceIds.length?' · Archive: '+cmd.archiveLayerName:''}`;
    this.activeTool = null;
    const message=this.analysisWarning?msg+' · '+this.analysisWarning:msg;
    this.onPromptChange(message);
    return { ok: true, stats: s, createdEntities: cmd.createdEntities, renderModel: res.renderModel, message };
  }

  cancelTool() {
    const was = this.activeTool;
    this.activeTool = null;
    this.invalidateAnalysis();this.analysisClient?.dispose();this.applyPending=null;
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
    if (!plan?.createdSpecs?.length&&!plan?.textCandidates?.length) return;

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
      } else if (['LWPOLYLINE','POLYLINE'].includes(spec.type) && Array.isArray(g.vertices) && g.vertices.length >= 2) {
        const v = g.vertices, cnt = g.closed ? v.length : v.length - 1;
        for (let i = 0; i < cnt; i++) {
          const a = v[i], b = v[(i + 1) % v.length];
          pushSeg(cat, a.x, a.y, b.x, b.y, (g.elevation || 0) + 1.5);
        }
      } else if (spec.type === 'MTEXT' && g.insertionPoint) {
        const x0 = g.insertionPoint.x, y0 = g.insertionPoint.y, h = spec.attributes?.height || 1.5, w = spec.attributes?.rectWidth || h * 2;
        const dir=g.directionVector||{x:1,y:0},z=(g.insertionPoint.z??0)+1.5;
        const corners=[[x0,y0],[x0+w*dir.x,y0+w*dir.y],[x0+w*dir.x+h*dir.y,y0+w*dir.y-h*dir.x],[x0+h*dir.y,y0-h*dir.x]];
        for(let i=0;i<4;i++){const a=corners[i],b=corners[(i+1)%4];pushSeg(cat,a[0],a[1],b[0],b[1],z);}
      }
    }

    for(const word of plan.textCandidates||[]){
      if(word.status!=='retained')continue;
      const z=(word.position.z||0)+1.5;
      if(word.outline){for(let i=0;i<word.outline.length;i++){const a=word.outline[i],b=word.outline[(i+1)%word.outline.length];pushSeg('TEXT_REVIEW',a.x,a.y,b.x,b.y,z);}continue;}
      const {minX,minY,maxX,maxY}=word.bounds;
      pushSeg('TEXT_REVIEW',minX,minY,maxX,minY,z);pushSeg('TEXT_REVIEW',maxX,minY,maxX,maxY,z);
      pushSeg('TEXT_REVIEW',maxX,maxY,minX,maxY,z);pushSeg('TEXT_REVIEW',minX,maxY,minX,minY,z);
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
    this.cancelTool();this.unsubscribeSession?.();
    if (this._previewGroup && this.renderer) {
      this.renderer.removeOverlayGroup?.(this._previewGroup);
    }
    this._previewGroup = null;
  }
}
