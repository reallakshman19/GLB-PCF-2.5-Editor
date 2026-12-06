/**
 * js/ui/cad/cad-inline-text-prompt.js
 *
 * Inline floating text entry popover for CAD MTEXT and LEADER annotations,
 * avoiding silent default-text stamping or browser prompt() dialogs.
 */

export class CadInlineTextPrompt {
  constructor({ container = null } = {}) {
    this.container = container;
    this.el = null;
    this._onKeyDown = null;
  }

  isOpen() {
    return Boolean(this.el);
  }

  close() {
    if (this._onKeyDown && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown, true);
      this._onKeyDown = null;
    }
    if (this.el) {
      this.el.remove();
      this.el = null;
    }
  }

  open({
    screenX = 80,
    screenY = 80,
    initialText = '',
    multiline = false,
    title = 'Enter Annotation Text',
    onCommit = null,
    onCancel = null,
  } = {}) {
    if (!this.container || typeof document === 'undefined') return null;
    this.close();

    const box = document.createElement('div');
    box.className = 'cad-inline-text-prompt';
    Object.assign(box.style, {
      position: 'absolute',
      right: 'auto',
      bottom: 'auto',
      height: 'auto',
      zIndex: '75',
      width: '240px',
      padding: '8px',
      borderRadius: '6px',
      border: '1px solid rgba(56, 189, 248, 0.55)',
      background: 'var(--bg-1, #141720)',
      color: 'var(--text-primary, #e8eaf0)',
      boxShadow: '0 10px 24px rgba(0, 0, 0, 0.42)',
      fontFamily: "var(--font-code, 'JetBrains Mono', monospace)",
      fontSize: '11px',
    });

    const stop = (e) => e.stopPropagation();
    box.addEventListener('pointerdown', stop);
    box.addEventListener('click', stop);

    const header = document.createElement('div');
    header.textContent = title;
    Object.assign(header.style, {
      fontSize: '10px',
      fontWeight: '700',
      color: '#38bdf8',
      marginBottom: '6px',
      textTransform: 'uppercase',
    });

    const input = document.createElement(multiline ? 'textarea' : 'input');
    if (!multiline) input.type = 'text';
    input.value = String(initialText || '');
    input.placeholder = 'Type annotation text...';
    Object.assign(input.style, {
      width: '100%',
      boxSizing: 'border-box',
      padding: '5px 7px',
      borderRadius: '4px',
      border: '1px solid var(--steel, #3a4255)',
      background: 'var(--bg-0, #0d0f12)',
      color: 'var(--text-primary, #e8eaf0)',
      fontFamily: 'inherit',
      fontSize: '11px',
      outline: 'none',
      ...(multiline ? { minHeight: '54px', resize: 'vertical' } : {}),
    });

    const row = document.createElement('div');
    Object.assign(row.style, {
      display: 'flex',
      justifyContent: 'flex-end',
      gap: '6px',
      marginTop: '6px',
    });

    const mkBtn = (label, primary) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      Object.assign(b.style, {
        padding: '3px 9px',
        borderRadius: '4px',
        fontSize: '10px',
        fontFamily: 'inherit',
        cursor: 'pointer',
        border: primary ? '1px solid #0284c7' : '1px solid var(--steel, #3a4255)',
        background: primary ? '#0284c7' : 'var(--bg-2, #1c2030)',
        color: '#f8fafc',
      });
      return b;
    };

    const btnCancel = mkBtn('Cancel (Esc)', false);
    const btnOk = mkBtn('Apply (Enter)', true);
    const submit = () => {
      const val = String(input.value || '').trim();
      this.close();
      if (val) onCommit?.(val);
      else onCancel?.();
    };
    const cancel = () => {
      this.close();
      onCancel?.();
    };

    btnCancel.onclick = cancel;
    btnOk.onclick = submit;
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') {
        ev.preventDefault();
        cancel();
      } else if (ev.key === 'Enter' && (!multiline || !ev.shiftKey)) {
        ev.preventDefault();
        submit();
      }
    });

    row.append(btnCancel, btnOk);
    box.append(header, input, row);

    const rect = this.container.getBoundingClientRect();
    box.style.left = `${Math.min(Math.max(8, screenX), Math.max(8, rect.width - 252))}px`;
    box.style.top = `${Math.min(Math.max(8, screenY), Math.max(8, rect.height - 135))}px`;
    this.container.appendChild(box);
    this.el = box;
    input.focus();
    input.select?.();
    return box;
  }
}
