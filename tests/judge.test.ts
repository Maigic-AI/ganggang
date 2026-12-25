import { describe, expect, it } from 'vitest';
import { Judge } from '../src/core/judge';
import { JUDGE_WINDOWS, rankFor, type Note } from '../src/core/types';

const W = JUDGE_WINDOWS.standard;
const mk = (notes: Note[], extra: { missGraceSec?: number } = {}) => new Judge(notes, { windows: W, ...extra });

describe('Judge · tap', () => {
  const notes: Note[] = [{ t: 1, type: 'tap' }, { t: 2, type: 'tap' }];

  it('按偏移评级', () => {
    const j = mk(notes);
    expect(j.onPress(1.0)?.grade).toBe('perfect');
    expect(j.onPress(2.08)?.grade).toBe('great');
    const j2 = mk(notes);
    expect(j2.onPress(1.12)?.grade).toBe('ok');
    expect(j2.onPress(2.3)).toBeNull(); // 空按不罚
    expect(j2.counts).toEqual({ perfect: 0, great: 0, ok: 1, miss: 0 });
  });

  it('选最近的未判定音符', () => {
    const j = mk([{ t: 1, type: 'tap' }, { t: 1.25, type: 'tap' }]);
    expect(j.onPress(1.13)?.noteIndex).toBe(1);
    const j2 = mk([{ t: 1, type: 'tap' }, { t: 1.25, type: 'tap' }]);
    expect(j2.onPress(1.11)?.noteIndex).toBe(0);
    expect(mk(notes).onPress(1.6)).toBeNull(); // 两个音符都超出窗口
  });

  it('超过窗口记 Miss，连击清零', () => {
    const j = mk(notes);
    j.onPress(1);
    expect(j.combo).toBe(1);
    const hits = j.advance(2 + W.ok / 1000 + 0.001);
    expect(hits.map((h) => h.grade)).toEqual(['miss']);
    expect(j.combo).toBe(0);
    expect(j.counts.miss).toBe(1);
  });

  it('迟到宽限：missGraceSec 内到达的事件仍可判定', () => {
    const one: Note[] = [{ t: 2, type: 'tap' }];
    const j = mk(one, { missGraceSec: 0.6 });
    expect(j.advance(2.3)).toEqual([]);
    expect(j.onPress(2.05)?.grade).toBe('perfect');
    const j2 = mk(one, { missGraceSec: 0.6 });
    expect(j2.advance(2 + W.ok / 1000 + 0.6 - 0.01)).toEqual([]);
    expect(j2.advance(2 + W.ok / 1000 + 0.6 + 0.01)).toHaveLength(1);
    expect(j2.counts.miss).toBe(1);
  });
});

describe('Judge · hold', () => {
  const notes: Note[] = [{ t: 1, type: 'hold', d: 1 }, { t: 3, type: 'tap' }];

  it('撑到结束：尾部与头部同 grade', () => {
    const j = mk(notes);
    j.onPress(1);
    const hits = j.advance(2.01);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ kind: 'tail', grade: 'perfect' });
    expect(j.counts.perfect).toBe(2);
    expect(j.combo).toBe(2);
  });

  it('提前松开：尾部 Miss 并断连击', () => {
    const j = mk(notes);
    j.onPress(1);
    const hit = j.onRelease(1.5);
    expect(hit).toMatchObject({ kind: 'tail', grade: 'miss' });
    expect(j.states[0]!.broken).toBe(true);
    expect(j.combo).toBe(0);
    expect(j.counts).toEqual({ perfect: 1, great: 0, ok: 0, miss: 1 });
  });

  it('尾部宽限内松开仍算完成', () => {
    const j = mk(notes);
    j.onPress(1.08);
    expect(j.states[0]!.head).toBe('great');
    expect(j.onRelease(1.95)).toMatchObject({ kind: 'tail', grade: 'great' });
  });

  it('头部漏掉则头尾都 Miss', () => {
    const j = mk(notes);
    j.advance(1 + W.ok / 1000 + 0.01);
    expect(j.counts.miss).toBe(2);
    expect(j.advance(3 + W.ok / 1000 + 0.01)).toHaveLength(1);
    expect(j.counts.miss).toBe(3);
  });
});

