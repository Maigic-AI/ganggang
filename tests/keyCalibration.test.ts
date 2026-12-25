import { describe, expect, it } from 'vitest';
import { AUDIO_OFFSET_LIMIT_MS, summarizeTaps } from '../src/core/keyCalibration';

describe('summarizeTaps · 按键延迟校准汇总', () => {
  it('中位数决定偏差；建议偏移 = 当前偏移 + 中位数', () => {
    const r = summarizeTaps([40, 50, 60, 250, 30], 0, 20);
    expect(r.count).toBe(5);
    expect(r.beats).toBe(20);
    expect(r.medianMs).toBe(50);
    expect(r.suggestedOffsetMs).toBe(50);
    expect(r.meanMs).toBe(86);
  });

  it('偶数个样本取中间两个的平均并四舍五入', () => {
    const r = summarizeTaps([10, 20, 30, 41], 0, 20);
    expect(r.medianMs).toBe(25);
    expect(r.suggestedOffsetMs).toBe(25);
  });

  it('负值 = 偏早，会从当前偏移里减掉', () => {
    const r = summarizeTaps([-30, -40, -50], 20, 20);
    expect(r.medianMs).toBe(-40);
    expect(r.suggestedOffsetMs).toBe(-20);
  });

  it('建议值夹在音频偏移的可调范围内', () => {
    expect(summarizeTaps([800], 0, 20).suggestedOffsetMs).toBe(AUDIO_OFFSET_LIMIT_MS);
    expect(summarizeTaps([-800], 0, 20).suggestedOffsetMs).toBe(-AUDIO_OFFSET_LIMIT_MS);
  });

  it('忽略非有限值', () => {
    const r = summarizeTaps([NaN, 20, Infinity, 30], 0, 20);
    expect(r.count).toBe(2);
    expect(r.medianMs).toBe(25);
  });
});
