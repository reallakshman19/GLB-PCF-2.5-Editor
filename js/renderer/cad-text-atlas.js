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
  allocate({ text, widthFactor = 1, hAlign = 'LEFT', colorHex = '#ffffff' }) {
    if (this._exhausted) return null;
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const key = `${colorHex}|${hAlign}|${Number(widthFactor).toFixed(3)}|${text}`;
    const cached = this._entries.get(key);
    if (cached) return cached;

    if (!this._pages.length && !this._createPage()) return null;
    const measureCtx = this._pages[0].ctx;
    const lines = String(text).split(/\r?\n/);
    const lineCount = Math.max(1, lines.length);

    const fontPx = this.fontPx;
    const lineHeightPx = Math.round(fontPx * this.lineHeightRatio);
    const baseBaselineY = fontPx + Math.round(fontPx * 0.04);
    measureCtx.font = `500 ${fontPx}px ${ATLAS_FONT_STACK}`;
    const lineWidths = lines.map((line) => measureCtx.measureText(line).width);
    const rawTextW = Math.max(...lineWidths, 6) * widthFactor;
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

    ctx.font = `500 ${effFontPx.toFixed(2)}px ${ATLAS_FONT_STACK}`;
    ctx.fillStyle = colorHex;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = (hAlign === 'CENTER' || hAlign === 'MIDDLE')
      ? 'center'
      : (hAlign === 'RIGHT' ? 'right' : 'left');

    const localDrawX = (hAlign === 'CENTER' || hAlign === 'MIDDLE')
      ? cellW / 2
      : (hAlign === 'RIGHT' ? cellW - padX : padX);

    if (widthFactor !== 1 && typeof ctx.scale === 'function') {
      ctx.translate(px, py);
      ctx.scale(widthFactor, 1);
      const sx = localDrawX / widthFactor;
      lines.forEach((line, idx) => ctx.fillText(line, sx, baselineY + idx * effLineHeight));
    } else {
      lines.forEach((line, idx) => ctx.fillText(line, px + localDrawX, py + baselineY + idx * effLineHeight));
    }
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
