import { describe, expect, it } from 'vitest';
import { mergeRecordedNote, recordedDuration } from '../src/editor/record';
import { MIN_GAP } from '../src/core/chart';
import type { Note } from '../src/core/types';

const tap = (t: number): Note => ({ t, type: 'tap' });
const hold = (t: number, d: number): Note => ({ t, type: 'hold', d });

describe('mergeRecordedNote · 跟拍录入并入谱面', () => {
  it('无冲突：按时间顺序插入，不改原数组', () => {
    const notes = [tap(1), tap(3)];
    const r = mergeRecordedNote(notes, tap(2), false);
    expect(r.inserted).toBe(true);
    expect(r.replaced).toBe(0);
    expect(r.notes.map((n) => n.t)).toEqual([1, 2, 3]);
    expect(notes).toEqual([tap(1), tap(3)]);
  });

  it('冲突且未开启覆盖：跳过，不修改谱面', () => {
    const notes = [tap(1), tap(3)];
    const r = mergeRecordedNote(notes, tap(1.05), false);
    expect(r.inserted).toBe(false);
    expect(r.notes).toBe(notes);
    expect(r.notes).toHaveLength(2);
  });

  it('恰好相隔 MIN_GAP 不算冲突（与谱面校验规则一致）', () => {
    const r1 = mergeRecordedNote([tap(1)], tap(1 + MIN_GAP), false);
    expect(r1.inserted).toBe(true);
    expect(r1.notes.map((n) => n.t)).toEqual([1, 1 + MIN_GAP]);
    const r2 = mergeRecordedNote([tap(2)], tap(2 - MIN_GAP), false);
    expect(r2.inserted).toBe(true);
  });

  it('新录 hold 与已有音符冲突（覆盖尾端之后的间隔）', () => {
    const notes = [hold(1, 1), tap(2.3)];
    // 新 tap 落在 1.9s，离 hold 结束 2.0s 只有 0.1s → 冲突
    expect(mergeRecordedNote(notes, tap(1.9), false).inserted).toBe(false);
    // 新 hold 从 2.2 开始：离 hold 结束 2.0 只有 0.2s… 实际 0.2 ≥ 0.15 不冲突；改从 2.1 开始才冲突
    expect(mergeRecordedNote(notes, hold(2.1, 0.4), false).inserted).toBe(false);
  });

  it('开启覆盖：移除所有冲突旧音符并插入新音符', () => {
    const notes = [tap(1), tap(1.2), hold(2, 0.5), tap(5)];
    // 新 tap 1.1 与 1、1.2、2 都冲突（hold 从 2 开始，1.1 + 0.15 = 1.25 不碰 2 → 只冲突前两个）
    const r = mergeRecordedNote(notes, tap(1.1), true);
    expect(r.inserted).toBe(true);
    expect(r.replaced).toBe(2);
    expect(r.notes).toEqual([tap(1.1), hold(2, 0.5), tap(5)]);
  });

  it('覆盖模式下长音符会把被它覆盖的音符全部替换', () => {
    const notes = [tap(1), tap(2), tap(3), tap(4)];
    const r = mergeRecordedNote(notes, hold(1.1, 1.7), true); // 1.1 → 2.8
    expect(r.inserted).toBe(true);
    expect(r.replaced).toBe(2);
    expect(r.notes).toEqual([hold(1.1, 1.7), tap(3), tap(4)]);
  });
});

describe('mergeRecordedNote · 覆盖已有：旧 hold 优先裁短保留', () => {
  it('hold 后紧跟 tap（tap 正好落在 hold 尾端）→ 裁短 hold，而不是把整条 hold 删掉', () => {
    const r = mergeRecordedNote([hold(1, 1)], tap(2), true); // hold: 1 → 2，tap 落在 2.0
    expect(r.inserted).toBe(true);
    expect(r.replaced).toBe(1);
    expect(r.notes).toEqual([hold(1, 0.85), tap(2)]);
  });

  it('tap 落在 hold 结束后 MIN_GAP 以内（2.1）→ 同样裁短 hold 到 tap 前 0.15s', () => {
    const r = mergeRecordedNote([hold(1, 1)], tap(2.1), true);
    expect(r.notes).toEqual([hold(1, 0.95), tap(2.1)]);
  });

  it('tap 落在 hold 中间 → 裁短后仍 ≥ MIN_HOLD 则保留 hold', () => {
    const r = mergeRecordedNote([hold(1, 1)], tap(1.6), true);
    expect(r.notes).toEqual([hold(1, 0.45), tap(1.6)]);
  });

  it('裁短后不足 MIN_HOLD → 才删除旧 hold', () => {
    const r = mergeRecordedNote([hold(1, 0.2)], tap(1.3), true);
    expect(r.replaced).toBe(1);
    expect(r.notes).toEqual([tap(1.3)]);
  });

  it('覆盖关闭时仍然跳过新音符，不改动旧 hold', () => {
    const notes = [hold(1, 1)];
    const r = mergeRecordedNote(notes, tap(2), false);
    expect(r.inserted).toBe(false);
    expect(r.notes).toBe(notes);
  });

  it('裁短后与 tap 的间隔正好是 MIN_GAP，谱面仍然合法', () => {
    const r = mergeRecordedNote([hold(1, 1)], tap(2), true);
    const h = r.notes[0]!;
    const t = r.notes[1]!;
    if (h.type !== 'hold') throw new Error('expected hold');
    const end = h.t + (h.d ?? 0);
    expect(end).toBeCloseTo(1.85, 6);
    expect(t.t - end).toBeCloseTo(MIN_GAP, 6);
  });

  it('候选也是 hold 时同样优先裁短前面的旧 hold', () => {
    const r = mergeRecordedNote([hold(1, 1)], hold(2.05, 0.4), true);
    expect(r.notes).toHaveLength(2);
    expect(r.notes[0]).toEqual(hold(1, 0.9));
    expect(r.notes[1]).toEqual(hold(2.05, 0.4));
  });
});

describe('recordedDuration · 按住 ≥0.3s 的 hold 不再被吸附压成 tap', () => {
  it('按下抬起不足 0.05s → 忽略', () => {
    expect(recordedDuration(0.03, 0)).toBeNull();
  });

  it('0.05s ~ 0.3s → tap（0）', () => {
    expect(recordedDuration(0.05, 0)).toBe(0);
    expect(recordedDuration(0.29, 0.667)).toBe(0);
  });

  it('1/4 吸附把起点终点吸到同一格（snappedDur=0）→ 回退实际按住时长', () => {
    expect(recordedDuration(0.4, 0)).toBe(0.4);
    expect(recordedDuration(0.3, 0)).toBe(0.3);
  });

  it('吸附后时长不足 MIN_HOLD（如 0.1）→ 回退实际按住时长', () => {
    expect(recordedDuration(0.35, 0.1)).toBe(0.35);
  });

  it('吸附后时长合法 → 用吸附后的时长', () => {
    expect(recordedDuration(0.4, 0.6667)).toBeCloseTo(0.6667, 6);
  });

  it('刚好 0.3s 的按住一定得到 ≥ MIN_HOLD 的 hold', () => {
    expect(recordedDuration(0.299, 0.667)).toBe(0);
    expect(recordedDuration(0.3, 0.15)).toBe(0.3);
  });
});
