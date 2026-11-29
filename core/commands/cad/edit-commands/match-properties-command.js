/**
 * core/commands/cad/edit-commands/match-properties-command.js
 *
 * Pure ES module (no DOM, Three.js, or CEG imports).
 * Atomically copies layer and visual DXF style properties from a source entity
 * onto one or more target entities with full snapshot Undo/Redo.
 */

import { CadCommand } from '../cad-command.js';
import { ChangeSet, snapshotEntityState, restoreEntityState } from '../change-set.js';

export function extractMatchStylePayload(sourceEntity, document = null, options = {}) {
  const srcStyle = sourceEntity?.style || {};
  const payload = {
    colorMode: srcStyle.colorMode || 'BYLAYER',
    colorIndex: Number.isInteger(srcStyle.colorIndex) ? srcStyle.colorIndex : 256,
    trueColor: srcStyle.trueColor ?? null,
    lineTypeMode: srcStyle.lineTypeMode || 'BYLAYER',
    lineType: srcStyle.lineType || 'BYLAYER',
    lineTypeScale: Number.isFinite(srcStyle.lineTypeScale) ? srcStyle.lineTypeScale : 1,
    lineWeightMode: srcStyle.lineWeightMode || 'BYLAYER',
    lineWeight: Number.isInteger(srcStyle.lineWeight) ? srcStyle.lineWeight : -1,
  };

  let targetLayer = null;
  if (!options.skipLayer && sourceEntity?.layerId) {
    const rec = document?.getLayer?.(sourceEntity.layerId);
    if (!rec || (!rec.locked && !rec.frozen)) {
      targetLayer = sourceEntity.layerId;
    }
  }
  return { layerId: targetLayer, style: payload };
}

export class MatchPropertiesCommand extends CadCommand {
  constructor(sourceEntityId, targetEntityIds, options = {}) {
    const rawTargets = Array.isArray(targetEntityIds) ? targetEntityIds : [targetEntityIds];
    const cleanTargets = [...new Set(rawTargets.filter((id) => id && id !== sourceEntityId))];
    super({
      name: 'MATCH_PROPERTIES',
      description: `Match properties from ${sourceEntityId} to ${cleanTargets.length} entity(s)`,
    });
    this.sourceEntityId = sourceEntityId;
    this.targetEntityIds = cleanTargets;
    this.entityIds = cleanTargets;
    this.options = options || {};
    this.snapshots = new Map();
    this.modifiedEntities = [];
  }

  validateOperands(document, entities) {
    const src = document?.getEntity?.(this.sourceEntityId);
    if (!src || src.state?.deleted || !document.entities.includes(src)) {
      throw new Error(`Missing source entity for MATCHPROP: ${this.sourceEntityId}`);
    }
    if (!Array.isArray(entities) || entities.length === 0) {
      throw new Error('MATCHPROP requires at least one distinct target entity');
    }
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    this.snapshots.clear();
    this.modifiedEntities = [];

    const source = document.getEntity(this.sourceEntityId);
    const { layerId, style } = extractMatchStylePayload(source, document, this.options);

    for (const id of this.entityIds) {
      const target = document.getEntity(id);
      if (!target) continue;

      const before = snapshotEntityState(target);
      this.snapshots.set(target.id, before);

      if (layerId) target.layerId = layerId;
      if (!target.style) target.style = {};
      Object.assign(target.style, style);
      target.markModified();

      const after = snapshotEntityState(target);
      changeSet.addModified(target.id, target, before, after);
      this.modifiedEntities.push(target);
    }

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);

    for (const id of this.entityIds) {
      const target = document.getEntity(id);
      const before = this.snapshots.get(target?.id);
      if (!target || !before) continue;

      const current = snapshotEntityState(target);
      restoreEntityState(target, before, document);
      changeSet.addModified(target.id, target, current, before);
    }

    this.executed = false;
    return changeSet;
  }
}
