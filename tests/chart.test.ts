import { describe, expect, it } from 'vitest';
import { buildDemoChart, DEMO_BPM } from '../src/content/demo';
import { CHART_VERSION, chartDuration, countUnits, findOverlap, makeChart, parseChart, serializeChart } from '../src/core/chart';

const meta = { title: '测试', artist: 'a', bpm: 120, offset: 0 };

function raw(notes: unknown[]) {
  return { format: 'gangchart', version: CHART_VERSION, meta, notes };
}

describe('parseChart', () => {
  it('接受合法谱面并按时间排序', () => {
    const chart = parseChart(raw([{ t: 2, type: 'tap' }, { t: 1, type: 'hold', d: 0.5 }]));
    expect(chart.notes.map((n) => n.t)).toEqual([1, 2]);
    expect(chart.notes[0]).toEqual({ t: 1, type: 'hold', d: 0.5 });
    expect(chart.meta.title).toBe('测试');
  });

  it('拒绝错误的 format / version / 空 notes', () => {
    expect(() => parseChart({ ...raw([{ t: 1, type: 'tap' }]), format: 'other' })).toThrow(/format/);
    expect(() => parseChart({ ...raw([{ t: 1, type: 'tap' }]), version: 2 })).toThrow(/version/);
    expect(() => parseChart(raw([]))).toThrow(/notes/);
    expect(() => parseChart(null)).toThrow(/JSON/);
  });

  it('拒绝负时间、坏类型、过短 hold', () => {
    expect(() => parseChart(raw([{ t: -1, type: 'tap' }]))).toThrow(/非负/);
    expect(() => parseChart(raw([{ t: 1, type: 'slide' }]))).toThrow(/tap 或 hold/);
    expect(() => parseChart(raw([{ t: 1, type: 'hold', d: 0.1 }]))).toThrow(/hold/);
    expect(() => parseChart(raw([{ t: 1, type: 'hold' }]))).toThrow(/d 必须是数字/);
  });

  it('拒绝重叠的音符', () => {
    expect(() => parseChart(raw([{ t: 1, type: 'hold', d: 1 }, { t: 1.5, type: 'tap' }]))).toThrow(/间隔不足/);
    expect(findOverlap([{ t: 1, type: 'tap' }, { t: 1.1, type: 'tap' }])).toBe(1);
    expect(findOverlap([{ t: 1, type: 'hold', d: 0.5 }, { t: 1.7, type: 'tap' }])).toBeNull();
  });

  it('round-trip 序列化', () => {
    const chart = makeChart(meta, [{ t: 1.23456, type: 'tap' }, { t: 3, type: 'hold', d: 1.005 }]);
    const again = parseChart(JSON.parse(serializeChart(chart)));
    expect(again).toEqual(chart);
    expect(chart.notes[0]!.t).toBe(1.235);
  });

  it('chartDuration / countUnits', () => {
    const notes = [{ t: 1, type: 'tap' as const }, { t: 2, type: 'hold' as const, d: 1.5 }, { t: 4, type: 'tap' as const }];
    expect(chartDuration(makeChart(meta, notes))).toBe(4);
    expect(countUnits(notes)).toBe(4);
  });
});

describe('内置演示曲谱面', () => {
  it('满足谱面规则且 hold 不与下一音符重叠', () => {
    const chart = buildDemoChart();
    expect(() => parseChart(JSON.parse(JSON.stringify(chart)))).not.toThrow();
    expect(chart.meta.bpm).toBe(DEMO_BPM);
    expect(chart.notes.some((n) => n.type === 'hold')).toBe(true);
    for (let i = 1; i < chart.notes.length; i++) {
      const prev = chart.notes[i - 1]!;
      const end = prev.t + (prev.d ?? 0);
      expect(chart.notes[i]!.t).toBeGreaterThanOrEqual(end + 0.15 - 1e-9);
    }
  });

  it('音符间距适合 10 Hz 传感器（≥ 0.3s）', () => {
    const chart = buildDemoChart();
    for (let i = 1; i < chart.notes.length; i++) {
      expect(chart.notes[i]!.t - chart.notes[i - 1]!.t).toBeGreaterThanOrEqual(0.3);
    }
  });
});
