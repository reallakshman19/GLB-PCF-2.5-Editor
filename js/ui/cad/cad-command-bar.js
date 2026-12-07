import {BooleanRegionCommand,EditInsertAttributesCommand} from '../../../core/commands/cad/index.js';
/**
 * js/ui/cad/cad-command-bar.js
 *
 * Inline Precision CAD Command & Coordinate Bar (#hifi-cad-cmdbar).
 * - When an interactive CAD tool is active: feeds parsed precision coordinates
 *   (x,y, @dx,dy, @dist<angle, X.. Y..), scalar radii/params, and C/CLOSE/DONE directly
 *   into the active CAD controller.
 * - When idle: forwards full command lines to MacroTerminal.executeInputLine()
 *   so Macro Terminal & the CAD command bar share execution & history cleanly.
 */

import { parseDraftCommandOrThrow } from '../../../editor/draft-command-parser.js';
import { buildScheduleSummary, exportToCsv, exportToJson, buildSectionPropertyReport,exportSectionProperties,downloadBlob } from './cad-property-exporter.js';

const IDLE_TOOL_ALIASES = Object.freeze({
  L: ['draft', 'line'],
  LINE: ['draft', 'line'],
  PL: ['draft', 'polyline'],
  PLINE: ['draft', 'polyline'],
  POLYLINE: ['draft', 'polyline'],
  REC: ['draft', 'rectangle'],
  RECT: ['draft', 'rectangle'],
  RECTANG: ['draft', 'rectangle'],
  RECTANGLE: ['draft', 'rectangle'],
  PG: ['draft', 'polygon'],
  POL: ['draft', 'polygon'],
  POLYGON: ['draft', 'polygon'],
  SPL: ['draft', 'spline'],
  SPLINE: ['draft', 'spline'],
  C: ['draft', 'circle'],
  CI: ['draft', 'circle'],
  CIRCLE: ['draft', 'circle'],
  A: ['draft', 'arc'],
  ARC: ['draft', 'arc'],
  EL: ['draft', 'ellipse'],
  ELLIPSE: ['draft', 'ellipse'],
  VALVE: ['insert', 'VALVE'],
  FLANGE: ['insert', 'FLANGE'],
  TEE: ['insert', 'TEE'],
  SUPPORT: ['insert', 'SUPPORT'],
  M: ['modify', 'MOVE'],
  MOVE: ['modify', 'MOVE'],
  CO: ['modify', 'COPY'],
  CP: ['modify', 'COPY'],
  COPY: ['modify', 'COPY'],
  AR: ['modify', 'ARRAY'],
  ARRAY: ['modify', 'ARRAY'],
  ST: ['modify', 'STRETCH'],
  STRETCH: ['modify', 'STRETCH'],
  RO: ['modify', 'ROTATE'],
  ROT: ['modify', 'ROTATE'],
  ROTATE: ['modify', 'ROTATE'],
  SC: ['modify', 'SCALE'],
  SCALE: ['modify', 'SCALE'],
  MI: ['modify', 'MIRROR'],
  MIRROR: ['modify', 'MIRROR'],
  B: ['modify', 'BREAK'], BR: ['modify', 'BREAK'], BREAK: ['modify', 'BREAK'],
  J: ['modify', 'JOIN'],
  JOIN: ['modify', 'JOIN'],
  X: ['modify', 'EXPLODE'],
  EXPLODE: ['modify', 'EXPLODE'],
  MA: ['modify', 'MATCHPROP'],
  MATCHPROP: ['modify', 'MATCHPROP'],
  DI: ['modify', 'DIST'],
  DIST: ['modify', 'DIST'],
  MEASURE: ['modify', 'DIST'],
  AA: ['modify', 'AREA'],
  AREA: ['modify', 'AREA'],
  SS: ['modify', 'SELECTSIMILAR'],
  SELECTSIMILAR: ['modify', 'SELECTSIMILAR'],
  TR: ['modify', 'TRIM'],
  TRIM: ['modify', 'TRIM'],
  E: ['modify', 'EXTEND'], EX: ['modify', 'EXTEND'], EXTEND: ['modify', 'EXTEND'],
  O: ['modify', 'OFFSET'],
  OFFSET: ['modify', 'OFFSET'],
  F: ['modify', 'FILLET'],
  FILLET: ['modify', 'FILLET'],
  CH: ['modify', 'CHAMFER'],
  CHA: ['modify', 'CHAMFER'],
  CHAMFER: ['modify', 'CHAMFER'],
  D: ['modify', 'DELETE'], ERASE: ['modify', 'DELETE'], DEL: ['modify', 'DELETE'], DELETE: ['modify', 'DELETE'],
  AB: ['modify', 'AUTO_BEND'],
  AUTOBEND: ['modify', 'AUTO_BEND'],
  AT: ['modify', 'AUTO_TEE'],
  AUTOTEE: ['modify', 'AUTO_TEE'],
  OCR: ['modify', 'OCR_CONVERT'], OCRNATIVE: ['modify', 'OCR_CONVERT'], OCRCONVERT: ['modify', 'OCR_CONVERT'],
  DL: ['annotate', 'dim_linear'],
  DIMLIN: ['annotate', 'dim_linear'],
  DIMLINEAR: ['annotate', 'dim_linear'],
  DA: ['annotate', 'dim_aligned'],
  DIMALIGNED: ['annotate', 'dim_aligned'],
  DR: ['annotate', 'dim_radius'],
  DIMRAD: ['annotate', 'dim_radius'],
  DIMRADIUS: ['annotate', 'dim_radius'],
  MT: ['annotate', 'mtext'],
  MTEXT: ['annotate', 'mtext'],
  TEXT: ['annotate', 'mtext'],
  LE: ['annotate', 'leader'],
  QL: ['annotate', 'leader'],
  LEADER: ['annotate', 'leader'],
  H: ['annotate', 'hatch'],
  BH: ['annotate', 'hatch'],
  HATCH: ['annotate', 'hatch'],
});

