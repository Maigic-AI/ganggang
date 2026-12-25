import { judgeColor } from '../theme';
import type { PadFrame, PadSkin } from './types';
import { drawCellGrid, drawTimingLine, type PixelCell } from './shared';

const GRID = 11;
const CENTER = 5;
/** 膝盖在腿长上的位置（0 = 髋部顶端，1 = 脚底） */
const KNEE_T = 0.5;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * 双腿判定台（备选皮肤）
 * - 正常（open）：大腿、小腿都是竖直的，两条腿平行站立（脚掌略向外撇 = 外八）
 * - 按下（close）：大腿向中间并拢贴合，膝盖以下的小腿仍向外张开（脚仍分开）
 * - 腿长随画布高度自适应（尽量更长），过渡很快、没有呼吸/晃动动画
 * 接口与花朵皮肤完全一致：只读 PadFrame，状态与时间常数由 PadController 驱动。
 */
export const legsPad: PadSkin = {
  id: 'legs',
  label: '双腿',
  timing: { closeTau: 0.016, openTau: 0.03 },
  draw(f: PadFrame): void {
    const { ctx, theme: th, lay, close, pulse, hitAge, hitGrade, missAge } = f;
    void pulse; // 腿不做节拍呼吸，动作更干净
    const u = lay.px;
    const cx = lay.laneX + lay.laneW / 2;
    const padTop = lay.hitY + lay.gemW / 2;
    drawTimingLine(ctx, th, lay, padTop);

    const pal = th.canvas.palette;
    const flash = hitAge >= 0 && hitAge < 0.16 ? 1 - hitAge / 0.16 : 0;
    const hitColor = hitGrade ? judgeColor(th, hitGrade) : (pal.b ?? th.note);
    const skin = pal.h ?? '#ffaade';
    const shade = pal.s ?? th.note;
    const sock = flash > 0.35 ? hitColor : th.accent;

    // 1 = 正常站立（垂直），0 = 按下（大腿并拢、小腿外张）
    const open = Math.max(0.04, 1 - close);
    const wilt = missAge >= 0 && missAge < 0.5 ? 1 - missAge / 0.5 : 0;

    // 可用腿长：从判定线往下到画布底，最多 12 格（比原来更长）
    const available = Math.floor((lay.viewH - padTop) / u);
    const rows = Math.max(8, Math.min(12, available));
    const gridRows = rows + 1; // 底部多留一行给描边

    const cells: PixelCell[] = [];
    for (let iy = 0; iy < gridRows; iy++) {
      for (let ix = 0; ix < GRID; ix++) cells.push({ dx: ix, dy: iy, color: null });
    }
    const setCell = (col: number, row: number, color: string) => {
      if (col < 0 || col >= GRID || row < 0 || row >= gridRows) return;
      cells[row * GRID + col]!.color = color;
    };

    for (const side of [-1, 1]) {
      for (let row = 0; row < rows; row++) {
        const t = rows > 1 ? row / (rows - 1) : 0;
        // —— 按下状态：大腿并拢贴合，小腿从膝盖向外张开 ——
        let pressCenter: number;
        let pressHalf: number;
        if (t < KNEE_T) {
          // 大腿：两条大腿都向中间靠拢并互相贴合（中心列重叠 → 中间没有黑缝）
          pressCenter = 1.05;
          pressHalf = lerp(1.35, 1.3, t / KNEE_T);
        } else {
          const k = (t - KNEE_T) / (1 - KNEE_T);
          // 小腿：从贴合的膝盖向外张开，到脚踝处分开
          pressCenter = lerp(1.05, 2.45, k);
          pressHalf = lerp(1.3, 0.95, k);
        }
        // —— 正常状态：两条腿竖直平行（大腿粗一点、小腿细一点，但中心线都垂直）——
        const normCenter = 2.2;
        const normHalf = t < KNEE_T ? 1.45 : 1.1;

        const center = lerp(pressCenter, normCenter, open);
        const half = lerp(pressHalf, normHalf, open);
        // 脚掌向外撇（外八）：最下面两行向身体外侧多伸出一截
        const toe = row === rows - 1 ? 1.05 : row === rows - 2 ? 0.45 : 0;
        const inner = center - half;
        const outer = center + half + toe;
        const coreOuter = center + half;

        for (let col = 0; col < GRID; col++) {
          const rel = (col - CENTER) * side; // 向外为正
          if (rel < inner || rel > outer) continue;
          if (row >= rows - 2) {
            setCell(col, row, sock); // 袜子 / 鞋
          } else {
            setCell(col, row, rel > coreOuter - 0.5 ? shade : skin);
          }
        }
      }
    }

    const originX = Math.round(cx - (GRID * u) / 2);
    const originY = padTop;
    ctx.save();
    if (wilt > 0) ctx.globalAlpha = 0.5 + 0.5 * (1 - wilt);
    drawCellGrid(ctx, cells, originX, originY, u, th.outline);
    ctx.restore();
  },
};