describe('Judge · 分数与评级', () => {
  it('全 Perfect = 1000000 / 100% / SS', () => {
    const notes: Note[] = [{ t: 1, type: 'tap' }, { t: 2, type: 'hold', d: 0.5 }, { t: 3, type: 'tap' }];
    const j = mk(notes);
    j.onPress(1);
    j.onPress(2);
    j.advance(2.6);
    j.onPress(3);
    const r = j.result(3, true);
    expect(r.score).toBe(1_000_000);
    expect(r.accuracy).toBe(100);
    expect(r.rank).toBe('SS');
    expect(r.totalUnits).toBe(4);
    expect(r.maxCombo).toBe(4);
  });

  it('中途退出不給评级', () => {
    const j = mk([{ t: 1, type: 'tap' }]);
    j.onPress(1);
    const r = j.result(1, false);
    expect(r.rank).toBe('D');
  });

  it('rankFor 阈值', () => {
    expect(rankFor(99)).toBe('SS');
    expect(rankFor(95)).toBe('S');
    expect(rankFor(90)).toBe('A');
    expect(rankFor(80)).toBe('B');
    expect(rankFor(70)).toBe('C');
    expect(rankFor(69.9)).toBe('D');
  });
});

describe('Judge · 按键时机诊断（发现整体偏早/偏晚）', () => {
  it('命中头部记录偏差（毫秒，正 = 偏晚）并汇总进 result.timing', () => {
    const j = mk([{ t: 1, type: 'tap' }, { t: 2, type: 'tap' }, { t: 3, type: 'tap' }]);
    expect(j.onPress(1.03)?.deltaMs).toBe(30);
    expect(j.onPress(1.99)?.deltaMs).toBe(-10);
    const st = j.timingStats();
    expect(st).toEqual({ avgMs: 10, count: 2, ghostCount: 0, combinedMs: 10 });
    expect(j.result(3, false).timing).toEqual(st);
  });

  it('超出窗口但附近有音符的按键记为"落空"，优先归到刚漏掉的音符（晚按）', () => {
    const j = mk([{ t: 1, type: 'tap' }, { t: 1.5, type: 'tap' }, { t: 2, type: 'tap' }]);
    j.advance(1.2); // 1.0 已漏
    expect(j.counts.miss).toBe(1);
    // 1.3：离漏掉的 1.0 有 300ms，离下一个 1.5 只有 200ms → 应归为对 1.0 的"晚按"
    expect(j.onPress(1.3)).toBeNull();
    expect(j.lastGhostDeltaMs).toBe(300);
    expect(j.timingStats()).toEqual({ avgMs: null, count: 0, ghostCount: 1, combinedMs: 300 });
  });

  it('早按的落空按键归到最近的待判定音符（负值 = 偏早）', () => {
    const j = mk([{ t: 2, type: 'tap' }]);
    expect(j.onPress(1.5)).toBeNull();
    expect(j.lastGhostDeltaMs).toBe(-500);
    expect(j.timingStats().ghostCount).toBe(1);
  });

  it('附近没有音符的乱按不记录落空；命中后清除 lastGhostDeltaMs', () => {
    const j = mk([{ t: 1, type: 'tap' }, { t: 3, type: 'tap' }]);
    expect(j.onPress(2.2)).toBeNull();
    expect(j.lastGhostDeltaMs).toBeNull();
    expect(j.timingStats()).toEqual({ avgMs: null, count: 0, ghostCount: 0, combinedMs: null });
    expect(j.onPress(1.02)?.deltaMs).toBe(20);
    expect(j.lastGhostDeltaMs).toBeNull();
  });
});