export class CadCommandBar {
  constructor({
    container = null,
    promptEl = null,
    inputEl = null,
    coordinator = null,
    getMacroTerminal = null,
    setViewerStatus = null,
  } = {}) {
    this.container = container;
    this.promptEl = promptEl;
    this.inputEl = inputEl;
    this.coordinator = coordinator;
    this.getMacroTerminal = getMacroTerminal || (() => null);
    this.setViewerStatus = setViewerStatus || (() => {});

    this.history = [];
    this.historyIndex = -1;
    this.lastPoint = { x: 0, y: 0, z: 0 };

    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onGlobalKeyDown = this._handleGlobalKeyDown.bind(this);
    this.attach();
  }

  attach() {
    if (this.inputEl) this.inputEl.addEventListener('keydown', this._onKeyDown);
    if (typeof window !== 'undefined') window.addEventListener('keydown', this._onGlobalKeyDown);
  }

  destroy() {
    if (this.inputEl) this.inputEl.removeEventListener('keydown', this._onKeyDown);
    if (typeof window !== 'undefined') window.removeEventListener('keydown', this._onGlobalKeyDown);
  }

  setPrompt(text) {
    if (!this.promptEl) return;
    const clean = String(text || '').trim();
    if (!clean) {
      this.promptEl.textContent = 'CMD ›';
      this.promptEl.title = 'Ready for CAD coordinates or Macro command';
      return;
    }
    const short = clean.length > 44 ? `${clean.slice(0, 41)}...` : clean;
    this.promptEl.textContent = `${short} ›`;
    this.promptEl.title = clean;
  }

  _handleGlobalKeyDown(ev) {
    const tag = document.activeElement?.tagName?.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (ev.key === '/' && this.inputEl && this.coordinator?.hasDocument?.()) {
      ev.preventDefault();
      this.inputEl.focus();
    }
  }

  _handleKeyDown(ev) {
    if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      this.historyIndex = Math.min(this.historyIndex + 1, this.history.length - 1);
      this.inputEl.value = this.history[this.historyIndex] || '';
      return;
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      this.historyIndex = Math.max(this.historyIndex - 1, -1);
      this.inputEl.value = this.historyIndex >= 0 ? this.history[this.historyIndex] : '';
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation?.();
      if (this.inputEl.value) {
        this.inputEl.value = '';
      } else {
        this.coordinator?._deactivateAllTools?.();
        this.inputEl.blur();
      }
      return;
    }
    if (ev.key !== 'Enter') return;

