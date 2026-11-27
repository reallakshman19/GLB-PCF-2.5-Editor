/**
 * core/commands/cad/edit-commands/array-command.js
 *
 * Pure ES module (no DOM, Three.js, or CEG imports).
 * ArrayEntitiesCommand builds Rectangular (rows x cols) or Polar (center, count, fillAngle)
 * copies reusing canonical applyTranslation / applyRotation transforms with atomic Undo/Redo.
 */

import { CadCommand } from '../cad-command.js';
import { ChangeSet, cloneNativeValue } from '../change-set.js';
import { DxfEntity } from '../../../../formats/dxf/model/dxf-entity.js';
import { applyTranslation, applyRotation } from '../transform-commands.js';

const MAX_ARRAY_COPIES = 500;

function resolveEntityAnchor(entity) {
  const g = entity?.geometry || {};
  return (
    g.center
    || g.insertionPoint
    || g.start
    || g.point
    || g.alignmentPoint
    || g.definitionPoint
    || g.vertices?.[0]
    || g.controlPoints?.[0]
    || g.defPoints?.p10
    || { x: 0, y: 0, z: 0 }
  );
}

function cloneEntityForArray(document, src) {
  const clone = new DxfEntity({
    id: `${document.id}:committed:${document.handles.handseed}`,
    handle: document.handles.allocate(),
    ownerHandle: src.ownerHandle,
    layoutId: src.layoutId,
    type: src.type,
    layerId: src.layerId,
    space: src.space,
    style: cloneNativeValue(src.style || {}),
    geometry: cloneNativeValue(src.geometry || {}),
    attributes: cloneNativeValue(src.attributes || {}),
    source: {
      order: document.entities.length,
      rawTags: [],
    },
    state: {
      modified: true,
      generated: true,
      deleted: false,
    },
  });
  clone.source.copiedRawTags = (src.source?.rawTags || []).slice();
  return clone;
}

export class ArrayEntitiesCommand extends CadCommand {
  constructor(sourceEntityIds, params = {}) {
    const ids = Array.isArray(sourceEntityIds) ? sourceEntityIds : [sourceEntityIds];
    const mode = String(params.mode || 'RECT').toUpperCase();
    super({ name: 'ARRAY', description: `${mode} array for ${ids.length} entity(s)` });
    this.sourceEntityIds = ids;
    this.mode = mode;
    this.params = { ...params, mode };
    this.createdEntities = [];
  }

  validateOperands(document, entities) {
    if (!entities.length) throw new Error('ARRAY requires at least one source entity');
    for (const e of entities) {
      if (e.attributes?.subEntities?.length || e.attributes?.attribs?.length || e.source?.rawTags?.some((t) => [102, 340, 350, 360].includes(t.code))) {
        throw new Error('Array of an owned compound or reference closure is not supported');
      }
    }
    if (this.mode === 'RECT') {
      const rows = Number(this.params.rows ?? 1);
      const cols = Number(this.params.cols ?? 1);
      const rowSpacing = Number(this.params.rowSpacing ?? 0);
      const colSpacing = Number(this.params.colSpacing ?? 0);
      if (!Number.isInteger(rows) || rows < 1 || !Number.isInteger(cols) || cols < 1 || rows * cols < 2) {
        throw new Error('RECT array requires integer rows, cols >= 1 with rows * cols >= 2');
      }
      if (!Number.isFinite(rowSpacing) || !Number.isFinite(colSpacing)) {
        throw new Error('RECT array requires finite row/column spacing');
      }
      if ((rows * cols - 1) * entities.length > MAX_ARRAY_COPIES) {
        throw new Error(`Array exceeds ${MAX_ARRAY_COPIES} copy limit`);
      }
    } else if (this.mode === 'POLAR') {
      const count = Number(this.params.count ?? 0);
      const center = this.params.center;
      const fillAngleDeg = Number(this.params.fillAngleDeg ?? 360);
      if (!Number.isInteger(count) || count < 2) {
        throw new Error('POLAR array requires integer count >= 2');
      }
      if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) {
        throw new Error('POLAR array requires finite center point');
      }
      if (!Number.isFinite(fillAngleDeg) || Math.abs(fillAngleDeg) < 1e-6) {
        throw new Error('POLAR array requires non-zero fill angle');
      }
      if ((count - 1) * entities.length > MAX_ARRAY_COPIES) {
        throw new Error(`Array exceeds ${MAX_ARRAY_COPIES} copy limit`);
      }
    } else {
      throw new Error(`Unsupported ARRAY mode: ${this.mode}`);
    }
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    if (this.createdEntities.length) {
      for (const clone of this.createdEntities) {
        document.addEntity(clone);
        changeSet.addAdded(clone);
      }
      this.executed = true;
      return changeSet;
    }

    const sources = this.sourceEntityIds.map((id) => document.getEntity(id)).filter(Boolean);

    if (this.mode === 'RECT') {
      const rows = Number(this.params.rows);
      const cols = Number(this.params.cols);
      const rowSpacing = Number(this.params.rowSpacing ?? 0);
      const colSpacing = Number(this.params.colSpacing ?? 0);

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (r === 0 && c === 0) continue;
          const dx = c * colSpacing;
          const dy = r * rowSpacing;
          for (const src of sources) {
            const clone = cloneEntityForArray(document, src);
            applyTranslation(clone, dx, dy, 0);
            document.addEntity(clone);
            this.createdEntities.push(clone);
            changeSet.addAdded(clone);
          }
        }
      }
    } else {
      const count = Number(this.params.count);
      const center = {
        x: Number(this.params.center.x) || 0,
        y: Number(this.params.center.y) || 0,
        z: Number(this.params.center.z) || 0,
      };
      const fillAngleDeg = Number(this.params.fillAngleDeg ?? 360);
      const rotateItems = this.params.rotateItems !== false;
      const stepDeg = Math.abs(Math.abs(fillAngleDeg) - 360) < 1e-6
        ? fillAngleDeg / count
        : fillAngleDeg / (count - 1);

      for (let i = 1; i < count; i++) {
        const angleDeg = i * stepDeg;
        const rad = (angleDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);

        for (const src of sources) {
          const clone = cloneEntityForArray(document, src);
          if (rotateItems) {
            applyRotation(clone, center, angleDeg);
          } else {
            const anchor = resolveEntityAnchor(src);
            const rx = (anchor.x ?? 0) - center.x;
            const ry = (anchor.y ?? 0) - center.y;
            const targetX = center.x + rx * cos - ry * sin;
            const targetY = center.y + rx * sin + ry * cos;
            applyTranslation(clone, targetX - (anchor.x ?? 0), targetY - (anchor.y ?? 0), 0);
          }
          document.addEntity(clone);
          this.createdEntities.push(clone);
          changeSet.addAdded(clone);
        }
      }
    }

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);
    for (const clone of this.createdEntities) {
      const res = document.removeEntity(clone.id);
      if (res?.entity) changeSet.addDeleted(res.entity, res.index);
    }
    this.executed = false;
    return changeSet;
  }
}
