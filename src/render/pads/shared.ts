import type { Theme } from '../theme';
import type { PadLayout } from './types';

/**
 * 细金色判定基准线：所有皮肤共用，位置固定（音符落到 gem 底部 = 线顶），
 * 保证换皮肤后读谱基准不变。美术像素化：硬边、no 圆角、no 渐变。
 */
export function drawTimingLine(ctx: CanvasRenderingContext2D, th: Theme, lay: PadLayout, y: number): void {
  const { laneX, laneW, px } = lay;
  const lineH = Math.max(2, Math.round(px * 0.5));
  ctx.fillStyle = th.outline;
  ctx.fillRect(laneX - 2 * px, y - 2, laneW + 4 * px, lineH + 4);
  ctx.fillStyle = th.canvas.pad;
  ctx.fillRect(laneX - px, y, laneW + 2 * px, lineH);
  // 顶部一点高光，和原来的判定台一致
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillRect(laneX - px, y, laneW + 2 * px, Math.max(1, Math.round(lineH / 3)));
}

/** 2D 像素网格上的一个格子 */
export interface PixelCell {
  dx: number;
  dy: number;
  color: string | null;
}

/**
 * 先画外描边（非本体但与本体四邻相接的格子），再画本体。
 * 这样像素精灵有统一的 outline 描边，跟现有音符/文字的像素画风一致。
 */
export function drawCellGrid(
  ctx: CanvasRenderingContext2D,
  cells: PixelCell[],
  originX: number,
  originY: number,
  u: number,
  outline: string,
): void {
  const filled = new Set<string>();
  for (const c of cells) if (c.color) filled.add(`${c.dx},${c.dy}`);
  ctx.fillStyle = outline;
  for (const c of cells) {
    if (c.color) continue;
    if (
      filled.has(`${c.dx - 1},${c.dy}`) ||
      filled.has(`${c.dx + 1},${c.dy}`) ||
      filled.has(`${c.dx},${c.dy - 1}`) ||
      filled.has(`${c.dx},${c.dy + 1}`)
    ) {
      ctx.fillRect(originX + c.dx * u, originY + c.dy * u, u, u);
    }
  }
  for (const c of cells) {
    if (!c.color) continue;
    ctx.fillStyle = c.color;
    ctx.fillRect(originX + c.dx * u, originY + c.dy * u, u, u);
  }
}
