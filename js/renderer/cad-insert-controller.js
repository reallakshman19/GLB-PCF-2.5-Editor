/**
 * js/renderer/cad-insert-controller.js
 *
 * Controller for interactive 2D CAD component & symbol insertion (VALVE, FLANGE, TEE, SUPPORT).
 * - Natively generates DXF BLOCK definitions with standard 2D engineering piping glyphs.
 * - Snaps to pipeline segments (LINE, LWPOLYLINE) and auto-aligns rotation along pipe vector.
 * - Displays real-time ghost/preview overlay during hover.
 * - Commits via atomic AddEntityCommand (with full Undo/Redo support).
 * - Integrates with DxfSpatialIndex, SelectionManager, and CadInspectorController.
 */

import { DxfBlock } from '../../formats/dxf/model/dxf-block.js';
import { DxfEntity } from '../../formats/dxf/model/dxf-entity.js';
import { AddEntityCommand } from '../../core/commands/cad/entity-modify-commands.js';
import { attachBlockDefinition } from '../../core/commands/cad/edit-commands/generated-entity.js';

export const CAD_SYMBOL_NAMES = {
  VALVE: 'SYM_VALVE',
  FLANGE: 'SYM_FLANGE',
  TEE: 'SYM_TEE',
  SUPPORT: 'SYM_SUPPORT',
};

const mkLine = (x1, y1, x2, y2) => new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: x1, y: y1, z: 0 }, end: { x: x2, y: y2, z: 0 } } });
const mkCircle = (cx, cy, r) => new DxfEntity({ type: 'CIRCLE', layerId: '0', geometry: { center: { x: cx, y: cy, z: 0 }, radius: r } });

/**
 * Standard 2D piping symbol geometry definitions centered at (0, 0, 0).
 */
export function getStandardSymbolDefinitions() {
  return {
    VALVE: {
      blockName: CAD_SYMBOL_NAMES.VALVE,
      createEntities: () => [
        mkLine(-150, -75, -150, 75), mkLine(-150, 75, 0, 0), mkLine(0, 0, -150, -75),
        mkLine(150, -75, 150, 75), mkLine(150, 75, 0, 0), mkLine(0, 0, 150, -75),
        mkLine(0, 0, 0, 150), mkLine(-75, 150, 75, 150),
      ],
      previewLines: [
        [-150, -75, -150, 75], [-150, 75, 0, 0], [0, 0, -150, -75],
        [150, -75, 150, 75], [150, 75, 0, 0], [0, 0, 150, -75],
        [0, 0, 0, 150], [-75, 150, 75, 150],
      ],
    },
    FLANGE: {
      blockName: CAD_SYMBOL_NAMES.FLANGE,
      createEntities: () => [
        mkLine(-40, -120, -40, 120), mkLine(40, -120, 40, 120),
        mkLine(-100, -80, -40, -120), mkLine(-100, 80, -40, 120),
        mkLine(40, -120, 100, -80), mkLine(40, 120, 100, 80),
        mkLine(-100, 0, 100, 0),
      ],
      previewLines: [
        [-40, -120, -40, 120], [40, -120, 40, 120],
        [-100, -80, -40, -120], [-100, 80, -40, 120],
        [40, -120, 100, -80], [40, 120, 100, 80],
        [-100, 0, 100, 0],
      ],
    },
    TEE: {
      blockName: CAD_SYMBOL_NAMES.TEE,
      createEntities: () => [
        mkLine(-150, 0, 150, 0), mkLine(0, 0, 0, 200), mkLine(-60, 200, 60, 200),
        mkCircle(0, 0, 25),
      ],
      previewLines: [
        [-150, 0, 150, 0], [0, 0, 0, 200], [-60, 200, 60, 200],
        [-25, 0, 0, 25], [0, 25, 25, 0], [25, 0, 0, -25], [0, -25, -25, 0],
      ],
    },
    SUPPORT: {
      blockName: CAD_SYMBOL_NAMES.SUPPORT,
      createEntities: () => [
        mkLine(-100, 0, 100, 0), mkLine(0, 0, 0, -200), mkLine(-120, -200, 120, -200),
        mkLine(-80, -200, -120, -250), mkLine(0, -200, -40, -250), mkLine(80, -200, 40, -250),
      ],
      previewLines: [
        [-100, 0, 100, 0], [0, 0, 0, -200], [-120, -200, 120, -200],
        [-80, -200, -120, -250], [0, -200, -40, -250], [80, -200, 40, -250],
      ],
    },
  };
}

