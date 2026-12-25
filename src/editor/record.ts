import { MIN_GAP, MIN_HOLD } from '../core/chart';
import type { Note } from '../core/types';

/** 按住超过这个时长才算 hold（短按 = tap） */
export const HOLD_MIN_RECORD = 0.3;

export interface RecordResolution {
  notes: Note[];
  /** 新音符是否写入（false = 与已有音符冲突且未开启覆盖） */
  inserted: boolean;
  /** 被新音符覆盖（删除或裁短）的旧音符数量 */
  replaced: number;
}

const endOf = (n: Note) => n.t + (n.type === 'hold' ? (n.d ?? 0) : 0);

/**
 * 决定一个实录音符的时长（秒）：0 = tap；>0 = hold；null = 按得太短忽略。
 *
 * 关键点：按下和抬起的时刻会各自吸附到节拍网格，网格太粗时（1/4 拍 @ 90BPM = 667ms）
 * 一个 0.3~0.5s 的 hold 常常被吸成「起点和终点同一格」→ s1 − s0 = 0 → 整条 hold 变成 tap。
 * 所以当吸附后的时长不足 MIN_HOLD 时，退回到**实际按住的时长**，保证按住 ≥0.3s 的动作一定是 hold。
 */
export function recordedDuration(rawDurSec: number, snappedDurSec: number): number | null {
  if (!(rawDurSec >= 0.05)) return null;
  if (rawDurSec < HOLD_MIN_RECORD) return 0;
  const d = snappedDurSec >= MIN_HOLD ? snappedDurSec : Math.round(rawDurSec * 1000) / 1000;
  return Math.max(MIN_HOLD, d);
}

function sortedInsert(notes: Note[], note: Note): Note[] {
  const out = notes.slice();
  let idx = out.findIndex((n) => n.t > note.t);
  if (idx < 0) idx = out.length;
  out.splice(idx, 0, note);
  return out;
}

/**
 * 把「跟拍录入」生成的一个音符并入现有谱面。
 * 冲突判定：两者的时间区间（hold 含尾端）各向外扩 MIN_GAP 后相交。
 *   - overwrite=false：不改动已有音符，返回 inserted=false（由调用方计数提示）；
 *   - overwrite=true：新音符优先。冲突的旧音符会被覆盖，但**旧 hold 若在候选音符之前开始**，
 *     会先尝试裁短到「候选音符起点 − MIN_GAP」保留下来（裁短后仍 ≥ MIN_HOLD 才保留），
 *     而不是整条删掉。典型场景：录完 hold 紧接着 tap，吸附后两者只差 < MIN_GAP。
 * 纯函数，返回新数组，不修改传入的 notes。
 */
export function mergeRecordedNote(notes: Note[], candidate: Note, overwrite: boolean): RecordResolution {
  const candEnd = endOf(candidate);
  const conflicts = new Set(notes.filter((n) => n.t < candEnd + MIN_GAP - 1e-9 && candidate.t < endOf(n) + MIN_GAP - 1e-9));
  if (conflicts.size === 0) {
    return { notes: sortedInsert(notes, candidate), inserted: true, replaced: 0 };
  }
  if (!overwrite) {
    return { notes, inserted: false, replaced: 0 };
  }
  let replaced = 0;
  const kept: Note[] = [];
  for (const n of notes) {
    if (!conflicts.has(n)) {
      kept.push(n);
      continue;
    }
    replaced++;
    if (n.type === 'hold' && n.t < candidate.t) {
      // +1e-6 抵消浮点误差（如 2.05 - 0.15 - 1 = 0.899999...），向下取整到毫秒保证间隔 ≥ MIN_GAP
      const trimmed = Math.floor((candidate.t - MIN_GAP - n.t) * 1000 + 1e-6) / 1000;
      if (trimmed >= MIN_HOLD) kept.push({ ...n, d: trimmed });
    }
  }
  return { notes: sortedInsert(kept, candidate), inserted: true, replaced };
}
