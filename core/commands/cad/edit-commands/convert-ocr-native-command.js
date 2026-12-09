/**
 * core/commands/cad/edit-commands/convert-ocr-native-command.js
 *
 * Transactional reversible CadCommand converting fragmented OCR/vector LINEs
 * into native DXF entities (CIRCLE, ELLIPSE, ARC, LWPOLYLINE, LINE, MTEXT).
 * Supports both 'replace' mode (delete source fragments) and 'archive-layer'
 * mode (move source fragments to a frozen/off _OCR_RAW backup layer).
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 */

import {reconcileNativeIncidence} from '../../../geometry/ocr-reconstruct/document-topology-context.js';
import {resolveOcrArchiveName} from '../../../geometry/ocr-reconstruct/archive-layer-resource.js';
import {nativeOcrSpec} from '../../../geometry/ocr-reconstruct/native-version.js';
import {collectNativeInboundHandles,hasNativeInboundReference} from '../../../../formats/dxf/model/native-reference-index.js';
import { CadCommand } from '../cad-command.js';
import { ChangeSet, snapshotEntityState, restoreEntityState, cloneNativeValue } from '../change-set.js';
import { DxfEntity } from '../../../../formats/dxf/model/dxf-entity.js';
import { addGenerated, attachLayerDefinition, detachLayerDefinition } from './generated-entity.js';

export class ConvertOcrToNativeCommand extends CadCommand {
  constructor({
    sourceEntityIds = [],
    createdSpecs = [],
    replaceMode = 'replace',
    archiveLayerName = '_OCR_RAW',
  } = {}) {
    super({
      name: 'OCR_CONVERT',
      description: `Convert ${sourceEntityIds.length} fragmented entities into ${createdSpecs.length} native DXF entities`,
    });
    this.sourceEntityIds = Array.isArray(sourceEntityIds) ? [...sourceEntityIds] : [];
    this.createdSpecs = Array.isArray(createdSpecs) ? createdSpecs : [];
    this.replaceMode = replaceMode === 'archive-layer' ? 'archive-layer' : 'replace';
    this.archiveLayerName = String(archiveLayerName || '_OCR_RAW').trim() || '_OCR_RAW';

    this.requestedArchiveLayerName=this.archiveLayerName;
    this.removedRecords = [];
    this.archivedRecords = [];
    this.createdEntities = [];
    this.createdLayer = null;
    this.appliedSourceIds=[];this.retainedReferencedIds=[];
  }

  validateOperands(document) {
    if (!document || document.readOnly) throw new Error('Editable document required');
    if (this.replaceMode === 'archive-layer') {
      const existing = document.getLayer(this.archiveLayerName);
      if (existing && (existing.locked || existing.frozen)) return true;
    }
    return true;
  }

  execute(document) {
    this.validate(document);
    const changeSet = new ChangeSet(this.name);
    this.removedRecords = [];
    this.archivedRecords = [];
    this.createdEntities = [];
    this.createdLayer = null;

    const posMap = new Map(document.entities.map((e, i) => [e.id, i]));
    // Recheck at the mutation boundary, including callers with a stale plan or
    // direct command construction. Preserve the entire affected replacement
    // rather than deleting a subset and leaving unaccounted geometry.
    const inbound=collectNativeInboundHandles(document);
    const requested=new Set(this.sourceEntityIds),referenced=new Set();
    for(const id of requested){const e=document.entityIndex.get(id);if(e&&hasNativeInboundReference(e,inbound))referenced.add(id);}
    this.retainedReferencedIds=[...referenced];
    const representable=this.createdSpecs.filter(s=>s?.type&&s.sourceIds?.length&&s.sourceIds.every(id=>requested.has(id)&&posMap.has(id)&&!referenced.has(id))).map(s=>nativeOcrSpec(s,document.source?.acadVersion)).filter(Boolean);
    const reconciliation=reconcileNativeIncidence(representable,document.entities);
    const specs=reconciliation.specs;this.retainedBoundaryCount=reconciliation.retained;
    if(reconciliation.retained)changeSet.addDiagnostic({code:"OCR_BOUNDARY_RETAINED",severity:"warning",count:reconciliation.retained});
    const accepted=new Set(specs.flatMap(s=>s.sourceIds));
    this.appliedSourceIds=[...requested].filter(id=>accepted.has(id));

    if (this.replaceMode === 'archive-layer' && this.appliedSourceIds.length > 0) {
      this.archiveLayerName=resolveOcrArchiveName(document,this.requestedArchiveLayerName);
      {
        this.createdLayer = attachLayerDefinition(document, {
          name: this.archiveLayerName,
          colorIndex: 8,
          frozen: true,
          locked: true,
          off: true,
          flags: 5,
        });
        changeSet.addResource('layer', this.archiveLayerName);
      }
    }

    for (const id of this.appliedSourceIds) {
      const entity = document.getEntity(id);
      if (!entity || entity.state?.deleted) continue;
      const before = snapshotEntityState(entity);

      if (this.replaceMode === 'archive-layer') {
        document.moveEntityToLayer(entity, this.archiveLayerName);
        entity.markModified();
        const after = snapshotEntityState(entity);
        this.archivedRecords.push({ id: entity.id, before });
        changeSet.addModified(entity.id, entity, before, after);
      } else {
        const res = document.removeEntity(entity);
        if (res) {
          this.removedRecords.push({ entity: res.entity, index: posMap.get(entity.id), snapshot: before });
          changeSet.addDeleted(res.entity, res.index);
        }
      }
    }

    for (const spec of specs) {
      if (!spec || !spec.type) continue;
      const layerName = String(spec.layerId || '0');
      const targetLayer = (layerName !== '0' && !document.getLayer(layerName)) ? '0' : layerName;
      const validOwner = (spec.ownerHandle && document.handles?.has?.(spec.ownerHandle)) ? spec.ownerHandle : null;

      const entity = new DxfEntity({
        type: spec.type,
        layerId: targetLayer,
        space: spec.space === 'paper' ? 'paper' : 'model',
        layoutId: spec.layoutId || null,
        ownerHandle: validOwner,
        style: spec.style ? cloneNativeValue(spec.style) : undefined,
        geometry: cloneNativeValue(spec.geometry || {}),
        attributes: cloneNativeValue(spec.attributes || {}),
        state: { modified: true, generated: true },
      });

      addGenerated(document, entity);
      this.createdEntities.push(entity);
      changeSet.addAdded(entity);
    }

    this.executed = true;
    return changeSet;
  }

  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);

    for (const created of this.createdEntities) {
      const res = document.removeEntity(created.id);
      if (res && res.entity) changeSet.addDeleted(res.entity, res.index);
    }

    if (this.replaceMode === 'archive-layer') {
      for (const rec of this.archivedRecords) {
        const entity = document.getEntity(rec.id);
        if (!entity) continue;
        const current = snapshotEntityState(entity);
        restoreEntityState(entity, rec.before, document);
        changeSet.addModified(entity.id, entity, current, rec.before);
      }
      if (this.createdLayer) {
        detachLayerDefinition(document, this.createdLayer);
        this.createdLayer = null;
        changeSet.addResource('layer', this.archiveLayerName);
      }
    } else {
      this.removedRecords.sort((a, b) => a.index - b.index);
      for (const rec of this.removedRecords) {
        restoreEntityState(rec.entity, rec.snapshot, document);
        document.addEntity(rec.entity, rec.index);
        changeSet.addAdded(rec.entity);
      }
    }

    this.executed = false;
    return changeSet;
  }
}
