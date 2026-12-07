/**
 * core/commands/cad/entity-modify-commands.js
 *
 * Entity Modification Commands:
 * - DeleteEntitiesCommand
 * - ChangeLayerCommand
 * - ChangePropertiesCommand
 * - EditTextCommand
 * - GripEditCommand
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 * Touched source tags stay available to the native byte-overlay writer.
 */

import {insertionAnchor} from '../../geometry/cad-source-plane.js';
import { CadCommand } from './cad-command.js';
import { ChangeSet, snapshotEntityState, restoreEntityState } from './change-set.js';
import { attachBlockDefinition, detachBlockDefinition, attachLayerDefinition, detachLayerDefinition } from './edit-commands/generated-entity.js';

/**
 * Delete one or more entities from the document.
 */
export class DeleteEntitiesCommand extends CadCommand {
  /**
   * @param {Array<string>} entityIds
   */
  constructor(entityIds) {
    super({ name: 'DELETE', description: `Delete ${entityIds.length} entities` });
    this.entityIds = Array.isArray(entityIds) ? entityIds : [entityIds];
    this.deletedRecords = []; // Array<{ entity, index, snapshot }>
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    this.deletedRecords = [];

    const originalPositions=new Map(document.entities.map((e,i)=>[e.id,i]));
    for (const id of this.entityIds) {
      const entity = document.getEntity(id);
      if (!entity) continue;

      const snapshot = snapshotEntityState(entity);
      const res = document.removeEntity(entity);
      if (res) {
        this.deletedRecords.push({ entity: res.entity, index: originalPositions.get(entity.id), snapshot });
        changeSet.addDeleted(res.entity, res.index);
      }
    }

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);

    // Restore in original document index order
    this.deletedRecords.sort((a, b) => a.index - b.index);

    for (const rec of this.deletedRecords) {
      restoreEntityState(rec.entity, rec.snapshot, document);
      document.addEntity(rec.entity, rec.index);
      changeSet.addAdded(rec.entity);
    }

    this.executed = false;
    return changeSet;
  }
}

/**
 * Move entities to a different layer.
 */
export class ChangeLayerCommand extends CadCommand {
  /**
   * @param {Array<string>} entityIds
   * @param {string} targetLayer
   */
  constructor(entityIds, targetLayer) {
    super({ name: 'CHANGE_LAYER', description: `Move ${entityIds.length} entities to layer "${targetLayer}"` });
    this.entityIds = Array.isArray(entityIds) ? entityIds : [entityIds];
    this.targetLayer = String(targetLayer).trim();
    this.snapshots = new Map();
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    this.snapshots.clear();

    for (const id of this.entityIds) {
      const entity = document.getEntity(id);
      if (!entity) continue;

      const before = snapshotEntityState(entity);
      this.snapshots.set(entity.id, before);

      document.moveEntityToLayer(entity, this.targetLayer);
      entity.markModified();

      const after = snapshotEntityState(entity);
      changeSet.addModified(entity.id, entity, before, after);
    }

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);

    for (const id of this.entityIds) {
      const entity = document.getEntity(id);
      const before = this.snapshots.get(entity?.id);
      if (!entity || !before) continue;

      const current = snapshotEntityState(entity);
      restoreEntityState(entity, before, document);

      changeSet.addModified(entity.id, entity, current, before);
    }

    this.executed = false;
    return changeSet;
  }
}

/**
 * Modify entity display properties (color, lineType, lineWeight).
 */
