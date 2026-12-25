import type { Grade } from '../core/types';

/** 字符画精灵：每个字符对应调色板里的一种颜色，'.' 为透明 */
export type SpriteRows = string[];

export interface Theme {
  id: string;
  // ---- 颜色：注入为 CSS 变量，画布也直接使用 ----
  bg: string;
  bg2: string;
  bg3: string;
  fg: string;
  fgMuted: string;
  /** 主色：主按钮、光标、进度 */
  accent: string;
  /** 副色：长音符、装饰 */
  accent2: string;
  /** 描边与硬投影 */
  outline: string;
  note: string;
  hold: string;
  hitLine: string;
  judge: Record<Grade, string>;
  font: string;

  canvas: CanvasTheme;
}

export interface CanvasTheme {
  /** 菜单画面没有音乐时，背景与光标按这个 BPM 跳动 */
  menuBpm: number;
  beatsPerBar: number;
  bgGradient: [string, string];
  /** 节拍脉冲强度 0..1（背景亮度 / 镜头轻微推近） */
  beatPulse: number;
  /** 命中震屏的基础位移（CSS px） */
  shake: number;
  particleCount: number;
  stars: number;
  starColor: string;
  moon: { color: string; shade: string; x: number; y: number; r: number };
  /** 城市剪影，由远到近；高度为画面高度的比例 */
  skyline: { color: string; minH: number; maxH: number; windows: string; density: number }[];
  lane: string;
  laneEdge: string;
  laneEdgeLit: string;
  beatLine: string;
  beatLineStrong: string;
  /** 精灵字符 → 颜色 */
  palette: Record<string, string>;
  tap: SpriteRows;
  holdHead: SpriteRows;
  /** 长音符头部的调色板覆盖 */
  holdPalette: Record<string, string>;
  pad: string;
  padDown: string;
  flash: string;
  miss: string;
  hud: { text: string; muted: string; panel: string };
}

const CSS_VARS: [keyof Theme, string][] = [
  ['bg', '--bg'],
  ['bg2', '--bg-2'],
  ['bg3', '--bg-3'],
  ['fg', '--fg'],
  ['fgMuted', '--fg-muted'],
  ['accent', '--accent'],
  ['accent2', '--accent-2'],
  ['outline', '--outline'],
  ['note', '--note'],
  ['hold', '--hold'],
  ['hitLine', '--hit-line'],
  ['font', '--font'],
];

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  for (const [key, cssVar] of CSS_VARS) {
    root.style.setProperty(cssVar, theme[key] as string);
  }
  root.style.setProperty('--judge-perfect', theme.judge.perfect);
  root.style.setProperty('--judge-great', theme.judge.great);
  root.style.setProperty('--judge-ok', theme.judge.ok);
  root.style.setProperty('--judge-miss', theme.judge.miss);
  root.style.setProperty('--danger', theme.judge.miss);
  root.style.setProperty('--beat-dur', `${60 / theme.canvas.menuBpm}s`);
  root.dataset.theme = theme.id;
}

export function judgeColor(theme: Theme, grade: Grade): string {
  return theme.judge[grade];
}
