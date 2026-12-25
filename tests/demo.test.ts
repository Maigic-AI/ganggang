import { describe, expect, it } from 'vitest';
import { buildDemoChart } from '../src/content/demo';

describe('内置演示曲 · 节拍原点', () => {
  it('meta.offset 与合成音的时间原点一致，每个音符都落在半拍网格上', () => {
    const chart = buildDemoChart();
    expect(chart.meta.offset).toBeCloseTo(0.05, 5);
    const beatSec = 60 / chart.meta.bpm;
    for (const n of chart.notes) {
      const halfBeats = ((n.t - chart.meta.offset!) / beatSec) * 2;
      expect(Math.abs(halfBeats - Math.round(halfBeats))).toBeLessThan(0.005);
    }
  });
});
