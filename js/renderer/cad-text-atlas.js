/**
 * js/renderer/cad-text-atlas.js
 *
 * Bounded shelf-packed CanvasTexture atlas for CAD 2D planar text.
 * Eliminates per-label D3D11/ANGLE Texture2D exhaustion (HRESULT 0x8007000E)
 * and mipmap churn across hundreds/thousands of DXF text labels and redraws.
 */

export const ATLAS_DEFAULT_FONT_PX = 40;
export const ATLAS_DEFAULT_LINE_HEIGHT_PX = 50;
export const ATLAS_FONT_STACK = '"Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Arial, sans-serif';
export const ATLAS_PAD_X = 6;
export const ATLAS_PAD_Y = 6;
export const ATLAS_GUTTER = 4;
export const ATLAS_MAX_PAGE_SIZE = 1024;
export const ATLAS_MAX_PAGES = 16;
const SHX_MONO_RE = /^(?:txt|simplex|romans|romand|isocp|iso\w*|complex|gothic\w*)(?:\.shx)?$/i;

export function resolveCanvasTextStyle(fontMeta = null) {
  const rawFont = String(fontMeta?.font || '').trim().replace(/["';]/g, '');
  const bold = Boolean(fontMeta?.bold);
  const italic = Boolean(fontMeta?.italic);
  const underline = Boolean(fontMeta?.underline);
  const rawOblique = Number(fontMeta?.oblique ?? fontMeta?.obliqueAngle ?? 0);
  const oblique = Number.isFinite(rawOblique) ? Math.max(-75, Math.min(75, rawOblique)) : 0;
  let fontStack = ATLAS_FONT_STACK;
  if (rawFont) {
    if (SHX_MONO_RE.test(rawFont)) {
      fontStack = 'Consolas, "JetBrains Mono", monospace';
    } else if (!/\.shx$/i.test(rawFont)) {
      fontStack = `"${rawFont}", ${ATLAS_FONT_STACK}`;
    }
  }
  const weight = bold ? '700' : '500';
  const stylePrefix = italic ? 'italic ' : '';
  const buildCssFont = (px) => `${stylePrefix}${weight} ${typeof px === 'number' && !Number.isInteger(px) ? px.toFixed(2) : px}px ${fontStack}`;
  const isCustom = Boolean(rawFont || bold || italic || underline || Math.abs(oblique) > 1e-4);
  const cacheSuffix = isCustom ? `|${rawFont}|${bold ? 1 : 0}|${italic ? 1 : 0}|${underline ? 1 : 0}|${oblique.toFixed(1)}` : '';
  return { font: rawFont, bold, italic, underline, oblique, fontStack, buildCssFont, isCustom, cacheSuffix };
}

export function drawCanvasTextLines(ctx, lines, { hAlign = 'LEFT', widthFactor = 1, drawX = 0, baselineY = 0, lineHeightPx = 50, fontPx = 40, typo = null, offsetX = 0, offsetY = 0 } = {}) {
  const shear = typo?.oblique ? Math.tan((typo.oblique * Math.PI) / 180) : 0;
  const hasTransform = Math.abs(shear) > 1e-4 && typeof ctx.transform === 'function' && typeof ctx.save === 'function';
  const useXform = (widthFactor !== 1 && typeof ctx.scale === 'function' && typeof ctx.save === 'function') || hasTransform;
  const canFillRect = Boolean(typo?.underline) && typeof ctx.fillRect === 'function';

  lines.forEach((line, idx) => {
    const lineY = offsetY + baselineY + idx * lineHeightPx;
    const anchorX = offsetX + drawX;
    if (useXform) {
      ctx.save();
      if (typeof ctx.translate === 'function') {
        ctx.translate(anchorX, lineY);
        if (widthFactor !== 1) ctx.scale(widthFactor, 1);
        if (hasTransform) ctx.transform(1, 0, -shear, 1, 0, 0);
        ctx.fillText(line, 0, 0);
      } else {
        if (widthFactor !== 1) ctx.scale(widthFactor, 1);
        ctx.fillText(line, widthFactor !== 1 ? anchorX / widthFactor : anchorX, lineY);
      }
      ctx.restore?.();
    } else {
      ctx.fillText(line, anchorX, lineY);
    }
    if (canFillRect && line.length > 0) {
      const measuredW = (ctx.measureText?.(line)?.width || line.length * fontPx * 0.55) * widthFactor;
      const ulX = (hAlign === 'CENTER' || hAlign === 'MIDDLE')
        ? anchorX - measuredW * 0.5
        : (hAlign === 'RIGHT' ? anchorX - measuredW : anchorX);
      const ulY = lineY + Math.max(1.5, fontPx * 0.1);
      ctx.fillRect(ulX, ulY, Math.max(1, measuredW), Math.max(1.5, fontPx * 0.065));
    }
  });
}

export class CadTextAtlas {
  constructor(THREE, options = {}) {
    this.THREE = THREE;
    const hwMax = Number(options.maxTextureSize) || 4096;
    this.pageSize = Math.min(ATLAS_MAX_PAGE_SIZE, Math.max(256, hwMax));
    this.maxPages = Math.max(1, Number(options.maxPages) || ATLAS_MAX_PAGES);
    this.fontPx = Math.max(16, Number(options.fontPx) || ATLAS_DEFAULT_FONT_PX);
    this.lineHeightRatio = ATLAS_DEFAULT_LINE_HEIGHT_PX / ATLAS_DEFAULT_FONT_PX;
    this._pages = [];
    this._entries = new Map();
    this._theme = null;
    this._exhausted = false;
  }

  get pageCount() {
    return this._pages.length;
  }

  get entryCount() {
    return this._entries.size;
  }

  beginPass({ theme = null, reset = false } = {}) {
    this._exhausted = false;
    if (reset || (theme && this._theme && theme !== this._theme) || this._pages.length >= this.maxPages) {
      this.clearPages();
    }
    if (theme) this._theme = theme;
  }

  clearPages() {
    this._entries.clear();
    this._exhausted = false;
    for (const page of this._pages) {
      page.ctx.clearRect(0, 0, page.size, page.size);
      page.cursorX = ATLAS_GUTTER;
      page.cursorY = ATLAS_GUTTER;
      page.shelfHeight = 0;
      page.texture.needsUpdate = true;
    }
  }

  invalidateGpuTextures() {
    for (const page of this._pages) {
      if (page.texture) page.texture.needsUpdate = true;
    }
  }

  _createPage() {
    if (this._pages.length >= this.maxPages) {
      this._exhausted = true;
      return null;
    }
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const THREE = this.THREE;
    if (!THREE?.CanvasTexture) return null;

    const canvas = document.createElement('canvas');
    if (!canvas) return null;
    canvas.width = this.pageSize;
    canvas.height = this.pageSize;
    const ctx = canvas.getContext('2d', { willReadFrequently: false });
    if (!ctx) return null;

    const texture = new THREE.CanvasTexture(canvas);
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.userData = { ...(texture.userData || {}), sharedAtlas: true };

    const page = {
      size: this.pageSize,
      canvas,
      ctx,
      texture,
      cursorX: ATLAS_GUTTER,
      cursorY: ATLAS_GUTTER,
      shelfHeight: 0,
    };
    this._pages.push(page);
    return page;
  }

  _allocRect(cellW, cellH) {
    const stepW = cellW + ATLAS_GUTTER;
    const stepH = cellH + ATLAS_GUTTER;
    for (const page of this._pages) {
      if (page.cursorX + stepW <= page.size && page.cursorY + stepH <= page.size) {
        const rect = { page, px: page.cursorX, py: page.cursorY };
        page.cursorX += stepW;
        page.shelfHeight = Math.max(page.shelfHeight, stepH);
        return rect;
      }
      const nextY = page.cursorY + page.shelfHeight;
      if (nextY + stepH <= page.size && ATLAS_GUTTER + stepW <= page.size) {
        page.cursorX = ATLAS_GUTTER + stepW;
        page.cursorY = nextY;
        page.shelfHeight = stepH;
        return { page, px: ATLAS_GUTTER, py: nextY };
      }
    }
    const fresh = this._createPage();
    if (!fresh) return null;
    if (ATLAS_GUTTER + stepW > fresh.size || ATLAS_GUTTER + stepH > fresh.size) return null;
    fresh.cursorX = ATLAS_GUTTER + stepW;
    fresh.shelfHeight = stepH;
    return { page: fresh, px: ATLAS_GUTTER, py: ATLAS_GUTTER };
  }

  /**
   * Rasterizes (or returns cached) glyph block inside the shared texture atlas.
   * Automatically scales oversized strings/multiline blocks to stay within pageSize.
   */
  allocate({ text, widthFactor = 1, hAlign = 'LEFT', colorHex = '#ffffff', fontMeta = null }) {
    if (this._exhausted) return null;
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const typo = resolveCanvasTextStyle(fontMeta);
    const key = `${colorHex}|${hAlign}|${Number(widthFactor).toFixed(3)}${typo.cacheSuffix}|${text}`;
    const cached = this._entries.get(key);
    if (cached) return cached;

    if (!this._pages.length && !this._createPage()) return null;
    const measureCtx = this._pages[0].ctx;
    const lines = String(text).split(/\r?\n/);
    const lineCount = Math.max(1, lines.length);

    const fontPx = this.fontPx;
    const lineHeightPx = Math.round(fontPx * this.lineHeightRatio);
    const baseBaselineY = fontPx + Math.round(fontPx * 0.04);
    measureCtx.font = typo.buildCssFont(fontPx);
    const shearPad = Math.abs(Math.tan((typo.oblique * Math.PI) / 180)) * fontPx * 0.5;
    const lineWidths = lines.map((line) => measureCtx.measureText(line).width);
    const rawTextW = Math.max(...lineWidths, 6) * widthFactor + shearPad;
    const rawCellW = Math.ceil(rawTextW + ATLAS_PAD_X * 2);
    const rawCellH = Math.max(Math.ceil(fontPx * 1.42), Math.ceil((lineCount - 1) * lineHeightPx + fontPx + 18));

    const maxCellW = this.pageSize - ATLAS_GUTTER * 2;
    const maxCellH = Math.floor(this.pageSize * 0.5) - ATLAS_GUTTER * 2;
    const fitScale = Math.min(1, maxCellW / Math.max(rawCellW, 1), maxCellH / Math.max(rawCellH, 1));

    const effFontPx = fontPx * fitScale;
    const cellW = Math.max(4, Math.ceil(rawCellW * fitScale));
    const cellH = Math.max(4, Math.ceil(rawCellH * fitScale));
    const padX = ATLAS_PAD_X * fitScale;
    const textWidthPx = rawTextW * fitScale;
    const baselineY = baseBaselineY * fitScale;
    const effLineHeight = lineHeightPx * fitScale;

    const alloc = this._allocRect(cellW, cellH);
    if (!alloc) return null;

    const { page, px, py } = alloc;
    const { ctx } = page;
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, cellW, cellH);
    ctx.clip();

    ctx.font = typo.buildCssFont(effFontPx);
    ctx.fillStyle = colorHex;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = (hAlign === 'CENTER' || hAlign === 'MIDDLE')
      ? 'center'
      : (hAlign === 'RIGHT' ? 'right' : 'left');

    const localDrawX = (hAlign === 'CENTER' || hAlign === 'MIDDLE')
      ? cellW / 2
      : (hAlign === 'RIGHT' ? cellW - padX : padX);

    drawCanvasTextLines(ctx, lines, {
      hAlign, widthFactor, drawX: localDrawX, baselineY,
      lineHeightPx: effLineHeight, fontPx: effFontPx, typo, offsetX: px, offsetY: py,
    });
    ctx.restore();
    page.texture.needsUpdate = true;

    const entry = {
      texture: page.texture,
      cellW,
      cellH,
      padX,
      textWidthPx,
      baselineY,
      lineHeightPx: effLineHeight,
      effFontPx,
      lineCount,
      u0: px / page.size,
      u1: (px + cellW) / page.size,
      v1: 1 - (py / page.size),
      v0: 1 - ((py + cellH) / page.size),
    };
    this._entries.set(key, entry);
    return entry;
  }

  dispose() {
    this._entries.clear();
    for (const page of this._pages) {
      page.texture?.dispose?.();
    }
    this._pages = [];
    this._exhausted = false;
  }
}
