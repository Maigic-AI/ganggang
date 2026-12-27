export type NoteType = 'tap' | 'hold';

export interface Note {
  /** 歌曲时间（秒，"听到"的时间域） */
  t: number;
  type: NoteType;
  /** hold 持续时长（秒），tap 无此字段 */
  d?: number;
}

export interface ChartMeta {
  title: string;
  artist: string;
  charter?: string;
  bpm: number;
  offset?: number;
  audio?: string;
}

export interface Chart {
  format: 'gangchart';
  version: 1;
  meta: ChartMeta;
  notes: Note[];
}

export type Grade = 'perfect' | 'great' | 'ok' | 'miss';

/** 判定窗口半宽（毫秒） */
export interface JudgeWindows {
  perfect: number;
  great: number;
  ok: number;
}

export type JudgeProfile = 'standard' | 'relaxed';

/** 判定台外观皮肤：花朵（开合）/ 双腿（外八→内收） */
export type PadSkinId = 'flower' | 'legs';

export const JUDGE_WINDOWS: Record<JudgeProfile, JudgeWindows> = {
  standard: { perfect: 50, great: 100, ok: 150 },
  relaxed: { perfect: 100, great: 200, ok: 300 },
};

export const GRADE_WEIGHT: Record<Grade, number> = {
  perfect: 1,
  great: 0.65,
  ok: 0.3,
  miss: 0,
};

export type Rank = 'SS' | 'S' | 'A' | 'B' | 'C' | 'D';

export interface Counts {
  perfect: number;
  great: number;
  ok: number;
  miss: number;
}

/** 一局按键时机的统计（毫秒；正 = 偏晚，负 = 偏早） */
export interface TimingStats {
  /** 有效命中（仅头部）的平均偏差，无样本为 null */
  avgMs: number | null;
  /** 有效命中的样本数 */
  count: number;
  /** 判定窗外按键（附近有音符但超出窗口）的次数 */
  ghostCount: number;
  /** 命中 + 落空合并后的平均偏差，用于给出音频偏移建议；无样本为 null */
  combinedMs: number | null;
}

export interface GameResult {
  counts: Counts;
  score: number;
  /** 0..100 */
  accuracy: number;
  maxCombo: number;
  rank: Rank;
  totalUnits: number;
  judgedUnits: number;
  playedSeconds: number;
  completed: boolean;
  /** 按键时机统计（用于发现并校准系统性偏早/偏晚） */
  timing: TimingStats;
}

export interface SongEntry {
  id: string;
  meta: ChartMeta;
  chart: Chart;
  /** 内置曲没有 Blob，音频由 content/demo 合成 */
  audio?: Blob;
  builtin?: boolean;
  /** 音频来自站点静态资源（相对 BASE_URL 的路径）；目前用于内置圣诞曲及其派生谱面 */
  audioUrl?: string;
  /** 从内置曲派生出的谱面：音频复用内置合成曲 */
  demoAudio?: boolean;
  createdAt: number;
}

export interface RecordEntry {
  score: number;
  accuracy: number;
  rank: Rank;
  maxCombo: number;
  counts: Counts;
  updatedAt: number;
}

export interface CivetSettings {
  /** 当前阈值及测试谱锚点。只保存统计量，不保存原始波形。 */
  personal?: { threshold: number; trialKpa: number; trialOffsetMs: number; updates: number };
  manual?: boolean;
  sensorOffsetMs: number;
  sigmaMs: number;
  ref: number;
  thetaHi: number;
  thetaLoRatio: number;
  alpha: number;
  windowsMs: JudgeWindows;
  color: number;
}

export interface Settings {
  audioOffsetMs: number;
  speedLevel: number;
  volume: number;
  judgeProfile: JudgeProfile;
  /** 下方判定区（判定台）的外观 */
  padSkin: PadSkinId;
  themeId: string;
  /** 命中时屏幕震动 */
  shake: boolean;
  /** 菜单与界面音效 */
  uiSfx: boolean;
  /** 灵猫传感器标定参数。仅网页版增强模式使用；默认不带该字段，小红书小工具版不写入 */
  civet?: CivetSettings;
}

export const DEFAULT_SETTINGS: Settings = {
  audioOffsetMs: 0,
  speedLevel: 5,
  volume: 0.8,
  judgeProfile: 'standard',
  padSkin: 'flower',
  themeId: 'pixel-night',
  shake: true,
  uiSfx: true,
};

/** 灵猫增强模式（网页版 /civet/）专用的默认参数，进入增强模式时才写入设置 */
export const CIVET_SETTINGS_DEFAULT: CivetSettings = {
  sensorOffsetMs: 0,
  sigmaMs: 0,
  /** 最大舒适收缩峰值 ΔkPa（标定前为经验起点值） */
  ref: 5,
  thetaHi: 0.35,
  thetaLoRatio: 0.5,
  alpha: 0.5,
  windowsMs: { ...JUDGE_WINDOWS.relaxed },
  color: 0x02,
};

/** 下落速度档位 1..10 → 音符从顶部落到判定线所用秒数 */
export function speedToApproach(level: number): number {
  const clamped = Math.min(10, Math.max(1, level));
  return 2.5 - ((clamped - 1) * 1.9) / 9;
}

export function rankFor(accuracy: number): Rank {
  if (accuracy >= 99) return 'SS';
  if (accuracy >= 95) return 'S';
  if (accuracy >= 90) return 'A';
  if (accuracy >= 80) return 'B';
  if (accuracy >= 70) return 'C';
  return 'D';
}
