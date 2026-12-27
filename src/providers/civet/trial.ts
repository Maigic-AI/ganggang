import { Judge } from '../../core/judge';
import type { Chart, CivetSettings } from '../../core/types';
import { AdaptivePressure, INITIAL_KPA, median, thresholdFor } from './adaptive';

const singles = [2, 3.5, 5, 6.5, 8, 9.5];
const gaps = [800, 600, 500];
const pairs = gaps.flatMap((gap, i) => [12 + i * 6, 15 + i * 6].map(t => [t, t + gap / 1000]));
export const trialChart: Chart = {
  format: 'gangchart', version: 1,
  meta: { title: '灵猫 · 找到你的节拍', artist: '单拍与双拍测试', bpm: 120 },
  notes: [...singles, ...pairs.flat()].map(t => ({ type: 'tap', t })),
};

export interface TrialSample {
  time: number; // 歌曲秒，尚未扣除传感器偏移
  raw: number;
  press?: number; // 实际送入判定的歌曲秒
}

function score(presses: number[], settings: CivetSettings) {
  const judge = new Judge(trialChart.notes, { windows: settings.windowsMs });
  let extra = 0;
  for (const t of presses) if (!judge.onPress(t)) extra++;
  return summarize(judge, extra);
}

function summarize(judge: Judge, extra: number) {
  const hit = judge.states.map(s => s.head !== null && s.head !== 'miss');
  const doubles = gaps.map((gap, i) => {
    const start = singles.length + i * 4;
    const complete = [start, start + 2].filter(j => hit[j] && hit[j + 1]).length;
    return { gap, complete };
  });
  return { hits: hit.filter(Boolean).length, singles: hit.slice(0, singles.length).filter(Boolean).length,
    perfect: judge.counts.perfect, doubles, extra };
}

// 只用六个孤立单拍拟合，不用双拍成绩选参数。每次先测局部底压，
// 取第二高样本防止单点尖峰抬高阈值。起拍前和结束后的动作不参与拟合。
function fit(samples: TrialSample[], current: CivetSettings) {
  const amplitudes: number[] = [];
  for (const t of singles) {
    const rest = samples.filter(s => s.time >= t - 0.52 && s.time < t).map(s => s.raw);
    const peak = samples.filter(s => s.time >= t - 0.2 && s.time < t + 0.85)
      .map(s => s.raw).sort((a, b) => b - a);
    if (rest.length < 2 || peak.length < 2) continue;
    const amplitude = peak[1]! - Math.min(...rest);
    if (amplitude >= 0.25) amplitudes.push(amplitude);
  }
  if (amplitudes.length < 4) return null;
  const ref = median(amplitudes);
  const threshold = Number(thresholdFor(ref).toFixed(3));
  const detector = new AdaptivePressure();
  const events: number[] = [];
  for (const s of samples) {
    if (detector.push(s.time, s.raw, threshold).event?.type === 'contract') events.push(s.time);
  }
  const offsets: number[] = [];
  for (const t of singles) {
    const near = events.filter(e => Math.abs(e - t) <= 0.5);
    if (near.length === 1) offsets.push((near[0]! - t) * 1000);
  }
  if (offsets.length < 4) return null;
  const center = median(offsets);
  const sigmaMs = Math.round(1.4826 * median(offsets.map(x => Math.abs(x - center))));
  if (sigmaMs > 140) return null;
  const sensorOffsetMs = Math.round(center);
  const settings: CivetSettings = {
    ...current, ref, sensorOffsetMs, sigmaMs, manual: false,
    personal: { threshold, trialKpa: threshold, trialOffsetMs: sensorOffsetMs, updates: 0 },
    windowsMs: { perfect: Math.max(100, Math.min(140, 50 + sigmaMs)),
      great: Math.max(200, Math.min(220, 110 + sigmaMs)), ok: 300 },
  };
  const result = score(events.map(e => e - sensorOffsetMs / 1000), settings);
  if (result.singles < 4 || result.extra > 3) return null;
  return { settings, result, count: offsets.length };
}
export function analyzeTrial(samples: TrialSample[], current: CivetSettings, interrupted = false, live?: Judge) {
  const presses = samples.flatMap(s => s.press === undefined ? [] : [s.press]);
  const actual = live
    ? summarize(live, Math.max(0, presses.length - live.counts.perfect - live.counts.great - live.counts.ok))
    : score(presses, current);
  const invalid = interrupted || samples.length < 200 || samples[0]!.time > 0.5 ||
    samples.at(-1)!.time < 28.3 || samples.some((s, i) => {
      const dt = i ? s.time - samples[i - 1]!.time : 0;
      return !Number.isFinite(s.time + s.raw) || dt < 0 || dt > 0.4;
    });
  if (invalid) return { actual, best: null, message: '采样不完整或测试中断，请检查连接后重新测试。' };
  const best = fit(samples, current);
  const message = best ? '回放使用本次测得的参数，未改变本局分数。'
    : '单拍信号不足、波动过大或额外动作过多。已保留原配置，可在信号稳定后重测。';
  return { actual, best, message };
}

export function trialCsv(samples: TrialSample[], c: CivetSettings, simulated: boolean) {
  const header = 'song_s,raw_kpa,press_song_s,nearest_note_s,ref_kpa,alpha,theta_hi,theta_lo_ratio,offset_ms,perfect_ms,great_ms,ok_ms,simulated,auto_threshold_kpa';
  const rows = samples.map(s => {
    const t = s.press ?? s.time;
    const nearest = trialChart.notes.reduce((a, b) => Math.abs(a.t - t) <= Math.abs(b.t - t) ? a : b);
    return [s.time.toFixed(4), s.raw, s.press?.toFixed(4) ?? '', nearest.t, c.ref, c.alpha, c.thetaHi,
      c.thetaLoRatio, c.sensorOffsetMs, c.windowsMs.perfect, c.windowsMs.great, c.windowsMs.ok, Number(simulated),
      c.manual ? '' : c.personal?.threshold ?? INITIAL_KPA].join(',');
  });
  return [header, ...rows].join('\n');
}
