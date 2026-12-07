export function installHudKeyboard(root, handlers = {}) {
  const onKeyDown = (ev) => {
    if (ev.defaultPrevented) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

    const target = ev.target;
    const isTypingTarget = Boolean(
      target && (/input|textarea|select/i.test(target.tagName || '') || target.isContentEditable)
    );

    if (isTypingTarget && (ev.key !== 'Escape' || (root?.contains && !root.contains(target)))) return;

    const k = String(ev.key || '').toLowerCase();
    if (k === 'escape') {
      if (handlers.isCadActive?.() && root?.contains && !root.contains(target) && target?.closest?.('.cad-inline-text-prompt, .cad-context-menu, .masterdb-modal, .hifi-layer-panel')) {
        return;
      }
      ev.preventDefault();
      handlers.cancel?.();
      return;
    }

    if (handlers.isCadActive?.()) return;

    if (k === 'l') { ev.preventDefault(); handlers.line?.(); return; }
    if (k === 'v') { ev.preventDefault(); handlers.insert?.('VALVE'); return; }
    if (k === 'f') { ev.preventDefault(); handlers.insert?.('FLANGE'); return; }
    if (k === 'e') { ev.preventDefault(); handlers.insert?.('ELBOW'); return; }
    if (k === 't') { ev.preventDefault(); handlers.insert?.('TEE'); return; }
    if (k === 's') { ev.preventDefault(); handlers.insert?.('SUPPORT'); return; }
    if (k === 'r') { ev.preventDefault(); handlers.insert?.('REDUCER'); return; }
    if (k === 'x' || k === 'y' || k === 'z') { ev.preventDefault(); handlers.axis?.(k.toUpperCase()); return; }
    if (k === '+' || k === '=') { ev.preventDefault(); handlers.sign?.(1); return; }
    if (k === '-') { ev.preventDefault(); handlers.sign?.(-1); return; }
    if (k === 'enter') { ev.preventDefault(); handlers.commit?.(); }
  };

  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
