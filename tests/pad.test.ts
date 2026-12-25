import { describe, expect, it } from 'vitest';
import { PAD_SKINS, PAD_SKIN_OPTIONS, PadController } from '../src/render/pads';

describe('判定台皮肤 · 注册与接口', () => {
  it('花朵（默认）与双腿都已注册并实现 draw()', () => {
    expect(PAD_SKIN_OPTIONS.map((o) => o.value)).toEqual(['flower', 'legs']);
    for (const o of PAD_SKIN_OPTIONS) {
      const skin = PAD_SKINS[o.value];
      expect(skin.id).toBe(o.value);
      expect(typeof skin.draw).toBe('function');
      expect(skin.label.length).toBeGreaterThan(0);
    }
  });
});

describe('PadController · 收紧/放开状态机', () => {
  it('按下很快收紧到 1，松开回落（松开比收紧慢一点）', () => {
    const c = new PadController();
    expect(c.tightness).toBe(0);
    for (let i = 0; i < 60; i++) c.update(1 / 60, true, i / 60);
    expect(c.tightness).toBeGreaterThan(0.95);
    for (let i = 0; i < 60; i++) c.update(1 / 60, false, 1 + i / 60);
    expect(c.tightness).toBeLessThan(0.05);
  });

  it('dt=0 不改变状态（首帧 dt=0 安全）', () => {
    const c = new PadController();
    c.update(0, true, 0);
    expect(c.tightness).toBe(0);
  });

  it('setSkin 切换皮肤；reset 清空收紧状态', () => {
    const c = new PadController();
    c.update(1 / 60, true, 0);
    c.setSkin('legs');
    expect(c.skinId).toBe('legs');
    c.reset();
    expect(c.tightness).toBe(0);
  });

  it('双腿皮肤的动作比花朵更快（更干净利落）', () => {
    const flower = new PadController();
    const legs = new PadController();
    legs.setSkin('legs');
    flower.update(1 / 60, true, 0);
    legs.update(1 / 60, true, 0);
    expect(legs.tightness).toBeGreaterThan(flower.tightness);
    // 双腿皮肤定义了更快的时间常数
    expect(PAD_SKINS.legs.timing?.closeTau).toBeLessThan(0.05);
    expect(PAD_SKINS.legs.timing?.openTau).toBeLessThan(0.12);
  });
});
