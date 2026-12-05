/**
 * core/commands/cad/edit-commands/create-block-command.js
 *
 * Groups selected native DxfEntity records into a reusable DxfBlock definition
 * (`BLOCK` + `BLOCK_RECORD`) translated relative to `basePoint`, and optionally
 * replaces the source entities with a parent `INSERT` reference.
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 */

import { CadCommand } from '../cad-command.js';
import { ChangeSet, snapshotEntityState, restoreEntityState, cloneNativeValue } from '../change-set.js';
import { applyTranslation } from '../transform-commands.js';
import { validateRemoval } from '../native-reference-validation.js';
import { attachBlockDefinition, detachBlockDefinition, addGenerated } from './generated-entity.js';
import { DxfBlock } from '../../../../formats/dxf/model/dxf-block.js';
import { DxfEntity } from '../../../../formats/dxf/model/dxf-entity.js';

export class CreateBlockCommand extends CadCommand {
  constructor(blockName, entityIds, basePoint = { x: 0, y: 0, z: 0 }, options = {}) {
    const cleanName = String(blockName || '').trim();
    super({ name: 'CREATE_BLOCK', description: `Create block "${cleanName}"` });
    this.blockName = cleanName;
    this.entityIds = Array.isArray(entityIds) ? entityIds : [entityIds].filter(Boolean);
    this.basePoint = {
      x: Number(basePoint?.x) || 0,
      y: Number(basePoint?.y) || 0,
      z: Number(basePoint?.z) || 0,
    };
    this.options = options || {};
    this.replaceWithInsert = options.replaceWithInsert !== false && !options.keepOriginals;
    this.createdBlock = null;
    this.createdEntity = null;
    this.removedEntities = [];
  }

  validateOperands(document, entities) {
    if (!this.blockName || /[\r\n\0]/.test(this.blockName)) {
      throw new Error('CreateBlockCommand requires a valid non-empty block name');
    }
    const upper = this.blockName.toUpperCase();
    if (upper === '*MODEL_SPACE' || upper === '*PAPER_SPACE' || upper.startsWith('*')) {
      throw new Error(`Reserved block name cannot be created: ${this.blockName}`);
    }
    if (document.getBlock(this.blockName)) {
      throw new Error(`Block '${this.blockName}' already exists`);
    }
    if (!entities.length) {
      throw new Error('CreateBlockCommand requires at least one source entity');
    }
    if (this.replaceWithInsert) {
      validateRemoval(document, entities);
    }
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    this.removedEntities = [];
    this.createdBlock = null;
    this.createdEntity = null;

    const originalPositions = new Map(document.entities.map((e, i) => [e.id, i]));
    const localEntities = [];
    const insertLayer = document.getEntity(this.entityIds[0])?.layerId || '0';

    for (const id of this.entityIds) {
      const entity = document.getEntity(id);
      if (!entity) continue;

      const clone = new DxfEntity({
        type: entity.type,
        layerId: entity.layerId || '0',
        space: entity.space || 'model',
        style: cloneNativeValue(entity.style || {}),
        geometry: cloneNativeValue(entity.geometry || {}),
        attributes: cloneNativeValue(entity.attributes || {}),
        state: { generated: true },
      });
      if (clone.attributes?.subEntities) delete clone.attributes.subEntities;
      if (clone.attributes?.attribs) delete clone.attributes.attribs;

      applyTranslation(clone, -this.basePoint.x, -this.basePoint.y, -(this.basePoint.z || 0));
      localEntities.push(clone);

      if (this.replaceWithInsert) {
        const snapshot = snapshotEntityState(entity);
        const res = document.removeEntity(entity);
        if (res) {
          this.removedEntities.push({
            entity: res.entity,
            index: originalPositions.get(res.entity.id),
            snapshot,
          });
          changeSet.addDeleted(res.entity, res.index);
        }
      }
    }

    const block = new DxfBlock({
      name: this.blockName,
      basePoint: { x: 0, y: 0, z: 0 },
      entities: localEntities,
    });
    attachBlockDefinition(document, block);
    this.createdBlock = block;

    if (this.replaceWithInsert) {
      const insertEnt = new DxfEntity({
        type: 'INSERT',
        layerId: this.options.layerId || insertLayer || '0',
        geometry: {
          insertionPoint: { ...this.basePoint },
          scale: { x: 1, y: 1, z: 1 },
          rotation: 0,
        },
        attributes: {
          blockName: this.blockName,
        },
        state: { generated: true, modified: true },
      });
      addGenerated(document, insertEnt);
      this.createdEntity = insertEnt;
      changeSet.addAdded(insertEnt, document.entities.length - 1);
    }

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);

    if (this.createdEntity) {
      const res = document.removeEntity(this.createdEntity);
      if (res) changeSet.addDeleted(res.entity, res.index);
    }

    const sorted = [...this.removedEntities].sort((a, b) => a.index - b.index);
    for (const rec of sorted) {
      restoreEntityState(rec.entity, rec.snapshot, document);
      document.addEntity(rec.entity, rec.index);
      changeSet.addAdded(rec.entity, rec.index);
    }

    if (this.createdBlock) {
      detachBlockDefinition(document, this.createdBlock);
    }

    this.executed = false;
    return changeSet;
  }
}
