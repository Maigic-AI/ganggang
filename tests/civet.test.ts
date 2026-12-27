import { describe, expect, it } from 'vitest';
import { snapTime, gridLines } from '../src/editor/grid';
import { buildPressurePacket, parsePressurePacket } from '../src/providers/civet/parser';
import { DEFAULT_PARAMS, PressurePipeline } from '../src/providers/civet/pipeline';
import {
  buildStartReport,
  buildStopReport,
  buildTare,
  CMD_REPORT,
  CMD_TARE,
  MSG_PRESSURE,
  UUID_MAIN_SERVICE,
  UUID_NOTIFY,
  UUID_WRITE,
  uuid16,
} from '../src/providers/civet/protocol';

describe('协议常量与包构造', () => {
  it('UUID 展开', () => {
    expect(uuid16(0x180c)).toBe('0000180c-0000-1000-8000-00805f9b34fb');
    expect(UUID_MAIN_SERVICE).toBe('0000180c-0000-1000-8000-00805f9b34fb');
    expect(UUID_WRITE).toBe('0000150a-0000-1000-8000-00805f9b34fb');
    expect(UUID_NOTIFY).toBe('0000150b-0000-1000-8000-00805f9b34fb');
  });

  it('0x50 开始上报：17 字节，byte[2]=0xD0', () => {
    const p = buildStartReport(0x02);
    expect(p).toHaveLength(17);
    expect(p[0]).toBe(CMD_REPORT);
    expect(p[1]).toBe(0x02);
    expect(p[2]).toBe(MSG_PRESSURE);
    expect(buildStopReport()[2]).toBe(0x00);
  });

  it('0x66 归零：13 字节，与官方示例 66000000000000000000000002 一致', () => {
    const p = buildTare();
    expect(p).toHaveLength(13);
    expect(p[0]).toBe(CMD_TARE);
    expect([...p].map((b) => b.toString(16).padStart(2, '0')).join('')).toBe('66000000000000000000000002');
  });
});

describe('parsePressurePacket', () => {
  it('解析 byte[8..9] little-endian int16 / 100', () => {
    expect(parsePressurePacket(buildPressurePacket(7.9))).toBe(7.9);
    expect(parsePressurePacket(buildPressurePacket(17.04))).toBe(17.04);
    expect(parsePressurePacket(buildPressurePacket(-3.25))).toBe(-3.25);
    expect(parsePressurePacket(buildPressurePacket(0))).toBe(0);
  });

  it('官方示例字节序列', () => {
    // 官方 TS 示例："D0 01 xx.. 16 03 .." → 0x0316 = 790 → 7.90 kPa
    const bytes = new Uint8Array(17);
    bytes[0] = 0xd0;
    bytes[8] = 0x16;
    bytes[9] = 0x03;
    expect(parsePressurePacket(new DataView(bytes.buffer))).toBe(7.9);
  });

  it('非气压包 / 短包返回 null', () => {
    const short = new Uint8Array(10);
    short[0] = 0xd0;
    expect(parsePressurePacket(new DataView(short.buffer))).toBeNull();
    const other = new Uint8Array(17);
    other[0] = 0x51;
    expect(parsePressurePacket(new DataView(other.buffer))).toBeNull();
  });
});

/** 生成 10 Hz 合成压力序列：kPa(t) 由 env 函数给出 */
function run(pipeline: PressurePipeline, seconds: number, env: (t: number) => number, t0 = 100) {
  const out = [];
  for (let i = 0; i < seconds * 10; i++) {
    const t = t0 + i * 0.1;
    out.push(pipeline.push(t, env(t - t0)));
  }
  return out;
}

const stepEnv = (rise = 0.2) => (t: number) => {
  // 0.5s 起以 rise 秒线性升到 5 kPa，2.5s 起以 rise 秒降回 0
  if (t < 0.5) return 0;
  if (t < 0.5 + rise) return (5 * (t - 0.5)) / rise;
  if (t < 2.5) return 5;
  if (t < 2.5 + rise) return 5 * (1 - (t - 2.5) / rise);
  return 0;
};

