/**
 * js/ui/cad/cad-inline-text-prompt.js
 *
 * Inline floating text entry popover for CAD MTEXT and LEADER annotations.
 * Supports isolated Font/Style/Formatting controls separated from plain editable text data,
 * Strip Formatting, and Raw DXF toggle, plus deterministic capture-phase Escape cancellation.
 */

import { splitMTextFontAndData, composeMTextWithFont } from '../../../formats/dxf/render/annotations/mtext-font-codec.js';

export class CadInlineTextPrompt {
  constructor({ container = null } = {}) {
    this.container = container;
    this.el = null;
    this._onKeyDown = null;
    this._cleanupAnchor = null;
  }

  isOpen() {
    return Boolean(this.el);
  }

  close() {
    this._cleanupAnchor?.();
    this._cleanupAnchor = null;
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
    worldPt = null,
    renderer = null,
    initialText = '',
    rawText = null,
    fontMeta = null,
    styleNames = null,
    multiline = false,
    title = 'Enter Annotation Text',
    onCommit = null,
    onCancel = null,
  } = {}) {
    if (!this.container || typeof document === 'undefined') return null;
    this.close();

    const makeEmptyEnvelope = () => ({
      wrappedBraces: false, font: null, bold: false, italic: false, underline: false,
      overline: false, strike: false, tracking: null, oblique: null, colorTag: null,
      heightTag: null, widthTag: null, alignTag: null, extras: [], tokens: [],
    });
    const hasFontControls = Boolean(fontMeta);
    const boxWidth = hasFontControls ? 316 : 240;
    let rawMode = false;
    let baseEnvelope = fontMeta ? { ...fontMeta, tokens: Array.isArray(fontMeta.tokens) ? [...fontMeta.tokens] : [] } : null;
    const fontState = fontMeta ? {
      font: fontMeta.font || '',
      styleName: fontMeta.styleName || 'STANDARD',
      bold: Boolean(fontMeta.bold),
      italic: Boolean(fontMeta.italic),
      underline: Boolean(fontMeta.underline),
      tracking: fontMeta.tracking ?? '',
      oblique: fontMeta.oblique ?? '',
      stripFormatting: false,
    } : null;

    const box = document.createElement('div');
    box.className = 'cad-inline-text-prompt';
    Object.assign(box.style, {
      position: 'absolute',
      right: 'auto',
      bottom: 'auto',
      height: 'auto',
      zIndex: '75',
      width: `${boxWidth}px`,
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

    const headerRow = document.createElement('div');
    Object.assign(headerRow.style, {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: '6px',
      gap: '6px',
    });
    const header = document.createElement('div');
    header.textContent = title;
    Object.assign(header.style, {
      fontSize: '10px',
      fontWeight: '700',
      color: '#38bdf8',
      textTransform: 'uppercase',
    });
    headerRow.appendChild(header);

    const input = document.createElement(multiline ? 'textarea' : 'input');
    if (!multiline) input.type = 'text';
    input.className = 'cad-inline-data-input';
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
      ...(multiline ? { minHeight: '58px', resize: 'vertical' } : {}),
    });

    let fontBar = null;
    if (hasFontControls && fontState) {
      fontBar = document.createElement('div');
      fontBar.className = 'cad-inline-font-bar';
      Object.assign(fontBar.style, {
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
        marginBottom: '6px',
        padding: '5px',
        borderRadius: '4px',
        background: 'rgba(15, 23, 42, 0.72)',
        border: '1px solid rgba(71, 85, 105, 0.5)',
      });

      const topBar = document.createElement('div');
      Object.assign(topBar.style, { display: 'flex', gap: '4px', alignItems: 'center' });

      const fontSel = document.createElement('select');
      fontSel.setAttribute('data-font-field', 'font');
      Object.assign(fontSel.style, {
        flex: '1 1 110px',
        minWidth: '0',
        padding: '2px 4px',
        borderRadius: '3px',
        border: '1px solid #334155',
        background: '#0d0f12',
        color: '#e2e8f0',
        fontFamily: 'inherit',
        fontSize: '10px',
      });
      const defaultFonts = [
        '', 'Arial Narrow', 'Arial', 'Calibri', 'Consolas', 'Courier New',
        'JetBrains Mono', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Verdana',
        'isocp.shx', 'romans.shx', 'simplex.shx', 'txt.shx',
      ];
      const ensureFontOption = (val) => {
        const str = String(val || '');
        if (![...fontSel.options].some((o) => o.value === str)) {
          const opt = document.createElement('option');
          opt.value = str;
          opt.textContent = str || 'Default (Style)';
          fontSel.appendChild(opt);
        }
        fontSel.value = str;
      };
      for (const fName of defaultFonts) {
        const opt = document.createElement('option');
        opt.value = fName;
        opt.textContent = fName || 'Default (Style)';
        fontSel.appendChild(opt);
      }
      ensureFontOption(fontState.font);
      fontSel.addEventListener('change', () => {
        fontState.font = fontSel.value.trim();
        fontState.stripFormatting = false;
      });

      const styleSel = document.createElement('select');
      styleSel.setAttribute('data-font-field', 'styleName');
      Object.assign(styleSel.style, {
        width: '92px',
        padding: '2px 3px',
        borderRadius: '3px',
        border: '1px solid #334155',
        background: '#0d0f12',
        color: '#e2e8f0',
        fontFamily: 'inherit',
        fontSize: '10px',
      });
      const styleOpts = Array.from(new Set(['STANDARD', fontState.styleName, ...(styleNames || [])].filter(Boolean)));
      for (const sName of styleOpts) {
        const o = document.createElement('option');
        o.value = sName;
        o.textContent = sName;
        if (sName === fontState.styleName) o.selected = true;
        styleSel.appendChild(o);
      }
      styleSel.addEventListener('change', () => { fontState.styleName = styleSel.value || 'STANDARD'; });

      topBar.append(fontSel, styleSel);

      const chipBar = document.createElement('div');
      Object.assign(chipBar.style, { display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'wrap' });

      const mkChip = (label, titleAttr, role) => {
        const c = document.createElement('button');
        c.type = 'button';
        c.textContent = label;
        c.title = titleAttr;
        c.setAttribute('data-role', role);
        Object.assign(c.style, {
          padding: '2px 6px',
          borderRadius: '3px',
          fontSize: '10px',
          fontFamily: 'inherit',
          cursor: 'pointer',
          border: '1px solid #334155',
          background: '#1e293b',
          color: '#cbd5e1',
        });
        return c;
      };

      const btnB = mkChip('B', 'Bold', 'toggle-bold');
      const btnI = mkChip('I', 'Italic', 'toggle-italic');
      const btnU = mkChip('U', 'Underline', 'toggle-underline');
      const btnStrip = mkChip('Strip', 'Remove inline DXF font & format codes', 'strip-format');
      const btnRaw = mkChip('{} Raw', 'Toggle Raw DXF format tags', 'raw-toggle');
      btnRaw.style.marginLeft = 'auto';

      const syncChipStyles = () => {
        const setOn = (el, active, accent = '#0284c7') => {
          el.style.background = active ? accent : '#1e293b';
          el.style.borderColor = active ? '#38bdf8' : '#334155';
          el.style.color = active ? '#fff' : '#cbd5e1';
        };
        setOn(btnB, fontState.bold);
        setOn(btnI, fontState.italic);
        setOn(btnU, fontState.underline);
        setOn(btnRaw, rawMode, '#7c3aed');
        btnStrip.style.opacity = fontState.stripFormatting ? '0.6' : '1';
      };

      if (multiline) {
        btnB.onclick = () => { fontState.bold = !fontState.bold; fontState.stripFormatting = false; syncChipStyles(); };
        btnI.onclick = () => { fontState.italic = !fontState.italic; fontState.stripFormatting = false; syncChipStyles(); };
        btnU.onclick = () => { fontState.underline = !fontState.underline; fontState.stripFormatting = false; syncChipStyles(); };
        btnStrip.onclick = () => {
          if (rawMode) {
            input.value = splitMTextFontAndData(input.value).data;
            rawMode = false;
          }
          baseEnvelope = makeEmptyEnvelope();
          fontState.stripFormatting = true;
          fontState.font = '';
          fontState.bold = false;
          fontState.italic = false;
          fontState.underline = false;
          fontState.tracking = '';
          fontState.oblique = '';
          ensureFontOption('');
          syncChipStyles();
        };
        btnRaw.onclick = () => {
          if (!rawMode) {
            const composed = composeMTextWithFont(baseEnvelope, input.value, {
              font: fontState.font || null,
              bold: fontState.bold,
              italic: fontState.italic,
              underline: fontState.underline,
              tracking: fontState.tracking === '' ? null : fontState.tracking,
              oblique: fontState.oblique === '' ? null : fontState.oblique,
            }, { isMText: true, stripFormatting: fontState.stripFormatting });
            input.value = (fontState.stripFormatting || !rawText || input.value !== initialText) ? composed : (
              composed || rawText
            );
            rawMode = true;
          } else {
            const parsed = splitMTextFontAndData(input.value);
            baseEnvelope = parsed.envelope;
            fontState.font = parsed.envelope.font || '';
            fontState.bold = Boolean(parsed.envelope.bold);
            fontState.italic = Boolean(parsed.envelope.italic);
            fontState.underline = Boolean(parsed.envelope.underline);
            fontState.tracking = parsed.envelope.tracking ?? '';
            fontState.oblique = parsed.envelope.oblique ?? '';
            fontState.stripFormatting = false;
            ensureFontOption(fontState.font);
            input.value = parsed.data;
            rawMode = false;
          }
          syncChipStyles();
        };
        chipBar.append(btnB, btnI, btnU, btnStrip, btnRaw);
        fontBar.append(topBar, chipBar);
      } else {
        fontBar.append(topBar);
      }
      syncChipStyles();
    }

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
      const commitMeta = hasFontControls ? {
        rawMode,
        stripFormatting: Boolean(fontState?.stripFormatting),
        baseEnvelope: baseEnvelope ? { ...baseEnvelope, tokens: Array.isArray(baseEnvelope.tokens) ? [...baseEnvelope.tokens] : [] } : null,
        fontMeta: fontState ? { ...fontState } : null,
      } : null;
      this.close();
      if (val) onCommit?.(val, commitMeta);
      else onCancel?.();
    };
    const cancel = () => {
      this.close();
      onCancel?.();
    };

    btnCancel.onclick = cancel;
    btnOk.onclick = submit;
    const onControlKey = (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopImmediatePropagation?.();
        cancel();
      } else if (ev.key === 'Enter' && (!multiline || !ev.shiftKey || ev.target !== input)) {
        ev.preventDefault();
        submit();
      }
    };
    input.addEventListener('keydown', onControlKey);
    fontBar?.addEventListener?.('keydown', onControlKey);

    this._onKeyDown = (ev) => {
      if (ev.key === 'Escape' && this.isOpen()) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation?.();
        cancel();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown, true);
    }

    row.append(btnCancel, btnOk);
    if (fontBar) box.append(headerRow, fontBar, input, row);
    else box.append(headerRow, input, row);

    const positionAt = (sx, sy) => {
      if (!this.container || !box) return;
      const rect = this.container.getBoundingClientRect();
      box.style.left = `${Math.min(Math.max(8, sx), Math.max(8, rect.width - (boxWidth + 14)))}px`;
      box.style.top = `${Math.min(Math.max(8, sy), Math.max(8, rect.height - 170))}px`;
    };
    this.container.appendChild(box);
    this.el = box;
    positionAt(screenX, screenY);

    const reanchor = () => {
      if (!this.el || !this.container) return;
      if (worldPt && renderer?.projectWorldToNdc) {
        const ndc = renderer.projectWorldToNdc(worldPt.x, worldPt.y, worldPt.z || 0);
        if (!ndc || Math.abs(ndc.x) > 1.15 || Math.abs(ndc.y) > 1.15) {
          cancel();
          return;
        }
        const rect = this.container.getBoundingClientRect();
        positionAt(((ndc.x + 1) * 0.5) * rect.width + 8, ((1 - ndc.y) * 0.5) * rect.height + 8);
      } else {
        positionAt(screenX, screenY);
      }
    };
    const controls = renderer?._controls;
    if (typeof window !== 'undefined') window.addEventListener('resize', reanchor);
    controls?.addEventListener?.('change', reanchor);
    this._cleanupAnchor = () => {
      if (typeof window !== 'undefined') window.removeEventListener('resize', reanchor);
      controls?.removeEventListener?.('change', reanchor);
    };

    input.focus();
    input.select?.();
    return box;
  }
}
