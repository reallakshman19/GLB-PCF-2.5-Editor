/**
 * js/ui/cad/cad-layer-closure.js
 *
 * Shared pure helpers for listing explicit + implicit DXF layers and
 * materializing implicit document layers atomically when an edit runs.
 * Preserves byte-identical untouched DXF Save while preventing dangling-layer
 * failures on legacy R12/tableless DXFs across all editing commands.
 */

import { CompositeCadCommand, CreateLayerCommand } from '../../../core/commands/cad/index.js';

export function isKnownImplicitLayer(doc, layerId) {
  const name = String(layerId || '').trim();
  if (!doc || !name || name === '0') return false;
  if (doc.getLayer?.(name)) return false;
  const key = name.toUpperCase();
  if (doc.layerEntityIndex?.get?.(key)?.size > 0) return true;
  for (const ent of doc.entities || []) {
    if (!ent?.state?.deleted && String(ent.layerId || '').trim().toUpperCase() === key) return true;
  }
  return false;
}

export function hasDocumentLayerOrImplicit(doc, layerId) {
  const name = String(layerId || '').trim();
  if (!doc || !name) return false;
  return name === '0' || Boolean(doc.getLayer?.(name)) || isKnownImplicitLayer(doc, name);
}

function scanCommandLayers(doc, command, out, seen, planned) {
  if (!command || typeof command !== 'object') return;
  if (command instanceof CreateLayerCommand || command.name === 'CREATE_LAYER') {
    const createdName = String(command.layerName || command.layer?.name || command.layerParams?.name || '').trim().toUpperCase();
    if (createdName) planned.add(createdName);
    return;
  }
  if (Array.isArray(command.commands)) {
    for (const sub of command.commands) scanCommandLayers(doc, sub, out, seen, planned);
    return;
  }

  const addIfImplicit = (rawLayer) => {
    const name = String(rawLayer || '').trim();
    const key = name.toUpperCase();
    if (!name || seen.has(key) || planned.has(key)) return;
    if (isKnownImplicitLayer(doc, name)) {
      seen.add(key);
      out.push(name);
    }
  };

  if (command.entity?.layerId) addIfImplicit(command.entity.layerId);
  if (command.targetLayer) addIfImplicit(command.targetLayer);

  const idArrays = [command.entityIds, command.sourceEntityIds, command.targetEntityIds, command.cuttingEdgeIds, command.boundaryEdgeIds, command.leftIds, command.rightIds];
  const singleIds = [command.entityId, command.entity1Id, command.entity2Id, command.sourceEntityId, command.headerId, command.branchId];
  const refs = [];
  for (const arr of idArrays) if (Array.isArray(arr)) refs.push(...arr);
  for (const sid of singleIds) if (sid) refs.push(sid);

  for (const id of refs) {
    const ent = doc.getEntity?.(id);
    if (!ent) continue;
    addIfImplicit(ent.layerId);
    if (String(ent.type).toUpperCase() === 'INSERT' && ent.attributes?.blockName) {
      const blk = doc.getBlock?.(ent.attributes.blockName);
      for (const child of blk?.entities || []) addIfImplicit(child?.layerId);
    }
  }
}

export function collectImplicitCommandLayers(doc, command, activeLayer = '0') {
  if (!doc || !command) return [];
  const out = [];
  const seen = new Set();
  const planned = new Set();
  scanCommandLayers(doc, command, out, seen, planned);
  const active = String(activeLayer || '').trim();
  const activeKey = active.toUpperCase();
  if (active && !seen.has(activeKey) && !planned.has(activeKey) && isKnownImplicitLayer(doc, active)) {
    seen.add(activeKey);
    out.push(active);
  }
  return out;
}

export function wrapWithImplicitLayerClosure(doc, command, activeLayer = '0') {
  const missing = collectImplicitCommandLayers(doc, command, activeLayer);
  if (!missing.length) return command;
  return new CompositeCadCommand(
    [...missing.map((name) => new CreateLayerCommand({ name })), command],
    command.name || 'CAD_COMMAND',
    command.description || 'Execute command with implicit layer closure',
  );
}

export function collectDocumentLayerEntries(doc) {
  if (!doc) return [];
  const byKey = new Map();
  const explicit = doc.getAllLayers ? doc.getAllLayers() : [...(doc.tables?.layers?.values?.() || [])];
  for (const layer of explicit) {
    if (!layer?.name) continue;
    byKey.set(String(layer.name).trim().toUpperCase(), layer);
  }
  const addImplicitName = (raw) => {
    const name = String(raw || '').trim();
    if (!name) return;
    const key = name.toUpperCase();
    if (!byKey.has(key)) {
      byKey.set(key, {
        name,
        colorIndex: 7,
        trueColor: null,
        off: false,
        frozen: false,
        locked: false,
        implicit: true,
        isVisible: () => true,
      });
    }
  };
  for (const ent of doc.entities || []) {
    if (!ent?.state?.deleted) addImplicitName(ent.layerId || '0');
  }
  return Array.from(byKey.values());
}