describe('PressurePipeline', () => {
  it('静息：p≈0，无事件，噪声 σ 可估计', () => {
    const p = new PressurePipeline({ ...DEFAULT_PARAMS });
    const s = run(p, 5, (t) => Math.sin(t * 50) * 0.02);
    expect(s.every((x) => !x.event && !x.contracted)).toBe(true);
    expect(Math.abs(s.at(-1)!.p)).toBeLessThan(0.05);
    expect(p.noiseSigmaKpa).toBeGreaterThan(0);
  });

  it('一次收缩产生 contract / release，时刻落在穿越点附近', () => {
    const p = new PressurePipeline({ ...DEFAULT_PARAMS });
    const s = run(p, 4, stepEnv());
    const events = s.filter((x) => x.event).map((x) => x.event!);
    expect(events.map((e) => e.type)).toEqual(['contract', 'release']);
    // 原始信号在 0.5 + 0.35×0.2 = 0.57s 穿越 θ_hi=1.75kPa；低通会延后，事件应在 [0.57, 0.57+0.35] 内
    expect(events[0]!.t - 100).toBeGreaterThan(0.55);
    expect(events[0]!.t - 100).toBeLessThan(0.95);
    // 原始在 2.5 + (1−0.175)×0.2 = 2.665s 穿越 θ_lo=0.875kPa
    expect(events[1]!.t - 100).toBeGreaterThan(2.6);
    expect(events[1]!.t - 100).toBeLessThan(3.1);
    expect(Math.max(...s.map((x) => x.p))).toBeGreaterThan(0.9);
  });

  it('滞回：阈值附近抖动不产生连击刷分', () => {
    const p = new PressurePipeline({ ...DEFAULT_PARAMS });
    // 在 θ_hi 附近 ±8% 抖动 3 秒
    const env = (t: number) => (t < 0.5 ? 0 : t < 3.5 ? 1.75 * (1 + 0.08 * Math.sin(t * 40)) : 0);
    const s = run(p, 4.5, env);
    const contracts = s.filter((x) => x.event?.type === 'contract');
    expect(contracts.length).toBeLessThanOrEqual(1);
  });

  it('基线漂移不触发收缩', () => {
    const p = new PressurePipeline({ ...DEFAULT_PARAMS });
    const s = run(p, 12, (t) => Math.min(1.2, t * 0.1));
    expect(s.some((x) => x.event)).toBe(false);
    expect(Math.abs(s.at(-1)!.p)).toBeLessThan(DEFAULT_PARAMS.thetaHi);
  });

  it('单点伪迹被剔除', () => {
    const p = new PressurePipeline({ ...DEFAULT_PARAMS });
    const s = run(p, 3, (t) => (Math.abs(t - 1.5) < 0.001 ? 20 : 0));
    const art = s.find((x) => x.artifact);
    expect(art).toBeDefined();
    expect(art!.y).toBeLessThan(1);
    expect(s.some((x) => x.event)).toBe(false);
  });

  it('reset 后重新初始化基线', () => {
    const p = new PressurePipeline({ ...DEFAULT_PARAMS });
    run(p, 1, () => 3);
    p.reset();
    const s = run(p, 1, () => 3, 200);
    expect(s[0]!.base).toBe(3);
    expect(s.at(-1)!.p).toBe(0);
  });

  it('慢基线漂移不会抬高差分噪声估计（标定阈值用 stepSigma）', () => {
    const p = new PressurePipeline({ ...DEFAULT_PARAMS });
    // 0.1 kPa/s 的预热漂移 + 0.02 kPa 抖动
    run(p, 10, (t) => t * 0.1 + Math.sin(t * 80) * 0.02);
    expect(p.noiseSigmaKpa).toBeGreaterThan(0.1); // 相对基线的方差会把漂移算进去
    expect(p.stepSigmaKpa).toBeLessThan(0.05); // 差分估计不受影响
  });

  it('阶跃（归零 / 重新佩戴）后不会卡死：连续伪迹触发重新同步，且不伪造收缩', () => {
    const p = new PressurePipeline({ ...DEFAULT_PARAMS });
    // 先静息在 8 kPa，然后设备归零：读数瞬间到 0，再静息 2 s，随后正常收缩 5 kPa
    const env = (t: number) => {
      if (t < 1) return 8;
      if (t < 3) return 0;
      if (t < 3.3) return ((t - 3) / 0.3) * 5;
      if (t < 4.3) return 5;
      if (t < 4.6) return 5 * (1 - (t - 4.3) / 0.3);
      return 0;
    };
    const s = run(p, 5.5, env);
    // 旧实现会永久把 raw 当伪迹拒绝；现在最多 artifactResync 帧后跟上
    expect(s.filter((x) => x.artifact).length).toBeLessThanOrEqual(DEFAULT_PARAMS.artifactResync - 1);
    expect(s.at(-1)!.raw).toBe(0);
    expect(Math.abs(s.at(-1)!.p)).toBeLessThan(0.05);
    const events = s.filter((x) => x.event).map((x) => x.event!.type);
    expect(events).toEqual(['contract', 'release']);
  });
});

describe('打谱网格', () => {
  it('snapTime', () => {
    expect(snapTime(0.51, 120, 0, '1/4')).toBe(0.5);
    expect(snapTime(0.19, 120, 0, '1/8')).toBe(0.25);
    expect(snapTime(0.667, 120, 0, '1/8')).toBe(0.75);
    expect(snapTime(0.62, 120, 0, '1/8')).toBe(0.5);
    expect(snapTime(0.1234, 120, 0, 'off')).toBe(0.123);
    expect(snapTime(1.26, 90, 0.05, '1/4')).toBe(1.383);
  });

  it('gridLines 标出拍线与半拍', () => {
    const lines = gridLines(0, 1.0, 120, 0, '1/8');
    expect(lines.map((l) => l.t)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(lines.map((l) => l.strong)).toEqual([true, false, true, false, true]);
    expect(gridLines(0, 1, 120, 0, 'off')).toEqual([]);
  });
});
