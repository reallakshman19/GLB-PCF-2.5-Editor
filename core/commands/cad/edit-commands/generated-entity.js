import { validateNativeEntity } from '../../../../formats/dxf/writer/dxf-record-writer.js';
import { DxfTableRecord } from '../../../../formats/dxf/model/dxf-table.js';

/** Generated resources belong to the source transaction, never to serialization. */
export function addGenerated(document, entity) {
  if (!entity.handle) {
    entity.id = document.id + ':committed:' + document.handles.handseed;
    entity.handle = document.handles.allocate();
  }
  entity.documentId = document.id;
  validateNativeEntity(entity, document);
  document.addEntity(entity);
}

/**
 * Registers a generated DxfBlock, allocates committed handles for the block, ENDBLK,
 * BLOCK_RECORD, and sub-entities, and validates all nested records before attaching.
 */
export function attachBlockDefinition(document, block) {
  if (!document || !block?.name) return null;
  if (!block.handle) block.handle = document.handles.allocate();
  if (!block.endBlkHandle) block.endBlkHandle = document.handles.allocate();

  for (const ent of block.entities || []) {
    if (!ent || ent.state?.deleted) continue;
    if (!ent.handle) {
      ent.id = document.id + ':committed:' + document.handles.handseed;
      ent.handle = document.handles.allocate();
    }
    ent.documentId = document.id;
    ent.state = ent.state || {};
    ent.state.generated = true;
    validateNativeEntity(ent, document);
  }

  document.addBlock(block);

  const brTable = document.tables?.blockRecords;
  if (brTable && !brTable.hasRecord(block.name)) {
    const rec = new DxfTableRecord(block.name, {
      handle: block._blockRecordHandle || document.handles.allocate(),
      ownerHandle: brTable.handle || null,
    });
    brTable.addRecord(block.name, rec);
    block._blockRecordHandle = rec.handle;
    block._addedBlockRecord = rec;
  }
  return block;
}

/**
 * Cleanly detaches a command-created DxfBlock and its BLOCK_RECORD entry during Undo.
 */
export function detachBlockDefinition(document, block) {
  if (!document || !block) return;
  const key = String(block.name || '').trim().toUpperCase();
  if (key) document.blocks?.delete?.(key);

  const bIdx = document.blockRecords?.indexOf?.(block) ?? -1;
  if (bIdx >= 0) document.blockRecords.splice(bIdx, 1);

  for (const ent of block.entities || []) {
    if (ent?.id) document.entityIndex?.delete?.(ent.id);
  }

  const brTable = document.tables?.blockRecords;
  if (block._addedBlockRecord && brTable) {
    brTable.records?.delete?.(key);
    const rIdx = brTable.orderedRecords?.indexOf?.(block._addedBlockRecord) ?? -1;
    if (rIdx >= 0) brTable.orderedRecords.splice(rIdx, 1);
    block._addedBlockRecord = null;
  }
}
