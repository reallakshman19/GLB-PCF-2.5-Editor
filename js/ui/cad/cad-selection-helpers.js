/**
 * js/ui/cad/cad-selection-helpers.js
 *
 * Pure DXF entity selection helpers (Select All Visible & Select Similar) respecting
 * layer on/off/freeze visibility via resolveEntityStyle.
 */

import { resolveEntityStyle } from '../../../formats/dxf/render/dxf-style-resolver.js';
import { CopyEntitiesCommand } from '../../../core/commands/cad/index.js';

export function collectVisibleEntities(document) {
  if (!document?.entities) return [];
  return document.entities.filter(
    (e) => e && !e.state?.deleted && resolveEntityStyle(e, document).visible !== false,
  );
}

export function collectSimilarEntities(document, seedEntity) {
  if (!document?.entities || !seedEntity || seedEntity.state?.deleted) return [];
  const seedType = String(seedEntity.type || '').toUpperCase();
  const seedLayer = String(seedEntity.layerId || '0');
  return document.entities.filter((e) => (
    e && !e.state?.deleted
    && String(e.type || '').toUpperCase() === seedType
    && String(e.layerId || '0') === seedLayer
    && resolveEntityStyle(e, document).visible !== false
  ));
}

export function zoomToSelectionOp(coord) {
  const ids = coord?.session?.selectionManager?.getIds?.() || [];
  const index = coord?.session?.spatialIndex;
  const THREE = coord?._ctx?.renderer?.getThree?.();
  if (!ids.length || !index || !THREE?.Box3) return false;
  const box = new THREE.Box3();
  let added = 0;
  for (const id of ids) {
    const b = index.getEntityBounds?.(id);
    if (!b?.valid) continue;
    box.expandByPoint(new THREE.Vector3(b.min.x, b.min.y, b.min.z ?? 0));
    box.expandByPoint(new THREE.Vector3(b.max.x, b.max.y, b.max.z ?? 0));
    added++;
  }
  if (!added || box.isEmpty()) return false;
  coord._ctx.renderer.fitBox(box, 0.12, { preserveOrientation: true });
  coord._ctx.setViewerStatus?.(`Zoomed to ${added} selected entity(s)`, 'ok');
  return true;
}

export function applySelectionOp(coord, entities, label) {
  const ids = (entities || []).map((e) => e.id);
  const previous=JSON.stringify([...(coord.session.selectionManager?.getIds?.()||[])].sort());
  coord.session.selectionManager?.select?.(ids);
  if(previous!==JSON.stringify([...ids].sort()))coord.ocrConvertController?.onSelectionChanged?.();
  coord.gripController?.setSelectedEntities?.(entities, coord.session.document);
  coord._ctx?.renderer?.highlightEntityIds?.(ids);
  coord.inspectorController?.renderSelection?.(entities);
  coord._ctx?.setViewerStatus?.(label, ids.length ? 'ok' : 'idle');
  coord._ctx?.syncCadHud?.();
  return entities;
}

export function copySelectionOp(coord) {
  if (!coord?.hasDocument?.()) return false;
  const ids = (coord.session.selectionManager?.getIds() || []).filter((id) => coord.session.getEntity(id));
  if (!ids.length) {
    coord._ctx?.setViewerStatus?.('Select entities before copying (Ctrl+C)', 'idle');
    return false;
  }
  coord._clipboardCutSnapshots = [];
  coord._clipboardIds = [...ids];
  coord._pasteCount = 0;
  coord._ctx?.setViewerStatus?.(`Copied ${ids.length} entity(s) to clipboard`, 'ok');
  return true;
}

export function pasteClipboardOp(coord, pasteCutFn) {
  if (coord._clipboardCutSnapshots?.length) return pasteCutFn(coord);
  if (!coord.hasDocument() || !coord._clipboardIds.length) return false;
  const validIds = coord._clipboardIds.filter((id) => {
    const e = coord.session.getEntity(id);
    return e && !e.state?.deleted;
  });
  if (!validIds.length) return false;
  const offset = (++coord._pasteCount) * 250;
  const cmd = new CopyEntitiesCommand(validIds, offset, offset);
  const res = coord.session.executeCommand(cmd);
  coord._ctx?.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
  const clones = cmd.createdEntities || [];
  if (clones.length) applySelectionOp(coord, clones, `Pasted ${clones.length} entity(s)`);
  else coord._ctx?.setViewerStatus?.('Nothing pasted', 'idle');
  return clones;
}

export function selectAllVisibleOp(coord) {
  if (!coord.hasDocument()) return [];
  const visible = collectVisibleEntities(coord.session.document);
  return applySelectionOp(coord, visible, `Selected ${visible.length} visible entity(s)`);
}

export function selectSimilarOp(coord, seedEntity = null, collectFn = collectSimilarEntities) {
  if (!coord.hasDocument()) return [];
  const doc = coord.session.document;
  let seed = seedEntity;
  if (!seed) {
    const firstId = coord.session.selectionManager?.getIds?.()?.[0];
    seed = firstId ? coord.session.getEntity(firstId) : null;
  }
  if (!seed || seed.state?.deleted) {
    coord._ctx?.setViewerStatus?.('SELECTSIMILAR: Select or click a source entity first', 'idle');
    return [];
  }
  const matched = collectFn(doc, seed);
  return applySelectionOp(coord, matched, `SELECTSIMILAR: ${matched.length} ${String(seed.type || '').toUpperCase()} on layer '${String(seed.layerId || '0')}'`);
}
