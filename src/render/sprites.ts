const cache = new Map<string, HTMLCanvasElement>();

/** 把字符画按 1 字符 = scale 个 CSS px 渲染到离屏画布（整像素、无平滑），结果按 key 缓存 */
export function sprite(key: string, rows: string[], palette: Record<string, string>, scale: number): HTMLCanvasElement {
  const ck = `${key}|${scale}`;
  const hit = cache.get(ck);
  if (hit) return hit;
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
  const c = document.createElement('canvas');
  c.width = Math.max(1, w * scale);
  c.height = Math.max(1, h * scale);
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < h; y++) {
    const row = rows[y]!;
    for (let x = 0; x < row.length; x++) {
      const col = palette[row[x]!];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  cache.set(ck, c);
  return c;
}

/** 吸附到像素网格 */
export function snap(v: number, px: number): number {
  return Math.round(v / px) * px;
}

/** '#rrggbb' → 带透明度 */
export function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}

export interface PixelTextOpts {
  font: string;
  size: number;
  fill: string;
  outline: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  /** 硬投影偏移（px），0 为不画 */
  shadow?: number;
}

/** 描边 + 硬投影的像素字；bold 时用四向偏移填充加粗 */
export function pixelText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, opts: PixelTextOpts & { bold?: boolean }): void {
  const { size, fill, outline } = opts;
  ctx.font = `${size}px ${opts.font}`;
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = opts.baseline ?? 'middle';
  ctx.lineJoin = 'miter';
  if (opts.shadow) {
    ctx.fillStyle = outline;
    ctx.fillText(text, x + opts.shadow, y + opts.shadow);
  }
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(2, Math.round(size / 6));
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  if (opts.bold) {
    const o = Math.max(1, Math.round(size / 24));
    ctx.fillText(text, x - o, y);
    ctx.fillText(text, x + o, y);
    ctx.fillText(text, x, y - o);
    ctx.fillText(text, x, y + o);
  }
}
