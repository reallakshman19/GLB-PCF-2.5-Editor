/**
 * js/ui/cad/cad-text-edit-helper.js
 *
 * Inline editing helper for placed MTEXT and TEXT entities via double-click or context menu.
 */

import { EditTextCommand } from '../../../core/commands/cad/entity-modify-commands.js';
import { CadInlineTextPrompt } from './cad-inline-text-prompt.js';
import { applySelectionOp } from './cad-selection-helpers.js';
import { pickCadEntityAtEvent } from '../../renderer/cad-entity-pick.js';

const EDITABLE_TEXT_TYPES = new Set(['MTEXT', 'TEXT']);

function resolveEntityWorldAnchor(entity, session) {
  const ins = entity?.geometry?.insertionPoint || entity?.geometry?.position;
  if (ins && Number.isFinite(ins.x)) return { x: ins.x, y: ins.y || 0, z: ins.z || 0 };
  const bounds = session?.spatialIndex?.getEntityBounds?.(entity?.id);
  if (bounds?.valid && bounds.center) return bounds.center;
  return { x: 0, y: 0, z: 0 };
}

export function openInlineTextEditForEntity(coord, entity, { screenX = null, screenY = null } = {}) {
  const container = coord?._ctx?.container || coord?.container;
  const renderer = coord?._ctx?.renderer;
  const session = coord?.session;
  if (!container || !session?.hasDocument?.() || !entity || entity.state?.deleted) return false;
  if (!EDITABLE_TEXT_TYPES.has(String(entity.type || '').toUpperCase())) return false;

  if (!coord._textEditPrompt) coord._textEditPrompt = new CadInlineTextPrompt({ container });
  const worldPt = resolveEntityWorldAnchor(entity, session);
  const rect = container.getBoundingClientRect?.() || { left: 0, top: 0, width: 800, height: 600 };

  let sx = screenX;
  let sy = screenY;
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) {
    const ndc = renderer?.projectWorldToNdc?.(worldPt.x, worldPt.y, worldPt.z || 0);
    sx = ndc ? ((ndc.x + 1) * 0.5) * rect.width + 8 : 120;
    sy = ndc ? ((1 - ndc.y) * 0.5) * rect.height + 8 : 120;
  }

  coord._ctx?.setViewerStatus?.(`Editing ${entity.type} text (Enter to apply, Esc to cancel)`, 'active');
  coord._textEditPrompt.open({
    screenX: sx,
    screenY: sy,
    worldPt,
    renderer,
    initialText: entity.attributes?.text || '',
    multiline: entity.type === 'MTEXT',
    title: `Edit ${entity.type}`,
    onCommit: (nextText) => {
      try {
        const res = session.executeCommand(new EditTextCommand(entity.id, { text: nextText }));
        renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
        const updated = session.getEntity(entity.id);
        applySelectionOp(coord, updated && !updated.state?.deleted ? [updated] : [], `${entity.type} text updated`);
        coord._syncDirtyIndicator?.();
      } catch (err) {
        coord._ctx?.setViewerStatus?.(`Edit text error: ${err?.message || err}`, 'error');
      }
    },
    onCancel: () => {
      coord._ctx?.setViewerStatus?.('Text edit cancelled', 'idle');
    },
  });
  return true;
}

export function installCadTextDblClickEditor({ container = null, coordinator = null, renderer = null } = {}) {
  if (!container || !coordinator || typeof container.addEventListener !== 'function') return () => {};
  const onDblClick = (ev) => {
    if (!coordinator.hasDocument?.() || coordinator.isAnyToolActive?.()) return;
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar, .cad-inline-text-prompt, .cad-context-menu')) return;
    const entity = pickCadEntityAtEvent({
      ev,
      container,
      renderer,
      cadSession: coordinator.session,
      hoverController: coordinator.hoverController,
      useHover: false,
    });
    if (!entity || !EDITABLE_TEXT_TYPES.has(String(entity.type || '').toUpperCase())) return;
    ev.preventDefault?.();
    ev.stopPropagation?.();
    applySelectionOp(coordinator, [entity], `Editing ${entity.type}`);
    const rect = container.getBoundingClientRect();
    openInlineTextEditForEntity(coordinator, entity, {
      screenX: ev.clientX - rect.left + 8,
      screenY: ev.clientY - rect.top + 8,
    });
  };
  container.addEventListener('dblclick', onDblClick);
  return () => {
    container.removeEventListener('dblclick', onDblClick);
    coordinator._textEditPrompt?.close?.();
    coordinator._textEditPrompt = null;
  };
}