export class ChangePropertiesCommand extends CadCommand {
  /**
   * @param {Array<string>} entityIds
   * @param {Object} properties
   * @param {number} [properties.colorIndex]
   * @param {number|null} [properties.trueColor]
   * @param {string} [properties.colorMode]
   * @param {string} [properties.lineType]
   * @param {string} [properties.lineTypeMode]
   * @param {number} [properties.lineWeight]
   * @param {string} [properties.lineWeightMode]
   */
  constructor(entityIds, properties = {}) {
    super({ name: 'CHANGE_PROPERTIES', description: `Change properties for ${entityIds.length} entities` });
    this.entityIds = Array.isArray(entityIds) ? entityIds : [entityIds];
    this.properties = properties;
    this.snapshots = new Map();
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    this.snapshots.clear();

    for (const id of this.entityIds) {
      const entity = document.getEntity(id);
      if (!entity) continue;

      const before = snapshotEntityState(entity);
      this.snapshots.set(entity.id, before);

      if (this.properties.colorMode != null) entity.style.colorMode = this.properties.colorMode;
      if (this.properties.colorIndex != null) entity.style.colorIndex = this.properties.colorIndex;
      if (this.properties.trueColor !== undefined) entity.style.trueColor = this.properties.trueColor;
      if (this.properties.lineTypeMode != null) entity.style.lineTypeMode = this.properties.lineTypeMode;
      if (this.properties.lineType != null) entity.style.lineType = this.properties.lineType;
      if (this.properties.lineWeightMode != null) entity.style.lineWeightMode = this.properties.lineWeightMode;
      if (this.properties.lineWeight != null) entity.style.lineWeight = this.properties.lineWeight;

      entity.markModified();

      const after = snapshotEntityState(entity);
      changeSet.addModified(entity.id, entity, before, after);
    }

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);

    for (const id of this.entityIds) {
      const entity = document.getEntity(id);
      const before = this.snapshots.get(entity?.id);
      if (!entity || !before) continue;

      const current = snapshotEntityState(entity);
      restoreEntityState(entity, before, document);

      changeSet.addModified(entity.id, entity, current, before);
    }

    this.executed = false;
    return changeSet;
  }
}

/**
 * Edit text content or attributes of TEXT / MTEXT / ATTRIB entity.
 */
export class EditTextCommand extends CadCommand {
  /**
   * @param {string} entityId
   * @param {Object} updates
   * @param {string} [updates.text]
   * @param {number} [updates.height]
   * @param {number} [updates.rotation]
   * @param {string} [updates.styleName]
   */
  constructor(entityId, updates = {}) {
    super({ name: 'EDIT_TEXT', description: `Edit text for ${entityId}` });
    this.entityId = entityId;
    this.updates = typeof updates === 'string' ? { text: updates } : (updates || {});
    this.beforeSnapshot = null;
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    const entity = document.getEntity(this.entityId);
    if (!entity) return changeSet;

    this.beforeSnapshot = snapshotEntityState(entity);

    if (this.updates.text != null) {
      if (entity.attributes) {
        entity.attributes.text = String(this.updates.text);
        if ('rawText' in entity.attributes && entity.attributes.rawText !== undefined) {
          entity.attributes.rawText = String(this.updates.text);
        }
        // Clear cached anonymous *D dimension block when overriding dimension text so 2D projection reflects the override.
        if (entity.type === 'DIMENSION' && entity.attributes.blockName) {
          entity.attributes.blockName = '';
        }
      }
    }
    if (this.updates.height != null) {
      if (entity.attributes) entity.attributes.height = Number(this.updates.height);
    }
    if (this.updates.rotation != null) {
      if (entity.attributes) entity.attributes.rotation = Number(this.updates.rotation);
    }
    if (this.updates.styleName != null) {
      if (entity.attributes) entity.attributes.styleName = String(this.updates.styleName);
    }

    entity.markModified();

    const after = snapshotEntityState(entity);
    changeSet.addModified(entity.id, entity, this.beforeSnapshot, after);

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);
    const entity = document.getEntity(this.entityId);
    if (!entity || !this.beforeSnapshot) return changeSet;

    const current = snapshotEntityState(entity);
    restoreEntityState(entity, this.beforeSnapshot, document);

    changeSet.addModified(entity.id, entity, current, this.beforeSnapshot);
    this.executed = false;
    return changeSet;
  }
}

/**
 * Grip-edit a specific vertex or control point on an entity.
 */
