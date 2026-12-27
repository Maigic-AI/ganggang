import type { CivetSettings } from '../../core/types';
import type { Sample } from './pipeline';

export const INITIAL_KPA = 0.7;
export function median(xs: number[]) {
  const a = [...xs].sort((x, y) => x - y);
  return (a[Math.floor(a.length / 2)]! + a[Math.floor((a.length - 1) / 2)]!) / 2;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
export const thresholdFor = (amplitude: number) => clamp(amplitude * 0.25, 0.15, 1.5);

/** 仅使用已到达的采样。局部回落即可准备下一拍，长按期间要求回到起点附近。 */
export class AdaptivePressure {
  private recent: { t: number; raw: number }[] = [];
  private low = 0;
  private high = 0;
  private down = false;
  private lastPress = -Infinity;
  private lastTime = -Infinity;
  amplitude = 0;

  get isDown() { return this.down; }

  reset() {
    this.recent = [];
    this.down = false;
    this.lastPress = this.lastTime = -Infinity;
    this.amplitude = 0;
  }

  push(t: number, raw: number, threshold: number, holding = false): Sample {
    if (t - this.lastTime > 0.4 || t < this.lastTime) this.reset();
    this.lastTime = t;
    let type: 'contract' | 'release' | undefined;
    if (!this.down) {
      // 用短窗口的最低值作为起点，慢漂移不会无限累积。
      this.recent = this.recent.filter(s => t - s.t <= 0.55);
      this.recent.push({ t, raw });
      this.low = Math.min(...this.recent.map(s => s.raw));
      if (raw - this.low >= threshold && t - this.lastPress >= 0.25) {
        type = 'contract';
        this.down = true;
        this.lastPress = t;
        this.high = raw;
        this.amplitude = raw - this.low;
      }
    } else {
      this.high = Math.max(raw, this.high);
      this.amplitude = this.high - this.low;
      if (holding ? raw <= this.low + threshold * 0.55 : this.high - raw >= threshold) {
        type = 'release';
        this.down = false;
        this.recent = [{ t, raw }];
        this.low = raw;
      }
    }
    const deltaKpa = raw - this.low;
    const p = Math.max(0, deltaKpa / (threshold * 4));
    return { t, raw, y: raw, base: this.low, deltaKpa, p, contracted: this.down, artifact: false,
      state: this.down ? 'hold' : deltaKpa > threshold / 2 ? 'rise' : 'rest',
      event: type ? { type, t, p } : undefined };
  }
}

/** 每四个可信单拍更新一次。以测试谱为固定锚点，跨局也不会无限漂移。 */
export class PlayLearner {
  private batch: { delta: number; amplitude: number }[] = [];
  constructor(public settings: CivetSettings) {}

  add(delta: number, amplitude: number) {
    const p = this.settings.personal;
    if (!p || !Number.isFinite(delta + amplitude) || Math.abs(delta) > 180 ||
        amplitude < p.threshold || amplitude > p.trialKpa * 10) return;
    this.batch.push({ delta, amplitude });
    if (this.batch.length < 4) return;
    const offsets = this.batch.map(s => s.delta);
    const error = median(offsets);
    const target = thresholdFor(median(this.batch.map(s => s.amplitude)));
    this.batch = [];
    if (median(offsets.map(x => Math.abs(x - error))) > 75) return;
    const offset = this.settings.sensorOffsetMs + clamp(Math.round(error * 0.2), -12, 12);
    const sensorOffsetMs = clamp(offset, Math.max(-500, p.trialOffsetMs - 80), Math.min(500, p.trialOffsetMs + 80));
    const step = clamp((target - p.threshold) * 0.2, -p.threshold * 0.05, p.threshold * 0.05);
    const threshold = clamp(Number((p.threshold + step).toFixed(3)), p.trialKpa * 0.75, p.trialKpa * 1.25);
    if (threshold === p.threshold && sensorOffsetMs === this.settings.sensorOffsetMs) return;
    this.settings = { ...this.settings, sensorOffsetMs, personal: { ...p, threshold, updates: p.updates + 1 } };
  }
}
