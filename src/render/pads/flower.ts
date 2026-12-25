import { judgeColor } from '../theme';
import type { PadFrame, PadSkin } from './types';
import { drawCellGrid, drawTimingLine, type PixelCell } from './shared';

const TAU = Math.PI * 2;
const GRID = 11;
const CENTER = 5;

/** 0 = 正对花瓣中心，0.5 = 两瓣之间的缝 */
function petalDist(angle: number, count: number, offsetSectors: number): number {
  const x = angle / (TAU / count) + offsetSectors;
  return Math.abs(x - Math.round(x));
}

/**
 * 花朵判定台（默认皮肤）：开放的花朵 → 按下花瓣合拢成花苞 → 松开再次绽放。
 * 与项目像素风一致：硬边方格、统一深色描边、取自主题的粉/青/金配色。
 * 按下时长、节拍呼吸、判定等级闪色、Miss 蔫一下都由 PadFrame 驱动。
 */
export const flowerPad: PadSkin = {
  id: 'flower',
  label: '花朵',
  draw(f: PadFrame): void {
    const { ctx, theme: th, lay, close, pulse, hitAge, hitGrade, missAge } = f;
    const u = lay.px;
    const cx = lay.laneX + lay.laneW / 2;
    const padTop = lay.hitY + lay.gemW / 2;
    drawTimingLine(ctx, th, lay, padTop);

    const pal = th.canvas.palette;
    const wilt = missAge >= 0 && missAge < 0.5 ? 1 - missAge / 0.5 : 0;
    // 1 = 绽放，0 = 花苞；Miss 时蔫一点
    const open = Math.max(0.12, (1 - close) * (1 - 0.4 * wilt));
    // 花瓣最大长度（像素格）；待机时随拍子轻轻呼吸，按下收成小苞
    const L = 2.05 + 2.4 * open + 0.25 * pulse * open;

    const flash = hitAge >= 0 && hitAge < 0.16 ? 1 - hitAge / 0.16 : 0;
    const hitColor = hitGrade ? judgeColor(th, hitGrade) : (pal.b ?? th.note);
    const petal = flash > 0.35 ? hitColor : (pal.b ?? th.note);
    const petalLight = pal.h ?? th.accent2;
    const petalDark = pal.s ?? th.hold;
    const core = th.accent;
    const coreLight = pal.w ?? '#ffffff';

    const colorAt = (dx: number, dy: number): string | null => {
      const d = Math.hypot(dx, dy);
      if (d > 4.6) return null;
      // 花心
      if (d <= 1.25) return d <= 0.55 ? coreLight : core;
      const a = Math.atan2(dy, dx);
      // 外层长花瓣
      const fo = petalDist(a, 12, 0);
      const frac = d / L;
      if (d <= L && fo < 0.43 * (1 - 0.42 * Math.min(1, frac))) {
        return frac > 0.7 ? petalLight : petal;
      }
      // 内层短花瓣（错开半格），从缝隙里露出来
      if (d <= L * 0.66) {
        const fi = petalDist(a, 12, 0.5);
        if (fi < 0.36) return frac > 0.5 ? petalDark : petalLight;
      }
      return null;
    };

    const cells: PixelCell[] = [];
    for (let iy = 0; iy < GRID; iy++) {
      for (let ix = 0; ix < GRID; ix++) {
        cells.push({ dx: ix, dy: iy, color: colorAt(ix - CENTER, iy - CENTER) });
      }
    }
    const originX = Math.round(cx - (GRID * u) / 2);
    // 花心对齐金色判定线（网格正中心 = 格 5 的中心）：收紧时花瓣向判定线中心合拢
    const originY = Math.round(padTop - (GRID * u) / 2);

    ctx.save();
    if (wilt > 0) ctx.globalAlpha = 0.5 + 0.5 * (1 - wilt);
    drawCellGrid(ctx, cells, originX, originY, u, th.outline);
    ctx.restore();
  },
};