export class GripEditCommand extends CadCommand {
  /**
   * @param {string} entityId
   * @param {string|number} gripKey - e.g. 0 (start), 1 (end), or vertex index
   * @param {{ x: number, y: number, z?: number }} newPoint
   */
  constructor(entityId, gripKey, newPoint) {
    super({ name: 'GRIP_EDIT', description: `Grip edit ${gripKey} on ${entityId}` });
    this.entityId = entityId;
    this.gripKey = gripKey;
    this.newPoint = { x: newPoint?.x ?? 0, y: newPoint?.y ?? 0, ...(newPoint?.z == null ? {} : {z:newPoint.z}) };
    this.beforeSnapshot = null;
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    const entity = document.getEntity(this.entityId);
    if (!entity) return changeSet;

    this.beforeSnapshot = snapshotEntityState(entity);
    const g = entity.geometry;
    const target=entity.type==='LINE' ? (this.gripKey===0 || this.gripKey==='start' ? g.start : g.end) : g.center || insertionAnchor(entity) || g.vertices?.[Number(this.gripKey)];
    const point={...this.newPoint,z:this.newPoint.z ?? target?.z ?? 0};

    if (entity.type === 'LINE') {
      if (this.gripKey === 0 || this.gripKey === 'start') {
        g.start = { ...point };
      } else if (this.gripKey === 1 || this.gripKey === 'end') {
        g.end = { ...point };
      }
    } else if (entity.type === 'CIRCLE' || entity.type === 'ARC') {
      if (this.gripKey === 0 || this.gripKey === 'center') {
        g.center = { ...point };
      } else if (this.gripKey === 'radius' || typeof this.gripKey === 'number') {
        // Adjust radius by distance from center
        const dx = this.newPoint.x - (g.center?.x || 0);
        const dy = this.newPoint.y - (g.center?.y || 0);
        g.radius = Math.sqrt(dx * dx + dy * dy);
      }
    } else if (entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') {
      const idx = Number(this.gripKey);
      if (Array.isArray(g.vertices) && idx >= 0 && idx < g.vertices.length) {
        g.vertices[idx].x = this.newPoint.x;
        g.vertices[idx].y = this.newPoint.y;
        if (this.newPoint.z != null && (g.is3D || (entity.attributes.flags&8))) {
          g.vertices[idx].z = point.z;
        }
      }
      if (Array.isArray(entity.attributes?.subEntities) && idx >= 0 && idx < entity.attributes.subEntities.length) {
        const sub = entity.attributes.subEntities[idx];
        if (sub.geometry?.point) {
          sub.geometry.point.x = this.newPoint.x;
          sub.geometry.point.y = this.newPoint.y;
          if(g.is3D || (entity.attributes.flags&8))sub.geometry.point.z = point.z;
        }
      }
    } else if (entity.type === 'POINT') {
      g.point = { ...point };
    } else if (entity.type === 'TEXT' || entity.type === 'MTEXT' || entity.type === 'INSERT') {
      const anchor=insertionAnchor(entity),dx=point.x-anchor.x,dy=point.y-anchor.y,dz=point.z-(anchor.z ?? 0);
      for(const key of ['insertionPoint','alignmentPoint','point'])if(g[key])g[key]={x:g[key].x+dx,y:g[key].y+dy,z:(g[key].z ?? 0)+dz};
    }

    entity.markModified();

    const after = snapshotEntityState(entity);
    changeSet.addModified(entity.id, entity, this.beforeSnapshot, after);

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);
    const entity = document.getEntity(this.entityId);
    if (!entity || !this.beforeSnapshot) return changeSet;

    const current = snapshotEntityState(entity);
    restoreEntityState(entity, this.beforeSnapshot, document);

    changeSet.addModified(entity.id, entity, current, this.beforeSnapshot);
    this.executed = false;
    return changeSet;
  }
}

/**
 * Add a new entity to the document (with handle allocation and undo/redo support).
 */
