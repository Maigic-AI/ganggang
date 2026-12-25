import type { Grade, PadSkinId } from '../../core/types';
import type { Theme } from '../theme';

/** 判定台绘制只需要 Layout 的这几个字段（结构兼容 GameRenderer.Layout） */
export interface PadLayout {
  laneX: number;
  laneW: number;
  hitY: number;
  px: number;
  gemW: number;
  /** 画布高度（CSS px） */
  viewH: number;
}

/** 每帧传给判定台皮肤的数据：皮肤只需要「画」，状态机由 PadController 统一驱动 */
export interface PadFrame {
  ctx: CanvasRenderingContext2D;
  theme: Theme;
  lay: PadLayout;
  /** performance.now() / 1000 */
  now: number;
  dt: number;
  /** 节拍脉冲 0..1 */
  pulse: number;
  /** 0 = 完全开放 / 外八；1 = 完全收紧 / 内收（已做平滑） */
  close: number;
  /** 当前输入是否按住（任何输入源） */
  down: boolean;
  /** 距离最近一次非 miss 命中的秒数（没有则为很大的数） */
  hitAge: number;
  hitGrade: Grade | null;
  /** 距离最近一次 miss（含自动 miss / 提前松手 / 落空按键）的秒数 */
  missAge: number;
  /** 本次按住的秒数；没按住为 0 */
  holdSec: number;
}

/**
 * 判定台皮肤接口。
 * 新增皮肤：实现 draw()（只画判定区，不要改判定线位置/判定逻辑），
 * 在 index.ts 的 PAD_SKINS 注册，并在 core/types.ts 的 PadSkinId 里加上 id 即可。
 */
export interface PadSkin {
  readonly id: PadSkinId;
  readonly label: string;
  /**
   * 可选：该皮肤的收紧/放开时间常数（秒，越小越快）。
   * 不提供时用 PadController 的默认值（收紧约 50ms、放开约 120ms）。
   */
  readonly timing?: { closeTau: number; openTau: number };
  draw(frame: PadFrame): void;
}
