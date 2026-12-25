import type { Hit } from '../../core/judge';
import type { Grade, PadSkinId } from '../../core/types';
import type { Theme } from '../theme';
import { flowerPad } from './flower';
import { legsPad } from './legs';
import type { PadLayout, PadSkin } from './types';

export type { PadFrame, PadLayout, PadSkin } from './types';

/** 已注册的判定台皮肤。新增皮肤只要实现 PadSkin 并在这里加一项。 */
export const PAD_SKINS: Record<PadSkinId, PadSkin> = {
  flower: flowerPad,
  legs: legsPad,
};

/** 设置页「判定台外观」下拉选项 */
export const PAD_SKIN_OPTIONS: { value: PadSkinId; label: string }[] = [
  { value: 'flower', label: '花朵 · 开合' },
  { value: 'legs', label: '双腿 · 外八 → 内收' },
];

/** 默认时间常数（秒）：收紧约 50ms、放开约 120ms（花朵用） */
const DEFAULT_TIMING = { closeTau: 0.05, openTau: 0.12 };
const NEVER = -1e9;

/**
 * 判定台视觉状态机：把输入（view.down）与判定结果（hits）转成皮肤需要的
 * 「收紧程度 / 命中年龄 / 等级 / miss 年龄」等帧数据。判定逻辑不在这里，也不受影响。
 */
export class PadController {
  skinId: PadSkinId = 'flower';
  private tight = 0;
  private hitAt = NEVER;
  private hitGrade: Grade | null = null;
  private missAt = NEVER;
  private downSince = -1;

  /** 0 = 完全开放，1 = 完全收紧（测试用） */
  get tightness(): number {
    return this.tight;
  }

  setSkin(id: PadSkinId): void {
    this.skinId = id;
  }

  reset(): void {
    this.tight = 0;
    this.hitAt = NEVER;
    this.hitGrade = null;
    this.missAt = NEVER;
    this.downSince = -1;
  }

  /** 接入 GameSession.update() 返回的命中（含 miss 与落空 ghost） */
  onHits(hits: Hit[], now: number): void {
    for (const h of hits) {
      if (h.grade === 'miss') {
        this.missAt = now;
      } else {
        this.hitAt = now;
        this.hitGrade = h.grade;
      }
    }
  }

  update(dt: number, down: boolean, now: number): void {
    if (down) {
      if (this.downSince < 0) this.downSince = now;
    } else {
      this.downSince = -1;
    }
    const target = down ? 1 : 0;
    const timing = (PAD_SKINS[this.skinId] ?? flowerPad).timing ?? DEFAULT_TIMING;
    const tau = target > this.tight ? timing.closeTau : timing.openTau;
    const k = dt > 0 ? 1 - Math.exp(-dt / tau) : 0;
    this.tight += (target - this.tight) * k;
    if (Math.abs(target - this.tight) < 0.002) this.tight = target;
  }

  draw(ctx: CanvasRenderingContext2D, theme: Theme, lay: PadLayout, now: number, pulse: number, dt: number): void {
    const skin = PAD_SKINS[this.skinId] ?? flowerPad;
    skin.draw({
      ctx,
      theme,
      lay,
      now,
      dt,
      pulse,
      close: this.tight,
      down: this.downSince >= 0,
      hitAge: now - this.hitAt,
      hitGrade: this.hitGrade,
      missAge: now - this.missAt,
      holdSec: this.downSince >= 0 ? now - this.downSince : 0,
    });
  }
}