    ev.preventDefault();
    ev.stopPropagation?.();
    const raw = String(this.inputEl.value || '').trim();
    if (raw) {
      this.history.unshift(raw);
      this.historyIndex = -1;
      this.inputEl.value = '';
    }
    this.submit(raw);
  }

  submit(rawInput) {
    const raw = String(rawInput || '').trim();
    const coord = this.coordinator;
    const draft = coord?.draftController;
    const insert = coord?.insertController;
    const annotate = coord?.annotateController;
    const modify = coord?.modifyController;

    // 1. Active Draft tool (Line, Polyline, Spline, Circle, Arc)
    if (draft?.isToolActive?.()) {
      const upper = raw.toUpperCase();
      if (upper === 'C' || upper === 'CLOSE') {
        draft.commitActiveChain(true);
        return { ok: true, mode: 'draft-close' };
      }
      if (!raw || upper === 'DONE' || upper === 'FINISH' || upper === 'END') {
        draft.commitActiveChain(false);
        return { ok: true, mode: 'draft-finish' };
      }
      const anchor = draft.anchorPoint || this.lastPoint;
      if (draft.activeTool === 'polygon') {
        const sidesMatch = raw.match(/^(?:[SN]\s*=\s*)?(\d+)$/i);
        if (sidesMatch && (!draft.anchorPoint || /^[SN]\s*=/i.test(raw))) {
          const sides = draft.setPolygonSides(Number(sidesMatch[1]));
          return { ok: true, mode: 'polygon-sides', sides };
        }
      }
      const scalarMatch = raw.match(/^(?:R\s*=\s*)?([+-]?\d+(?:\.\d+)?)$/i);
      if (draft.activeTool === 'circle' && draft.anchorPoint && scalarMatch) {
        const radius = Number(scalarMatch[1]);
        if (radius > 0) {
          const edgePt = { x: anchor.x + radius, y: anchor.y, z: anchor.z || 0 };
          draft.handlePointClick(edgePt);
          this.lastPoint = { ...anchor };
          return { ok: true, mode: 'circle-radius', radius };
        }
      }
      try {
        const parsed = parseDraftCommandOrThrow(raw, anchor, { axisLock: 'X' });
        draft.handlePointClick(parsed.toPoint);
        this.lastPoint = { ...parsed.toPoint };
        return { ok: true, mode: 'draft-point', point: parsed.toPoint };
      } catch (err) {
        this.setViewerStatus(`Invalid coordinate: ${err.message}`, 'error');
        return { ok: false, error: err.message };
      }
    }

    // 2. Active Insert tool
    if (insert?.isToolActive?.()) {
      if (!raw) return null;
      const rotKv = raw.match(/^(?:ROT|R)\s*=\s*([+-]?\d+(?:\.\d+)?)$/i);
      if (rotKv) {
        insert.manualAngleOffset = Number(rotKv[1]) || 0;
        this.setViewerStatus(`${insert.activeBlockName || insert.activeComponent} rotation offset: ${insert.manualAngleOffset}°`, 'active');
        return { ok: true, mode: 'insert-rot' };
      }
      try {
        const parsed = parseDraftCommandOrThrow(raw, this.lastPoint, { axisLock: 'X' });
        const ent = insert.processAction(null, parsed.toPoint);
        this.lastPoint = { ...parsed.toPoint };
        return { ok: Boolean(ent), mode: 'insert-point', entity: ent };
      } catch (err) {
        this.setViewerStatus(`Insert input error: ${err.message}`, 'error');
        return { ok: false, error: err.message };
      }
    }

    // 3. Active Annotate tool (Dim Linear / Aligned / MText)
    if (annotate?.isToolActive?.()) {
      if (!raw) return null;
      const aTool = String(annotate.activeTool).toUpperCase();
      if (aTool === 'HATCH') {
        const up = raw.toUpperCase();
        if (up === 'SOLID' || up === 'ANSI31') {
          annotate.hatchSolid = up === 'SOLID';
          annotate.hatchPattern = up;
          annotate._updatePrompt?.();
          return { ok: true, mode: 'hatch-pattern', pattern: up };
        }
      }
      if ((aTool === 'MTEXT' || aTool === 'LEADER') && !/^[+-]?@?[\d.]/.test(raw)) {
        const cleanText = raw.replace(/^(?:TEXT|T)\s*=\s*/i, '').replace(/^["']|["']$/g, '');
        annotate.setPendingText?.(aTool, cleanText);
        this.setViewerStatus(`${aTool}: Text set to "${cleanText}" [Esc: Cancel]`, 'active');
        return { ok: true, mode: `${aTool.toLowerCase()}-text` };
      }
      try {
        const base = annotate.points?.at?.(-1) || this.lastPoint;
        const parsed = parseDraftCommandOrThrow(raw, base, { axisLock: 'X' });
        const res = annotate.processAction(parsed.toPoint);
        this.lastPoint = { ...parsed.toPoint };
        return { ok: true, mode: 'annotate-point', res };
      } catch (err) {
        this.setViewerStatus(`Annotate input error: ${err.message}`, 'error');
        return { ok: false, error: err.message };
      }
    }

    // 4. Active Transform tool (MOVE, COPY, ROTATE, SCALE, STRETCH, MIRROR)
    const tc = modify?.transformController;
    if (tc?.activeTool) {
      if (!raw) return null;
      const axes=tc.step===2&&tc.activeTool==='SCALE'?raw.match(/^XYZ\s*=\s*([^,]+),([^,]+)(?:,([^,]+))?$/i):null;
      if(axes){try{const res=tc.executeScalarParam({x:Number(axes[1]),y:Number(axes[2]),z:Number(axes[3]??1)});return {ok:Boolean(res),mode:'transform-scale',res};}catch(err){this.setViewerStatus(err.message,'error');return {ok:false,error:err.message};}}
      const scalarMatch = raw.match(/^([+-]?\d+(?:\.\d+)?)$/);
      if (tc.step === 2 && scalarMatch && ['ROTATE', 'SCALE'].includes(tc.activeTool)) {
        const toolLabel = String(tc.activeTool).toLowerCase();
        const res = tc.executeScalarParam(Number(scalarMatch[1]));
        return { ok: Boolean(res), mode: `transform-${toolLabel}`, res };
      }
      if (tc.step >= 1) {
        try {
          const base = tc.basePoint || this.lastPoint;
          const parsed = parseDraftCommandOrThrow(raw, base, { axisLock: 'X' });
          const res = tc.processAction(null, parsed.toPoint);
          this.lastPoint = { ...parsed.toPoint };
          return { ok: true, mode: 'transform-point', point: parsed.toPoint, res };
        } catch (err) {
          this.setViewerStatus(`Transform input error: ${err.message}`, 'error');
          return { ok: false, error: err.message };
        }
      }
      this.setViewerStatus(`${tc.activeTool}: Select entity or drag marquee on canvas first [Esc: Cancel]`, 'active');
      return { ok: false, mode: 'transform-select-required' };
    }

    // 5. Active Modify / Auto-Bend parameter entry (FILLET R, CHAMFER D, OFFSET D, AUTO_BEND R)
    if (modify?.activeTool && ['FILLET', 'CHAMFER', 'OFFSET'].includes(modify.activeTool)) {
      const m = raw.match(/^(?:[RD]\d?\s*=\s*)?([+-]?\d+(?:\.\d+)?)$/i);
      if (m) {
        const val = Number(m[1]);
        if (modify.activeTool === 'FILLET') modify.setParam('filletRadius', Math.max(0, val));
        else if (modify.activeTool === 'OFFSET') modify.setParam('offsetDistance', Math.max(0.1, val));
        else { modify.setParam('chamferDist1', Math.max(0, val)); modify.setParam('chamferDist2', Math.max(0, val)); }
        return { ok: true, mode: 'modify-param', val };
      }
    }
    if (modify?.routingModifyController?.activeTool === 'AUTO_BEND') {
      const m = raw.match(/^(?:R\s*=\s*)?([+-]?\d+(?:\.\d+)?)$/i);
      if (m) {
        const val = Number(m[1]);
        if (val > 0) {
          modify.routingModifyController.setBendRadius(val);
          return { ok: true, mode: 'autobend-radius', val };
        }
      }
    }

    // 5b. Active Utility Inquiry / Pattern tool (DIST, AREA, ARRAY)
    const uc = modify?.utilityController;
    if (uc?.activeTool === 'DIST') {
      if (!raw) return null;
      try {
        const base = uc.firstPoint || this.lastPoint;
        const parsed = parseDraftCommandOrThrow(raw, base, { axisLock: 'X' });
        const res = uc.processAction(null, parsed.toPoint);
        this.lastPoint = { ...parsed.toPoint };
        return { ok: true, mode: 'utility-dist', point: parsed.toPoint, res };
      } catch (err) {
        this.setViewerStatus(`DIST input error: ${err.message}`, 'error');
        return { ok: false, error: err.message };
      }
    }

    if (uc?.activeTool === 'AREA') {
      const upper = raw.toUpperCase();
      if (!raw || upper === 'C' || upper === 'CLOSE' || upper === 'DONE' || upper === 'END') {
        const res = uc.finishAreaContour?.();
        if (!res) this.setViewerStatus('AREA: Need at least 3 vertices or click a closed entity', 'idle');
        return { ok: Boolean(res), mode: 'utility-area-finish', res };
      }
      try {
        const base = uc.areaPoints?.at?.(-1) || this.lastPoint;
        const parsed = parseDraftCommandOrThrow(raw, base, { axisLock: 'X' });
        const res = uc.processAction(null, parsed.toPoint);
        this.lastPoint = { ...parsed.toPoint };
        return { ok: true, mode: 'utility-area-point', point: parsed.toPoint, res };
      } catch (err) {
        this.setViewerStatus(`AREA input error: ${err.message}`, 'error');
        return { ok: false, error: err.message };
      }
    }

    if (uc?.activeTool === 'ARRAY' && uc.step === 2) {
      if (!raw) return null;
      try {
        const parts = raw.split(/\s+/);
        const mode = String(parts[0] || '').toUpperCase();
        let params;
        if (mode === 'RECT') {
          params = { mode: 'RECT', rows: Number(parts[1]), cols: Number(parts[2]), rowSpacing: Number(parts[3] ?? 0), colSpacing: Number(parts[4] ?? 0) };
        } else if (mode === 'POLAR') {
          const center = parseDraftCommandOrThrow(parts[2] || '0,0', this.lastPoint, { axisLock: 'X' }).toPoint;
          const fillAngleDeg = parts[3] && !/NOROTATE/i.test(parts[3]) ? Number(parts[3]) : 360;
          const rotateItems = !parts.some((p) => /NOROTATE/i.test(p));
          params = { mode: 'POLAR', count: Number(parts[1]), center, fillAngleDeg, rotateItems };
        } else {
          throw new Error('Use RECT rows cols rowSpacing colSpacing OR POLAR count cx,cy [angle]');
        }
        const res = uc.executeArray?.(params);
        coord?._ctx?.clearActiveToolUi?.();
        return { ok: Boolean(res?.ok), mode: 'utility-array', res };
      } catch (err) {
        this.setViewerStatus(`ARRAY input error: ${err.message}`, 'error');
        return { ok: false, error: err.message };
      }
    }

    if (!raw) return null;

    // 6. Idle CAD Tool & Drafting Aid Launcher (single-keyword or aid toggle)
    const idleRes = this._tryIdleCadCommand(raw);
    if (idleRes) return idleRes;

    // 7. Idle or explicit Macro Command -> delegate straight to MacroTerminal!
    const macro = this.getMacroTerminal?.();
    if (macro?.executeInputLine) {
      return macro.executeInputLine(raw);
    }
    this.setViewerStatus('Macro terminal unavailable', 'error');
    return { ok: false };
  }

  _tryIdleCadCommand(raw) {
    const coord = this.coordinator;
    if (!coord?.hasDocument?.()) return null;

    const tokens = String(raw || '').trim().split(/\s+/);
    const cmd = tokens[0]?.toUpperCase();
    const arg = tokens[1]?.toUpperCase();
    if (!cmd) return null;

    if (cmd === 'ORTHO' && tokens.length <= 2) {
      const next = arg === 'ON' || arg === '1' ? true : (arg === 'OFF' || arg === '0' ? false : null);
      if (tokens.length === 2 && next === null) return null;
      const enabled = next === null ? coord.toggleOrtho?.() : coord.setOrthoEnabled?.(next);
      return { ok: true, mode: 'aid-ortho', enabled: Boolean(enabled) };
    }

    if (cmd === 'POLAR' && tokens.length <= 2) {
      const num = arg ? Number(arg) : NaN;
      if (tokens.length === 2 && Number.isFinite(num) && num > 0 && num <= 90) {
        const enabled = coord.setPolarEnabled?.(true, num);
        return { ok: true, mode: 'aid-polar', enabled: Boolean(enabled), angleDeg: num };
      }
      const next = arg === 'ON' || arg === '1' ? true : (arg === 'OFF' || arg === '0' ? false : null);
      if (tokens.length === 2 && next === null) return null;
      const enabled = next === null ? coord.togglePolar?.() : coord.setPolarEnabled?.(next);
      return { ok: true, mode: 'aid-polar', enabled: Boolean(enabled) };
    }

    if ((cmd === 'SNAP' || cmd === 'OSNAP') && tokens.length <= 2) {
      const next = arg === 'ON' || arg === '1' ? true : (arg === 'OFF' || arg === '0' ? false : null);
      if (tokens.length === 2 && next === null) return null;
      const enabled = next === null ? coord.toggleSnap?.() : coord.setSnapEnabled?.(next);
      return { ok: true, mode: 'aid-snap', enabled: Boolean(enabled) };
    }

    if ((cmd === 'BLOCK' || cmd === 'BDEF') && tokens.length >= 2) {
      const name = tokens[1];
      let basePoint = null;
      if (tokens[2]) {
        try { basePoint = parseDraftCommandOrThrow(tokens[2], this.lastPoint, { axisLock: 'X' }).toPoint; } catch (_) {}
      }
      const created = coord.createBlockFromSelection?.(name, basePoint);
      return { ok: Boolean(created), mode: 'cad-block', block: created };
    }

    if (cmd === 'INSERT' && tokens.length >= 2) {
      const targetName = tokens[1];
      const upperSym = targetName.toUpperCase();
      if (tokens.length === 2) {
        const ok = coord.activateBlockInsertTool?.(targetName)
          || (['VALVE', 'FLANGE', 'TEE', 'SUPPORT'].includes(upperSym) && coord.activateInsertTool?.(upperSym));
        return { ok: Boolean(ok), mode: 'cad-insert-activate', blockName: targetName };
      }
      const coordTok = tokens.slice(2).find((t) => !/^(?:ROT|R|SCALE|S)=/i.test(t));
      const rotTok = tokens.find((t) => /^(?:ROT|R)=/i.test(t));
      const scaleTok = tokens.find((t) => /^(?:SCALE|S)=/i.test(t));
      const rot = rotTok ? Number(rotTok.split('=')[1]) || 0 : 0;
      const scale = scaleTok ? Number(scaleTok.split('=')[1]) || 1 : 1;
      if (coordTok) {
        const pt = parseDraftCommandOrThrow(coordTok, this.lastPoint, { axisLock: 'X' }).toPoint;
        const ent = coord.insertController?.insertBlock?.(targetName, pt, rot, scale)
          || (['VALVE', 'FLANGE', 'TEE', 'SUPPORT'].includes(upperSym) && coord.insertController?.insertComponent?.(upperSym, pt, rot));
        if (ent) this.lastPoint = { ...pt };
        return { ok: Boolean(ent), mode: 'cad-insert-direct', entity: ent };
      }
    }

    if(cmd==='ATTEDIT'){
      const session=coord.session||coord.cadSession,selected=coord.inspectorController?.selectedEntities||[];
      try{if(selected.length!==1||selected[0].type!=='INSERT')throw Error('Select one INSERT');
        const value=tokens.slice(1).join(' '),at=value.indexOf('=');if(at<1)throw Error('ATTEDIT TAG=value');
        const res=session.executeCommand(new EditInsertAttributesCommand(selected[0].id,{[value.slice(0,at)]:value.slice(at+1)}));
        coord._ctx?.renderer?.renderCadModel?.(res.renderModel,{autoFit:false});this.setViewerStatus('Attribute updated','ok');return {ok:true,mode:'cad-attribute-edit'};
      }catch(err){this.setViewerStatus(err.message,'info');return {ok:false,error:err.message};}
    }
    if(cmd==='BOOLEAN'||['UNION','INTERSECT','SUBTRACT','XOR'].includes(cmd)){
      const session=coord.session||coord.cadSession;
      const op=cmd==='BOOLEAN'?String(tokens[1]||'union').toLowerCase():({UNION:'union',INTERSECT:'intersection',SUBTRACT:'difference',XOR:'xor'})[cmd];
      const selected=coord.inspectorController?.selectedEntities||[];
      try{
        if(selected.length!==2)throw Error('Select two closed source entities; for subtraction select the retained region first');
        const command=new BooleanRegionCommand([selected[0].id],[selected[1].id],op);
        const res=session.executeCommand(command),out=command.createdEntities;
        coord._ctx?.renderer?.renderCadModel?.(res.renderModel,{autoFit:false});
        if(out.length)coord._applySelection?.(out,'Boolean '+op+': '+out.length+' native boundary entities');
        this.setViewerStatus('Boolean '+op+': area '+command.result.area.toPrecision(8)+' (drawing units²); original operands retained','ok');
        return {ok:true,mode:'cad-boolean',result:command.result,entityIds:out.map(e=>e.id)};
      }catch(err){this.setViewerStatus(err.message,'info');return {ok:false,error:err.message};}
    }
    if(cmd==='SAVEASR12'||cmd==='SAVEASVERSION'){
      const session=coord.session||coord.cadSession;
      try{
        const version=cmd==='SAVEASR12'?'AC1009':String(tokens[1]||'').toUpperCase(),format=String(tokens[cmd==='SAVEASR12'?1:2]||'ascii').toLowerCase();
        const name=String(session.sourceName||'drawing.dxf').replace(/\.dxf$/i,'')+'-'+version+'.dxf';
        const result=session.saveDxf(name,{version,format});
        if(result.versionReport){const report=result.versionReport;downloadBlob(JSON.stringify(report,null,2),name.replace(/\.dxf$/i,'')+'-conversion-report.json','application/json');this.setViewerStatus('R12 compatibility export: '+report.converted+' converted, '+report.omitted+' omitted, '+report.issues.length+' notices; see conversion report',result.error?'error':'info');}
        else this.setViewerStatus(result.error||('Compatible version upgrade '+version+' — '+result.delivery),result.error?'error':'ok');
        return {ok:!result.error,mode:'cad-save-version',result};
      }catch(err){this.setViewerStatus(err.message,'error');return {ok:false,error:err.message};}
    }
    if(cmd==='SAVEASASCII'||cmd==='SAVEASBINARY'){
      const session=coord.session||coord.cadSession,format=cmd==='SAVEASBINARY'?'binary':'ascii';
      try{const name=tokens.slice(1).join(' ')||String(session.sourceName||'drawing.dxf').replace(/\.dxf$/i,'')+'-'+format+'.dxf';
        const result=session.saveDxf(name,{format});this.setViewerStatus(result.error||('Save As '+format+' — '+result.delivery),result.error?'error':'ok');return {ok:!result.error,mode:'cad-save-as',result};
      }catch(err){this.setViewerStatus(err.message,'error');return {ok:false,error:err.message};}
    }
    if(['SECTIONPROPS','SECTIONCSV','SECTIONJSON'].includes(cmd)){
      const cadDoc=(coord.session||coord.cadSession)?.document,selected=coord.inspectorController?.selectedEntities||[];
      const options={};for(const token of tokens.slice(1)){const [key,value]=token.split('=');if(key.toUpperCase()==='DENSITY')options.densityKgM3=Number(value);if(key.toUpperCase()==='MM_PER_UNIT')options.mmPerUnit=Number(value);}
      const report=buildSectionPropertyReport(selected,cadDoc,options),delivery=cmd==='SECTIONPROPS'?null:exportSectionProperties(report,cmd==='SECTIONJSON'?'json':'csv');
      if(cmd==='SECTIONPROPS'&&selected.length)coord.inspectorController?._showSectionProperties?.(selected,options);
      this.setViewerStatus(report.properties?`Section: A=${report.properties.area.toPrecision(8)} ${report.unit}² | Ixx=${report.properties.Ixx.toPrecision(8)} | Iyy=${report.properties.Iyy.toPrecision(8)}`:'Section: '+report.issues.map(x=>x.code).join(', '),report.properties?'ok':'info');
      return {ok:true,mode:'section-properties',report,delivery};
    }
    if (tokens.length === 1) {
      if (cmd === 'LAYISO') return { ok: true, mode: 'layer-quick-iso', result: coord.isolateSelectedLayers?.() };
      if (cmd === 'LAYOFF') return { ok: true, mode: 'layer-quick-off', result: coord.turnOffSelectedLayers?.() };
      if (cmd === 'LAYON') return { ok: true, mode: 'layer-quick-on', result: coord.turnAllLayersOn?.() };
      if (cmd === 'LAYCUR') return { ok: true, mode: 'layer-quick-cur', result: coord.makeEntityLayerCurrent?.() };
      if (cmd === 'CUT') return { ok: Boolean(coord.cutSelection?.()), mode: 'cad-cut' };
      if (cmd === 'LAYERS' || cmd === 'LA') {
        coord.layerManager?.toggle?.();
        return { ok: true, mode: 'aid-layers' };
      }
      if (cmd === 'SELALL' || cmd === 'SELECTALL') {
        coord.selectAllVisible?.();
        return { ok: true, mode: 'aid-selall' };
      }
      if (cmd === 'FIT' || cmd === 'ZE') {
        coord._ctx?.renderer?.fitAll?.();
        this.setViewerStatus('View fitted to drawing extents', 'ok');
        return { ok: true, mode: 'aid-fit' };
      }
      if (cmd === 'EXPORTCSV' || cmd === 'CSV' || cmd === 'EXPORTJSON' || cmd === 'SCHEDULE' || cmd === 'BOM') {
        const selected = coord.inspectorController?.selectedEntities;
        const cadDoc = (coord.session || coord.cadSession)?.document;
        const targetList = selected?.length ? selected : (cadDoc?.entities || []);
        if (cmd === 'EXPORTCSV' || cmd === 'CSV') {
          const csv = exportToCsv(targetList,undefined,cadDoc);
          this.setViewerStatus(`Exported properties for ${targetList.length} source entities to CSV`, 'ok');
          return { ok: true, mode: 'schedule-export-csv', count: targetList.length, csv };
        }
        if (cmd === 'EXPORTJSON') {
          const json = exportToJson(targetList,undefined,cadDoc);
          this.setViewerStatus(`Exported properties for ${targetList.length} source entities to JSON`, 'ok');
          return { ok: true, mode: 'schedule-export-json', count: targetList.length, json };
        }
        const summary = buildScheduleSummary(targetList,cadDoc);
        this.setViewerStatus(
          `Schedule: ${summary.sourceEntityCount} source entities / ${summary.totalEntities} property rows | Length=${summary.totalLength.toFixed(1)} ${summary.unit} | Area=${summary.totalArea.toFixed(1)} ${summary.unit}²`,
          'ok'
        );
        return { ok: true, mode: 'schedule-summary', summary };
      }
      const spec = IDLE_TOOL_ALIASES[cmd];
      if (spec) {
        const [kind, target] = spec;
        if (kind === 'draft') coord.activateDraftTool?.(target);
        else if (kind === 'insert') coord.activateInsertTool?.(target);
        else if (kind === 'annotate') coord.activateAnnotateTool?.(target);
        else if (kind === 'modify') coord.activateModifyTool?.(target);
        return { ok: true, mode: 'idle-tool-launch', kind, tool: target };
      }
    }

    return null;
  }
}
