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

import {matchesSourceAuthority} from '../../../geometry/ocr-reconstruct/source-authority.js';
import {matchesOcrProposal} from '../../../geometry/ocr-reconstruct/proposal-authority.js';
import {preserveNativeSource} from '../../../geometry/ocr-reconstruct/native-source-policy.js';
import {retainNativeStrokeAppearance} from '../../../../formats/dxf/model/native-linetype.js';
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
    // Redo replays the accepted transaction only. Keep the pre-existing
    // protection against replay onto locked/frozen or missing live roots.
    if(!this.createdSpecs.length&&this.appliedSourceIds.length){
      const roots=new Set(document.entities);
      for(const id of this.appliedSourceIds){const e=document.entityIndex.get(id),layer=e&&document.getLayer(e.layerId);if(!e||!roots.has(e)||e.state.deleted||layer?.locked||layer?.frozen)throw Error('Redo source unavailable or protected');}
    }
    return true;
  }

  execute(document,checkpoint=null) {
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
    const claims=new Map();
    for(const s of this.createdSpecs)for(const id of s?.sourceIds||[])claims.set(id,(claims.get(id)||0)+1);
    const stale=new Set(),duplicate=new Set(),unverified=new Set(),appearance=new Set();
    const representable=[];
    for(const s of this.createdSpecs){
      if(!s?.type||!Array.isArray(s.sourceIds)||!s.sourceIds.length)continue;
      if(s.sourceIds.some(id=>claims.get(id)!==1)){for(const id of s.sourceIds)duplicate.add(id);continue;}
      if(s.sourceIds.some(id=>referenced.has(id)))continue;
      if(s.sourceIds.some(id=>{const e=document.entityIndex.get(id);return e&&retainNativeStrokeAppearance(e,document);})) {
        for(const id of s.sourceIds)appearance.add(id);continue;
      }
      const current=s.sourceIds.every((id,i)=>{
        const e=document.entityIndex.get(id),layer=e&&document.getLayer(e.layerId);
        return requested.has(id)&&posMap.has(id)&&e&&!e.state.deleted&&!layer?.locked&&!layer?.frozen&&!preserveNativeSource(e)&&matchesSourceAuthority(s,i,e);
      });
      if(!current){for(const id of s.sourceIds)stale.add(id);continue;}
      // The current source snapshot is necessary but not sufficient: the
      // proposed output must still be the exact analyzer/worker result.
      const source=document.entityIndex.get(s.sourceIds[0]);
      if(!matchesOcrProposal(s)||(source.layerId!=='0'&&!document.getLayer(source.layerId))||(source.ownerHandle&&!document.handles.has(source.ownerHandle))){
        for(const id of s.sourceIds)unverified.add(id);continue;
      }
      const next=nativeOcrSpec(s,document.source?.acadVersion);
      // Materialize from the live authoritative source metadata, not from a
      // caller-supplied target layer or owner. Version adaptation is shared.
      if(next)representable.push({type:next.type,sourceIds:next.sourceIds,geometry:next.geometry,attributes:next.attributes,layerId:source.layerId,space:source.space,layoutId:source.layoutId,ownerHandle:source.ownerHandle,style:source.style});
    }
    this.retainedStaleCount=stale.size;this.retainedDuplicateCount=duplicate.size;this.retainedUnverifiedCount=unverified.size;this.retainedAppearanceCount=appearance.size;
    if(stale.size)changeSet.addDiagnostic({code:'OCR_SOURCE_CHANGED_RETAINED',severity:'warning',count:stale.size});
    if(duplicate.size)changeSet.addDiagnostic({code:'OCR_DUPLICATE_CLAIMS_RETAINED',severity:'warning',count:duplicate.size});
    if(unverified.size)changeSet.addDiagnostic({code:'OCR_OUTPUT_AUTHORITY_RETAINED',severity:'warning',count:unverified.size});
    if(appearance.size)changeSet.addDiagnostic({code:'OCR_STROKE_APPEARANCE_RETAINED',severity:'warning',count:appearance.size});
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

    if(this.replaceMode==='replace'){
      // Reuse the rollback before image as the private history before image.
      // Direct execution without a history checkpoint still snapshots once.
      const records=this.appliedSourceIds.map(id=>{const entity=document.entityIndex.get(id);return {entity,index:posMap.get(id),snapshot:checkpoint?.images.get(entity)??snapshotEntityState(entity)};});
      const removed=document.removeEntities(this.appliedSourceIds);
      this.removedRecords=records;
      for(const r of removed)changeSet.addDeleted(r.entity,r.index);
    }
    for (const id of this.replaceMode==='archive-layer'?this.appliedSourceIds:[]) {
      const entity = document.getEntity(id);
      if (!entity || entity.state?.deleted) continue;
      const before = checkpoint?.images.get(entity)??snapshotEntityState(entity);

      if (this.replaceMode === 'archive-layer') {
        document.moveEntityToLayer(entity, this.archiveLayerName);
        entity.markModified();
        this.archivedRecords.push({ id: entity.id, before });
        changeSet.addModified(entity.id, entity);
      }
    }

    for (const spec of specs) {
      if (!spec || !spec.type) continue;
      const entity = new DxfEntity({
        type: spec.type,
        layerId: spec.layerId,
        space: spec.space === 'paper' ? 'paper' : 'model',
        layoutId: spec.layoutId || null,
        ownerHandle: spec.ownerHandle,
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

  transactionSourceIds(document){return document?this.sourceEntityIds.filter(id=>document.entityIndex.has(id)):this.sourceEntityIds;}
  transactionEntityIds(document){return this.createdEntities.filter(e=>!document||document.entityIndex.has(e.id)).map(e=>e.id);}
  // History replays committed native records, never the transient fitting plan.
  releaseCommittedInputs(){this.createdSpecs=[];}
  undo(document) {
    const changeSet = new ChangeSet(`UNDO_${this.name}`);

    for(const res of document.removeEntities(this.createdEntities.map(e=>e.id)))changeSet.addDeleted(res.entity,res.index);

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
      for(const rec of this.removedRecords)restoreEntityState(rec.entity,rec.snapshot);
      document.restoreOrderedEntities(this.removedRecords);
      for(const rec of this.removedRecords)changeSet.addAdded(rec.entity);
    }

    this.executed = false;
    return changeSet;
  }
}