export class CadInsertController {
  /**
   * @param {Object} options
   * @param {HTMLElement} options.container
   * @param {Object} options.renderer
   * @param {import('../ui/cad/cad-document-session.js').CadDocumentSession} [options.cadSession]
   * @param {Object} [options.snapController]
   * @param {Function} [options.onPromptChange]
   * @param {Function} [options.emit]
   */
  constructor(options = {}) {
    this.container = options.container;
    this.renderer = options.renderer;
    this.cadSession = options.cadSession;
    this.snapController = options.snapController;
    this.onPromptChange = options.onPromptChange || (() => {});
    this.emit = options.emit || (() => {});
    this._standaloneKeyEvents = options.standaloneKeyEvents !== false;

    this.activeComponent = null; // 'VALVE' | 'FLANGE' | 'TEE' | 'SUPPORT'
    this.activeBlockName = null;
    this.activeScale = 1;
    this.currentPreviewPoint = null;
    this.currentRotation = 0; // in degrees
    this.manualAngleOffset = 0; // user-adjusted angle offset

    this.THREE = options.renderer?.getThree?.() || options.renderer?._three || (typeof window !== 'undefined' && window.THREE) || null;
    this._overlayGroup = null;
    this._initOverlayGroup();

    this._boundOnPointerMove = this._onPointerMove.bind(this);
    this._boundOnPointerDown = this._onPointerDown.bind(this);
    this._boundOnKeyDown = this._onKeyDown.bind(this);
    this.attachEvents();
  }

  _initOverlayGroup() {
    if (!this.THREE || !this.renderer) return;
    this._overlayGroup = new this.THREE.Group();
    this._overlayGroup.name = 'CadInsertOverlay';
    this._overlayGroup.visible = false;
    this.renderer.addOverlayGroup?.(this._overlayGroup,{cadOnly:true});
  }

  attachEvents() {
    if (!this.container) return;
    this.container.addEventListener('pointermove', this._boundOnPointerMove);
    this.container.addEventListener('pointerdown', this._boundOnPointerDown);
    if (this._standaloneKeyEvents && typeof window !== 'undefined') {
      window.addEventListener('keydown', this._boundOnKeyDown);
    }
  }

