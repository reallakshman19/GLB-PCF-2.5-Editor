/**
 * js/ui/cad/cad-selection-helpers.js
 *
 * Pure DXF entity selection helpers (Select All Visible & Select Similar) respecting
 * layer on/off/freeze visibility via resolveEntityStyle.
 */

import { resolveEntityStyle } from '../../../formats/dxf/render/dxf-style-resolver.js';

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
