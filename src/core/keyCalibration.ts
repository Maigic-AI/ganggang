import type { AudioEngine } from './audio';

/** 音频偏移设置的可调范围（毫秒）：要覆盖蓝牙耳机/系统音效链路的延迟 */
export const AUDIO_OFFSET_LIMIT_MS = 500;

export interface KeyCalibrationResult {
  /** 每次有效按键相对拍点的偏差（毫秒；正 = 偏晚，负 = 偏早） */
  samplesMs: number[];
  /** 有效样本数 */
  count: number;
  /** 可参与按键的总拍数 */
  beats: number;
  /** 偏差中位数（毫秒） */
  medianMs: number;
  /** 偏差平均值（毫秒） */
  meanMs: number;
  /** 偏差标准差（毫秒），越小说明越稳定 */
  sigmaMs: number;
  /** 建议应用到「音频偏移」的数值（已叠加当前偏移并夹到合法范围） */
  suggestedOffsetMs: number;
}

const clampOffset = (ms: number) => Math.max(-AUDIO_OFFSET_LIMIT_MS, Math.min(AUDIO_OFFSET_LIMIT_MS, Math.round(ms)));

/** 纯计算：把一串"按键时刻 − 拍点"的偏差汇总成校准结果（便于单测） */
export function summarizeTaps(samplesMs: number[], currentOffsetMs: number, beats: number): KeyCalibrationResult {
  const xs = samplesMs.filter((x) => Number.isFinite(x));
  const sorted = [...xs].sort((a, b) => a - b);
  const n = sorted.length;
  const median = n === 0 ? 0 : n % 2 ? sorted[(n - 1) / 2]! : (sorted[n / 2 - 1]! + sorted[n / 2]!) / 2;
  const mean = n === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / n;
  const variance = n === 0 ? 0 : xs.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  return {
    samplesMs: xs.map((x) => Math.round(x)),
    count: n,
    beats,
    medianMs: Math.round(median),
    meanMs: Math.round(mean),
    sigmaMs: Math.round(Math.sqrt(variance)),
    suggestedOffsetMs: clampOffset(currentOffsetMs + median),
  };
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/**
 * 按键延迟校准：按音频时钟播一串滴声，让玩家跟着滴声按空格 / J / F，
 * 统计"按键时刻 − 听到拍点的时刻"。中位数就是这名玩家整体的系统性偏差
 * （包含实际输出延迟 − 浏览器上报延迟、以及个人按拍习惯），可直接叠加到音频偏移。
 *
 * 拍点按 `t0 + k·period` 排程，实际被听到的时刻要再加 `outputLatency`，
 * 所以偏差 = (ctx.currentTime − outputLatency − t0) − k·period。
 */
export async function calibrateKeyOffset(
  audio: AudioEngine,
  currentOffsetMs: number,
  onProgress?: (msg: string) => void,
  opts: { beats?: number; warmup?: number; bpm?: number } = {},
): Promise<KeyCalibrationResult> {
  const beats = opts.beats ?? 16;
  const warmup = opts.warmup ?? 4;
  const bpm = opts.bpm ?? 80;
  const period = 60 / bpm;
  const total = warmup + beats;

  await audio.ensureRunning();
  const ctx = audio.ctx;
  const lead = 1.6;
  const ctxStart = ctx.currentTime;
  const t0 = ctxStart + lead;
  for (let k = 0; k < total; k++) audio.click(t0 + k * period, k % 4 === 0);

  const reported = (ctx as AudioContext & { outputLatency?: number }).outputLatency;
  const latency = typeof reported === 'number' && Number.isFinite(reported) ? reported : (ctx.baseLatency ?? 0);
  const samples: number[] = [];

  const onKey = (e: KeyboardEvent) => {
    if (e.code !== 'Space' && e.code !== 'KeyJ' && e.code !== 'KeyF') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    const x = ctx.currentTime - latency - t0;
    const k = Math.round(x / period);
    if (k < warmup || k >= total) return;
    const deltaMs = (x - k * period) * 1000;
    // 离拍点太远（超过半拍 45%）多半是按错/手滑，不计入
    if (Math.abs(deltaMs) > period * 1000 * 0.45) return;
    samples.push(deltaMs);
  };
  window.addEventListener('keydown', onKey, { capture: true });

  const ticker = window.setInterval(() => {
    const left = lead + total * period - (ctx.currentTime - ctxStart);
    if (left > 0) onProgress?.(`跟着滴声按拍… 还剩 ${left.toFixed(1)} 秒（已记录 ${samples.length} 次）`);
  }, 200);

  try {
    await sleep((lead + total * period + 0.4) * 1000);
  } finally {
    window.clearInterval(ticker);
    window.removeEventListener('keydown', onKey, { capture: true });
  }

  if (samples.length < 4) {
    throw new Error('有效按键太少：请跟着滴声用 空格 / J / F 按拍（每拍按一下）');
  }
  return summarizeTaps(samples, currentOffsetMs, total);
}