export class AddEntityCommand extends CadCommand {
  /**
   * @param {import('../../formats/dxf/model/dxf-entity.js').DxfEntity} entity
   */
  constructor(entity, options = {}) {
    super({ name: 'ADD_ENTITY', description: `Add ${entity?.type || 'Entity'}` });
    this.entity = entity;
    this.ensureBlock = options?.ensureBlock || null;
    this.createdBlock = null;
    this._retainedBlock = null;
    this.allocatedHandle = null;
    this.addedIndex = -1;
  }

  validateOperands(document) {
    if (!this.entity) throw new Error('AddEntityCommand requires entity');
    const layerId = this.entity.layerId || this.entity.layer || '0';
    const layer = document.getLayer(layerId);
    if (layer && (layer.locked || layer.frozen)) {
      throw new Error(`Target layer '${layerId}' is locked or frozen`);
    }
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);

    this.createdBlock = null;
    if (this.ensureBlock?.name && !document.getBlock(this.ensureBlock.name)) {
      const candidate = this._retainedBlock || (typeof this.ensureBlock.create === 'function' ? this.ensureBlock.create() : this.ensureBlock.block);
      if (candidate) {
        this._retainedBlock = attachBlockDefinition(document, candidate);
        this.createdBlock = this._retainedBlock;
      }
    }

    if (!this.entity.handle) {
      this.allocatedHandle = document.handles.allocate();
      this.entity.handle = this.allocatedHandle;
    }
    this.entity.documentId = document.id;
    this.entity.state = this.entity.state || {};
    this.entity.state.generated = true;
    this.entity.state.modified = true;

    this.addedIndex = document.entities.length;
    document.addEntity(this.entity);

    changeSet.addAdded(this.entity);
    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);
    if (!this.entity) return changeSet;

    const res = document.removeEntity(this.entity);
    if (res) {
      changeSet.addDeleted(res.entity, res.index);
    }
    if (this.createdBlock) {
      detachBlockDefinition(document, this.createdBlock);
      this.createdBlock = null;
    }
    this.executed = false;
    return changeSet;
  }
}

/**
 * Create a new DXF layer definition with committed handle allocation and Undo/Redo support.
 */
export class CreateLayerCommand extends CadCommand {
  constructor(options = {}) {
    const name = String(options.name || '').trim();
    super({ name: 'CREATE_LAYER', description: `Create layer ${name}` });
    this.layerName = name;
    this.colorIndex = options.colorIndex ?? 7;
    this.lineType = String(options.lineType || 'CONTINUOUS').trim() || 'CONTINUOUS';
    this.lineWeight = options.lineWeight ?? -3;
    this.createdLayer = null;
    this._retainedLayer = null;
  }

  validateOperands(document) {
    if (!this.layerName || /[\r\n\0]/.test(this.layerName)) {
      throw new Error('CreateLayerCommand requires a valid non-empty layer name');
    }
    if (document.getLayer(this.layerName)) {
      throw new Error(`Layer '${this.layerName}' already exists`);
    }
    const c = Number(this.colorIndex);
    if (!Number.isInteger(c) || c < 1 || c > 255) {
      throw new Error('CreateLayerCommand requires integer ACI colorIndex in [1..255]');
    }
    const lt = this.lineType.toUpperCase();
    if (!['CONTINUOUS', 'BYLAYER', 'BYBLOCK'].includes(lt) && !document.tables?.lineTypes?.hasRecord(this.lineType)) {
      throw new Error(`Unknown line type '${this.lineType}'`);
    }
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    const candidate = this._retainedLayer || {
      name: this.layerName,
      colorIndex: Number(this.colorIndex),
      lineType: this.lineType,
      lineWeight: Number(this.lineWeight),
      flags: 0,
    };
    this._retainedLayer = attachLayerDefinition(document, candidate);
    this.createdLayer = this._retainedLayer;
    changeSet.addResource('LAYER', this.createdLayer.name);
    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);
    if (this.createdLayer) {
      detachLayerDefinition(document, this.createdLayer);
      changeSet.addResource('LAYER', this.createdLayer.name);
      this.createdLayer = null;
    }
    this.executed = false;
    return changeSet;
  }
}
