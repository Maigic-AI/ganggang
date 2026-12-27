import type { AudioEngine } from '../../core/audio';
import { downloadText } from '../../platform/exportText.web';
import type { JudgeWindows } from '../../core/types';
import type { Sample } from './pipeline';
import type { CivetProvider } from './civetProvider';

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * 等待一次完整的收缩：返回收缩期间 ΔkPa 峰值；超时返回 null。
 * 直接看 ΔkPa 的升降，不依赖状态机 —— 状态机触发又依赖 θ_hi × ref，而 ref 正是这里要测的。
 */
function waitForContractionPeak(provider: CivetProvider, timeoutMs: number, onTick: (msg: string) => void): Promise<number | null> {
  return new Promise((resolve) => {
    let peak = 0;
    let inContraction = false;
    let peakAt = 0;
    let done = false;
    // 噪声阈用采样间抖动（差分）估计，不被基线慢漂移抬高；夹在 0.12~0.6 kPa，
    // 峰值 1 kPa 左右的收缩也能触发。进入后要回落到阈的一半以下才算结束。
    const thr = () => Math.min(0.6, Math.max(0.12, 6 * provider.pipeline.stepSigmaKpa));
    let seen = 0;
    const finish = (v: number | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      off();
      resolve(v);
    };
    const off = provider.onSample((s) => {
      const d = s.deltaKpa;
      if (++seen % 5 === 0) onTick(inContraction ? `保持住…峰值 ${peak.toFixed(2)} kPa` : `当前 Δ ${d.toFixed(2)} kPa（超过 ${thr().toFixed(2)} 开始计数）`);
      if (!inContraction) {
        if (d > thr()) {
          inContraction = true;
          peak = d;
          peakAt = s.t;
        }
        return;
      }
      if (d > peak) {
        peak = d;
        peakAt = s.t;
      } else if (d < Math.max(thr() * 0.5, peak * 0.3) || s.t - peakAt > 1.5) {
        finish(peak);
      }
    });
    const timer = window.setTimeout(() => finish(inContraction ? peak : null), timeoutMs);
  });
}

/** 力度标定：3 次"最大舒适收缩"的峰值中位数 → ref（kPa） */
export async function calibrateRef(provider: CivetProvider, onStage: (msg: string) => void, reps = 3): Promise<number> {
  provider.resetBaseline();
  // 先收集 ≥1 s 静息样本，让噪声 σ 有估计值
  await sleep(1200);
  const peaks: number[] = [];
  for (let i = 0; i < reps; i++) {
    const peak = await waitForContractionPeak(provider, 20_000, (m) => onStage(`第 ${i + 1} / ${reps} 次：${m}。收缩到最大、保持约 1 秒，然后放松`));
    if (peak === null || peak <= 0.2) throw new Error('标定超时：没有检测到有效收缩');
    peaks.push(peak);
    onStage(`第 ${i + 1} 次峰值 ${peak.toFixed(2)} kPa`);
    await sleep(800);
  }
  return Math.round(median(peaks) * 1000) / 1000;
}

export interface LatencyResult {
  muMs: number;
  sigmaMs: number;
  n: number;
  samplesMs: number[];
}

