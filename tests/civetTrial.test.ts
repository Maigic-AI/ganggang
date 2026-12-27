import { describe, expect, it } from 'vitest';
import { CIVET_SETTINGS_DEFAULT as settings } from '../src/core/types';
import { DEFAULT_PARAMS, PressurePipeline } from '../src/providers/civet/pipeline';
import { analyzeTrial, trialChart, trialCsv, type TrialSample } from '../src/providers/civet/trial';

function synth(delay: number, peak = 4, valley = 0): TrialSample[] {
  const pipeline = new PressurePipeline({ ...DEFAULT_PARAMS });
  return Array.from({ length: 290 }, (_, i) => {
    const time = i / 10;
    const age = Math.min(...trialChart.notes.map(n => time - n.t - delay).filter(dt => dt >= -0.001));
    const raw = age < 0.29 ? peak : age < 0.65 ? valley : 0;
    const event = pipeline.push(time, raw).event;
    return { time, raw, press: event?.type === 'contract' ? event.t : undefined };
  });
}

describe('灵猫测试谱', () => {
  it('导出本局原始气压、按压时间、目标拍点及设备参数', () => {
    const rows = trialCsv([{ time: 2.3, raw: 3, press: 2.1 }, { time: 2.4, raw: 2 }], settings, true).split('\n');
    expect(rows[1]).toBe('2.3000,3,2.1000,2,5,0.5,0.35,0.5,0,100,200,300,1,0.7');
    expect(rows[2]).toContain('2.4000,2,,2,');
  });
  it('不重复叠加已有延迟补偿', () => {
    const current = { ...settings, sensorOffsetMs: 150 };
    const samples = synth(0.2).map(s => ({ ...s, press: s.press === undefined ? undefined : s.press - 0.15 }));
    const { best } = analyzeTrial(samples, current);
    expect(best!.settings.sensorOffsetMs).toBeGreaterThan(100);
    expect(best!.settings.sensorOffsetMs).toBeLessThanOrEqual(200);
  });
  it('按相同输入回放，改善短双拍且不增加多余按压', () => {
    const { actual, best } = analyzeTrial(synth(0.1), settings);
    expect(actual.singles).toBe(6);
    expect(actual.doubles[2]!.complete).toBe(0);
    expect(best!.result.doubles[2]!.complete).toBe(2);
    expect(best!.result.hits).toBe(18);
    expect(best!.result.extra).toBe(0);
    expect(best!.settings.sensorOffsetMs).toBe(100);
    expect(best!.result.perfect).toBe(18);
  });
  it('全程静息、持续保持和不足四个单拍时不生成建议', () => {
    expect(analyzeTrial(synth(0, 0), settings).best).toBeNull();
    const held = synth(0, 0).map(s => ({ ...s, raw: s.time < 2 ? 0 : 4 }));
    expect(analyzeTrial(held, settings).best).toBeNull();
    expect(analyzeTrial(synth(0).map(s => s.time < 6 ? s : { time: s.time, raw: 0 }), settings).best).toBeNull();
  });
  it('中断、空数据或丢包时保留原配置', () => {
    expect(analyzeTrial([], settings).best).toBeNull();
    expect(analyzeTrial(synth(0.1), settings, true).best).toBeNull();
    expect(analyzeTrial(synth(0.1).filter(s => s.time < 15 || s.time > 16), settings).best).toBeNull();
  });
  it('气压未回落时不虚构第二拍', () => {
    const { best } = analyzeTrial(synth(0.1, 4, 4), settings);
    expect(best!.result.doubles[2]!.complete).toBe(0);
  });
  it('部分回落后再次上升可独立命中，不依赖绝对底压', () => {
    const samples = synth(0.1, 4, 2).map(s => ({ ...s, raw: s.raw + 17 }));
    const { best } = analyzeTrial(samples, settings);
    expect(best!.result.hits).toBe(18);
    expect(best!.settings.personal?.threshold).toBe(1);
  });
});