  detachEvents() {
    if (!this.container) return;
    this.container.removeEventListener('pointermove', this._boundOnPointerMove);
    this.container.removeEventListener('pointerdown', this._boundOnPointerDown);
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._boundOnKeyDown);
    }
  }

  isToolActive() {
    return Boolean(this.activeComponent || this.activeBlockName);
  }

  activateTool(componentType = 'VALVE') {
    const comp = String(componentType || 'VALVE').toUpperCase();
    const defs = getStandardSymbolDefinitions();
    if (!defs[comp]) {
      this.onPromptChange(`Unknown symbol type: ${comp}`);
      return false;
    }

    this.activeBlockName = null;
    this.activeScale = 1;
    this.activeComponent = comp;
    this.currentRotation = 0;
    this.manualAngleOffset = 0;

    this.onPromptChange(`${comp}: Hover over pipe to snap & align, Click to insert [R: Rotate 90°, Esc: Cancel]`);
    this.emit('cad:insert-tool-activated', { component: comp });
    return true;
  }

  activateBlockTool(blockName, options = {}) {
    const doc = this.cadSession?.document;
    const block = doc?.getBlock?.(String(blockName || '').trim());
    if (!block) {
      this.onPromptChange(`Unknown block: ${blockName}`);
      return false;
    }
    this.activeComponent = null;
    this.activeBlockName = block.name;
    this.activeScale = Number(options.scale) > 0 ? Number(options.scale) : 1;
    this.currentRotation = 0;
    this.manualAngleOffset = Number(options.rotation) || 0;
    this.onPromptChange(`INSERT ${block.name}: Click placement point [R: Rotate 90°, Esc: Cancel]`);
    this.emit('cad:insert-tool-activated', { blockName: block.name });
    return true;
  }

  deactivateTool() {
    this.activeComponent = null;
    this.activeBlockName = null;
    this.activeScale = 1;
    this.currentPreviewPoint = null;
    this.currentRotation = 0;
    this.manualAngleOffset = 0;
    this._clearPreview();
    this.renderer?.clearSnapGlyph?.();
    this.onPromptChange('');
    this.emit('cad:insert-tool-deactivated', {});
  }

  _buildSymbolBlock(componentType) {
    const defs = getStandardSymbolDefinitions();
    const def = defs[String(componentType || '').toUpperCase()];
    if (!def) return null;
    return new DxfBlock({
      name: def.blockName,
      basePoint: { x: 0, y: 0, z: 0 },
      entities: def.createEntities(),
    });
  }

  ensureSymbolBlock(cadDoc, componentType) {
    if (!cadDoc) return null;
    const defs = getStandardSymbolDefinitions();
    const def = defs[String(componentType || '').toUpperCase()];
    if (!def) return null;

    const blockName = def.blockName;
    if (!cadDoc.getBlock(blockName)) {
      const block = this._buildSymbolBlock(componentType);
      attachBlockDefinition(cadDoc, block);
    }
    return blockName;
  }

  _pickWorldPoint(ev) {
    if (!this.renderer || !this.container) return null;
    const rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    return this.renderer.pickPlane ? this.renderer.pickPlane(ndcX, ndcY, 0) : null;
  }

  computeAlignment(point, tolerance = 500) {
    if (!this.cadSession?.hasDocument?.()) {
      return { point, angleDeg: this.manualAngleOffset, snappedEntityId: null };
    }

    const doc = this.cadSession.document;
    const spatialIndex = this.cadSession.spatialIndex;
    let bestSnap = null;
    let minDistance = Infinity;

    // 1. Search candidate entities near point in spatial index
    if (spatialIndex?.searchPoint) {
      const candidateIds = spatialIndex.searchPoint(point.x, point.y, tolerance);
      for (const id of candidateIds) {
        const ent = doc.getEntity(id);
        if (!ent || ent.state?.deleted) continue;

        if (ent.type === 'LINE' && ent.geometry?.start && ent.geometry?.end) {
          const s = ent.geometry.start;
          const e = ent.geometry.end;
          const { proj, dist, angleDeg } = this._projectPointOnSegment(point, s, e);
          if (dist < minDistance && dist <= tolerance) {
            minDistance = dist;
            bestSnap = { point: proj, angleDeg, snappedEntityId: ent.id };
          }
        } else if ((ent.type === 'LWPOLYLINE' || ent.type === 'POLYLINE') && Array.isArray(ent.geometry?.vertices)) {
          const v = ent.geometry.vertices;
          for (let i = 0; i < (ent.geometry.closed ? v.length : v.length - 1); i++) {
            const p1 = v[i];
            const p2 = v[(i + 1) % v.length];
            const { proj, dist, angleDeg } = this._projectPointOnSegment(point, p1, p2);
            if (dist < minDistance && dist <= tolerance) {
              minDistance = dist;
              bestSnap = { point: proj, angleDeg, snappedEntityId: ent.id };
            }
          }
        }
      }
    }

    if (bestSnap) {
      const finalAngle = (bestSnap.angleDeg + this.manualAngleOffset + 360) % 360;
      return { ...bestSnap, angleDeg: Math.round(finalAngle * 100) / 100 };
    }

    return { point, angleDeg: (this.manualAngleOffset + 360) % 360, snappedEntityId: null };
  }

  _projectPointOnSegment(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const angleDeg = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;

    if (lenSq < 1e-9) {
      const d = Math.hypot(p.x - a.x, p.y - a.y);
      return { proj: { x: a.x, y: a.y, z: a.z || 0 }, dist: d, angleDeg: 0 };
    }

    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const proj = { x: a.x + t * dx, y: a.y + t * dy, z: (a.z || 0) + t * ((b.z || 0) - (a.z || 0)) };
    const dist = Math.hypot(p.x - proj.x, p.y - proj.y);
    return { proj, dist, angleDeg };
  }

  _onPointerMove(ev) {
    if (!this.isToolActive() || !this.cadSession?.hasDocument?.()) return;
    const rawPoint = this._pickWorldPoint(ev);
    if (!rawPoint) return;

    let targetPoint = rawPoint;
    if (this.snapController?.isSnapEnabled?.()) {
      const snapCandidate = this.snapController.resolveSnap(rawPoint);
      if (snapCandidate?.point) {
        targetPoint = snapCandidate.point;
        this.renderer?.setSnapGlyph?.(snapCandidate);
      } else {
        this.renderer?.clearSnapGlyph?.();
      }
    }

    const label = this.activeBlockName || this.activeComponent;
    const alignment = this.activeComponent
      ? this.computeAlignment(targetPoint)
      : { point: targetPoint, angleDeg: (this.manualAngleOffset + 360) % 360, snappedEntityId: null };
    this.currentPreviewPoint = alignment.point;
    this.currentRotation = alignment.angleDeg;

    const snapInfo = alignment.snappedEntityId ? ` [Aligned along pipe: ${Math.round(alignment.angleDeg)}°]` : ` [Angle: ${Math.round(alignment.angleDeg)}°]`;
    this.onPromptChange(`${label}: Click to insert${snapInfo} [R: Rotate 90°, Esc: Cancel]`);
    this._renderPreview(this.currentPreviewPoint, this.currentRotation);
  }

  _onPointerDown(ev) {
    if (!this.isToolActive() || ev.button !== 0 || !this.cadSession?.hasDocument?.()) return;
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar')) return;
    ev.preventDefault();
    ev.stopPropagation?.();

    if (!this.currentPreviewPoint) {
      const raw = this._pickWorldPoint(ev);
      if (raw) {
        const align = this.activeComponent
          ? this.computeAlignment(raw)
          : { point: raw, angleDeg: (this.manualAngleOffset + 360) % 360 };
        this.currentPreviewPoint = align.point;
        this.currentRotation = align.angleDeg;
      }
    }

    if (this.currentPreviewPoint) {
      if (this.activeBlockName) {
        this.insertBlock(this.activeBlockName, this.currentPreviewPoint, this.currentRotation, this.activeScale);
      } else {
        this.insertComponent(this.activeComponent, this.currentPreviewPoint, this.currentRotation);
      }
    }
  }

  insertBlock(blockName, insertionPoint, rotationDeg = 0, scale = 1) {
    const doc = this.cadSession?.document;
    if (!doc) return null;
    const block = doc.getBlock?.(String(blockName || '').trim());
    if (!block) return null;

    const s = Number.isFinite(Number(scale)) && Number(scale) > 0 ? Number(scale) : 1;
    const activeLayer = this.cadSession.activeLayer || '0';
    const insertEntity = new DxfEntity({
      type: 'INSERT',
      layerId: activeLayer,
      geometry: {
        insertionPoint: { x: insertionPoint.x, y: insertionPoint.y, z: insertionPoint.z || 0 },
        scale: { x: s, y: s, z: s },
        rotation: Number(rotationDeg) || 0,
      },
      attributes: {
        blockName: block.name,
      },
    });
    const res = this.cadSession.executeCommand(new AddEntityCommand(insertEntity));
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    this.cadSession.selectionManager?.select?.([insertEntity.id]);
    this.emit('cad:component-inserted', {
      blockName: block.name,
      entityId: insertEntity.id,
      handle: insertEntity.handle,
      insertionPoint,
      rotation: Number(rotationDeg) || 0,
    });
    this.onPromptChange(`INSERT ${block.name} at (${Math.round(insertionPoint.x)}, ${Math.round(insertionPoint.y)}). Click to insert another or Esc to finish.`);
    return insertEntity;
  }

  insertComponent(componentType, insertionPoint, rotationDeg = 0) {
    if (!this.cadSession?.hasDocument?.()) return null;
    const comp = String(componentType || 'VALVE').toUpperCase();
    const defs = getStandardSymbolDefinitions();
    const def = defs[comp];
    if (!def) return null;
    const blockName = def.blockName;

    const activeLayer = this.cadSession.activeLayer || '0';
    const insertEntity = new DxfEntity({
      type: 'INSERT',
      layerId: activeLayer,
      geometry: {
        insertionPoint: { x: insertionPoint.x, y: insertionPoint.y, z: insertionPoint.z || 0 },
        scale: { x: 1, y: 1, z: 1 },
        rotation: rotationDeg,
      },
      attributes: {
        blockName,
        componentType: comp,
      },
    });

    const cmd = new AddEntityCommand(insertEntity, {
      ensureBlock: { name: blockName, create: () => this._buildSymbolBlock(comp) },
    });
    const res = this.cadSession.executeCommand(cmd);
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });

    // Select the newly inserted component
    if (this.cadSession.selectionManager) {
      this.cadSession.selectionManager.select([insertEntity.id]);
    }

    this.emit('cad:component-inserted', {
      component: comp,
      entityId: insertEntity.id,
      handle: insertEntity.handle,
      insertionPoint,
      rotation: rotationDeg,
    });

    this.onPromptChange(`${comp} inserted at (${Math.round(insertionPoint.x)}, ${Math.round(insertionPoint.y)}). Click to insert another or Esc to finish.`);
    return insertEntity;
  }

  processAction(componentType, point, rotationDeg = null) {
    if (this.activeBlockName && !componentType) {
      const rot = rotationDeg !== null ? rotationDeg : (this.manualAngleOffset + 360) % 360;
      return this.insertBlock(this.activeBlockName, point, rot, this.activeScale);
    }
    const comp = componentType || this.activeComponent || 'VALVE';
    const align = rotationDeg !== null ? { point, angleDeg: rotationDeg } : this.computeAlignment(point);
    return this.insertComponent(comp, align.point, align.angleDeg);
  }

  _onKeyDown(ev) {
    if (!this.isToolActive()) return;
    const isTyping = /input|textarea|select/i.test(ev.target?.tagName || '');
    if (isTyping) return;
    const key = ev.key?.toLowerCase();

    if (key === 'escape') {
      ev.preventDefault();
      ev.stopPropagation?.();
      ev.stopImmediatePropagation?.();
      this.deactivateTool();
      return;
    }

    if (key === 'r') {
      ev.preventDefault();
      this.manualAngleOffset = (this.manualAngleOffset + 90) % 360;
      if (this.currentPreviewPoint) {
        const align = this.activeComponent
          ? this.computeAlignment(this.currentPreviewPoint)
          : { angleDeg: (this.manualAngleOffset + 360) % 360 };
        this.currentRotation = align.angleDeg;
        this._renderPreview(this.currentPreviewPoint, this.currentRotation);
      }
    }
  }

  _renderPreview(point, rotationDeg) {
    if (!this.THREE || !this._overlayGroup) return;

    while (this._overlayGroup.children.length > 0) {
      const c = this._overlayGroup.children[0];
      this._overlayGroup.remove(c);
      c.geometry?.dispose?.();
      c.material?.dispose?.();
    }

    const defs = getStandardSymbolDefinitions();
    const def = this.activeComponent ? defs[this.activeComponent] : null;
    const previewSegs = def?.previewLines ? [...def.previewLines] : [];
    if (!def && this.activeBlockName) {
      const block = this.cadSession?.document?.getBlock?.(this.activeBlockName);
      for (const ent of block?.entities || []) {
        const g = ent.geometry || {};
        if (ent.type === 'LINE' && g.start && g.end) previewSegs.push([g.start.x, g.start.y, g.end.x, g.end.y]);
        else if (ent.type === 'CIRCLE' && g.center && g.radius > 0) {
          const { x: cx, y: cy } = g.center;
          const r = g.radius;
          previewSegs.push([cx - r, cy, cx, cy + r], [cx, cy + r, cx + r, cy], [cx + r, cy, cx, cy - r], [cx, cy - r, cx - r, cy]);
        } else if (Array.isArray(g.vertices) && g.vertices.length >= 2) {
          for (let i = 0; i < g.vertices.length - 1; i++) previewSegs.push([g.vertices[i].x, g.vertices[i].y, g.vertices[i + 1].x, g.vertices[i + 1].y]);
        }
      }
    }
    if (!previewSegs.length) {
      this._overlayGroup.visible = false;
      return;
    }

    const s = this.activeBlockName ? this.activeScale : 1;
    const positions = [];
    for (const [x1, y1, x2, y2] of previewSegs) {
      positions.push(x1 * s, y1 * s, 0, x2 * s, y2 * s, 0);
    }

    const geom = new this.THREE.BufferGeometry();
    geom.setAttribute('position', new this.THREE.Float32BufferAttribute(positions, 3));
    const mat = new this.THREE.LineBasicMaterial({
      color: 0x00ffff,
      depthTest: false,
      transparent: true,
      opacity: 0.85,
    });
    const lines = new this.THREE.LineSegments(geom, mat);

    lines.position.set(point.x, point.y, point.z || 0);
    lines.rotation.z = (rotationDeg * Math.PI) / 180;
    this._overlayGroup.add(lines);
    this._overlayGroup.visible = true;
    this.renderer?.renderNow?.();
  }

  _clearPreview() {
    if (!this._overlayGroup) return;
    while (this._overlayGroup.children.length > 0) {
      const c = this._overlayGroup.children[0];
      this._overlayGroup.remove(c);
      c.geometry?.dispose?.();
      c.material?.dispose?.();
    }
    this._overlayGroup.visible = false;
    this.renderer?.renderNow?.();
  }

  destroy() {
    this.detachEvents();
    this.deactivateTool();
    if (this._overlayGroup && this.renderer) {
      this.renderer.removeOverlayGroup?.(this._overlayGroup);
    }
  }
}