/** 延迟标定：60 BPM 节拍器，"听到滴声就收缩"，收集 contract 事件相对最近拍点的偏差 → μ / σ */
export async function calibrateLatency(
  provider: CivetProvider,
  audio: AudioEngine,
  opts: { beats?: number; bpm?: number; onStage?: (msg: string) => void } = {},
): Promise<LatencyResult> {
  const beats = opts.beats ?? 30;
  const bpm = opts.bpm ?? 60;
  const period = 60 / bpm;
  provider.resetBaseline();
  opts.onStage?.('准备…听到滴声就收缩一下');
  await audio.ensureRunning();

  const ctxStart = audio.ctx.currentTime;
  const perfStart = performance.now() / 1000;
  const outLatency = audio.ctx.outputLatency ?? audio.ctx.baseLatency ?? 0;
  const t0 = ctxStart + 1.5;
  for (let k = 0; k < beats; k++) audio.click(t0 + k * period, k % 4 === 0);
  const toPerf = (ctxT: number) => perfStart + (ctxT - ctxStart);

  const deltas: number[] = [];
  await new Promise<void>((resolve) => {
    const off = provider.onSample((s) => {
      if (!s.event || s.event.type !== 'contract') return;
      const first = toPerf(t0) + outLatency;
      const k = Math.round((s.event.t - first) / period);
      if (k < 0 || k >= beats) return;
      deltas.push((s.event.t - (first + k * period)) * 1000);
    });
    const total = t0 - ctxStart + beats * period + 1.2;
    opts.onStage?.(`跟随滴声收缩…（已记录 0 / ${beats}）`);
    window.setTimeout(() => {
      off();
      resolve();
    }, total * 1000);
    const progress = window.setInterval(() => {
      opts.onStage?.(`跟随滴声收缩…（已记录 ${deltas.length}）`);
    }, 500);
    window.setTimeout(() => window.clearInterval(progress), total * 1000);
  });

  if (deltas.length < 5) throw new Error(`有效收缩太少（${deltas.length} 次），请跟着滴声收缩`);
  const mu = deltas.reduce((a, b) => a + b, 0) / deltas.length;
  const sigma = Math.sqrt(deltas.reduce((a, b) => a + (b - mu) ** 2, 0) / deltas.length);
  return { muMs: Math.round(mu), sigmaMs: Math.round(sigma), n: deltas.length, samplesMs: deltas.map((d) => Math.round(d)) };
}

/** 由 σ 推荐判定窗（毫秒，半宽） */
export function windowsFromSigma(sigmaMs: number): JudgeWindows {
  const perfect = Math.max(60, Math.round(1.5 * sigmaMs + 50));
  const great = Math.max(120, Math.round(3 * sigmaMs + 100));
  return { perfect, great, ok: Math.round(great * 1.5) };
}

export function exportSamplesCsv(samples: Sample[], filename = 'civet-samples.csv'): void {
  const head = 't_perf_s,raw_kpa,filtered_kpa,baseline_kpa,delta_kpa,p,state,contracted,artifact,event,event_t_s,auto_threshold_kpa,offset_ms';
  const lines = samples.map((s) =>
    [s.t.toFixed(4), s.raw.toFixed(3), s.y.toFixed(3), s.base.toFixed(3), s.deltaKpa.toFixed(3), s.p.toFixed(3), s.state, Number(s.contracted), Number(s.artifact), s.event?.type ?? '', s.event ? s.event.t.toFixed(4) : '', s.thresholdKpa ?? '', s.offsetMs ?? ''].join(','),
  );
  downloadText(filename, [head, ...lines].join('\n'), 'text/csv');
}

/** 采样间隔统计（用于设备稳定性报告） */
export function intervalStats(samples: Sample[]): { count: number; meanMs: number; p95Ms: number; maxMs: number; lostRate: number } {
  const gaps: number[] = [];
  for (let i = 1; i < samples.length; i++) gaps.push((samples[i]!.t - samples[i - 1]!.t) * 1000);
  if (!gaps.length) return { count: 0, meanMs: 0, p95Ms: 0, maxMs: 0, lostRate: 0 };
  const sorted = [...gaps].sort((a, b) => a - b);
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  // 超过 1.5 个周期视为丢了至少一个包
  const lost = gaps.reduce((acc, g) => acc + Math.floor(g / 150), 0);
  return {
    count: gaps.length,
    meanMs: Math.round(mean * 10) / 10,
    p95Ms: Math.round(sorted[Math.floor(sorted.length * 0.95)]! * 10) / 10,
    maxMs: Math.round(sorted[sorted.length - 1]! * 10) / 10,
    lostRate: Math.round((lost / (gaps.length + lost)) * 1000) / 10,
  };
}
