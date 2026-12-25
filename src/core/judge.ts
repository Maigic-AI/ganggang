import type { Counts, GameResult, Grade, JudgeWindows, Note, Rank, TimingStats } from './types';
import { GRADE_WEIGHT, rankFor } from './types';

export type HitKind = 'head' | 'tail' | 'ghost';

export interface Hit {
  noteIndex: number;
  kind: HitKind;
  grade: Grade;
  tSong: number;
  /** 按键相对音符的偏差（毫秒；正 = 偏晚）。头部命中与落空（ghost）按键才有 */
  deltaMs?: number;
}

export interface NoteJudgeState {
  head: Grade | null;
  tail: Grade | null;
  holding: boolean;
  broken: boolean;
}

export interface JudgeOptions {
  windows: JudgeWindows;
  /** 尾部宽限：在结束前这么多秒内松开仍算完成 */
  tailGraceSec?: number;
  /** 迟到宽限：输入事件可能晚于动作到达，Miss 推迟这么多秒再判 */
  missGraceSec?: number;
}

export class Judge {
  readonly notes: Note[];
  readonly states: NoteJudgeState[];
  readonly windows: JudgeWindows;
  readonly tailGraceSec: number;
  readonly missGraceSec: number;
  readonly totalUnits: number;
  readonly counts: Counts = { perfect: 0, great: 0, ok: 0, miss: 0 };
  combo = 0;
  maxCombo = 0;
  activeHold = -1;

  private weightSum = 0;
  private judged = 0;
  private cursor = 0;
  /** 有效命中（仅头部）的按键偏差（毫秒） */
  private hitDeltas: number[] = [];
  /** 落在判定窗口之外、但附近有音符的按键偏差（毫秒） */
  private ghostDeltas: number[] = [];
  /** 最近一次落空按键相对最近音符的偏差（毫秒）；本次按键命中或附近没有音符时为 null */
  lastGhostDeltaMs: number | null = null;

  constructor(notes: Note[], options: JudgeOptions) {
    this.notes = notes;
    this.windows = { ...options.windows };
    this.tailGraceSec = options.tailGraceSec ?? 0.1;
    this.missGraceSec = options.missGraceSec ?? 0;
    this.states = notes.map(() => ({ head: null, tail: null, holding: false, broken: false }));
    this.totalUnits = notes.reduce((n, note) => n + (note.type === 'hold' ? 2 : 1), 0);
  }

  /** 半宽（秒） */
  private get okWin(): number {
    return this.windows.ok / 1000;
  }

  private gradeFor(deltaSec: number): Grade {
    const ms = Math.abs(deltaSec) * 1000;
    if (ms <= this.windows.perfect) return 'perfect';
    if (ms <= this.windows.great) return 'great';
    return 'ok';
  }

  private apply(grade: Grade): void {
    this.counts[grade]++;
    this.judged++;
    this.weightSum += GRADE_WEIGHT[grade];
    if (grade === 'miss') {
      this.combo = 0;
    } else {
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    }
  }

  onPress(tSong: number): Hit | null {
    this.lastGhostDeltaMs = null;
    const win = this.okWin;
    let best = -1;
    let bestDelta = Infinity;
    for (let i = this.cursor; i < this.notes.length; i++) {
      const n = this.notes[i]!;
      if (n.t > tSong + win) break;
      if (this.states[i]!.head !== null) continue;
      const delta = Math.abs(n.t - tSong);
      if (delta <= win && delta < bestDelta) {
        best = i;
        bestDelta = delta;
      }
    }
    if (best < 0) {
      this.recordGhost(tSong);
      return null;
    }

    const grade = this.gradeFor(this.notes[best]!.t - tSong);
    const deltaMs = Math.round((tSong - this.notes[best]!.t) * 1000);
    const st = this.states[best]!;
    st.head = grade;
    this.hitDeltas.push(deltaMs);
    this.apply(grade);
    if (this.notes[best]!.type === 'hold') {
      st.holding = true;
      this.activeHold = best;
    }
    return { noteIndex: best, kind: 'head', grade, tSong, deltaMs };
  }

  /**
   * 落空按键归因：按键附近有音符、但相差超过 OK 窗口时记录下来，
   * 用于告诉玩家"偏早/偏晚多少毫秒"并给出音频偏移建议。
   * 优先归到刚被漏掉的音符（晚按），否则归到最近的待判定音符（早按）。
   */
  private recordGhost(tSong: number): void {
    let missed: Note | null = null;
    let missedDelta = Infinity;
    let pending: Note | null = null;
    let pendingDelta = Infinity;
    for (let i = 0; i < this.notes.length; i++) {
      const n = this.notes[i]!;
      if (n.t > tSong + 0.6) break;
      const head = this.states[i]!.head;
      if (head !== null && head !== 'miss') continue;
      const delta = Math.abs(n.t - tSong);
      if (delta > 0.6) continue;
      if (head === 'miss') {
        if (delta < missedDelta) {
          missed = n;
          missedDelta = delta;
        }
      } else if (delta < pendingDelta) {
        pending = n;
        pendingDelta = delta;
      }
    }
    const target = missed ?? pending;
    if (!target) return;
    const delta = Math.round((tSong - target.t) * 1000);
    this.ghostDeltas.push(delta);
    this.lastGhostDeltaMs = delta;
  }

  onRelease(tSong: number): Hit | null {
    const i = this.activeHold;
    if (i < 0) return null;
    const n = this.notes[i]!;
    const st = this.states[i]!;
    const end = n.t + (n.d ?? 0);
    st.holding = false;
    this.activeHold = -1;

    if (tSong < end - this.tailGraceSec) {
      st.tail = 'miss';
      st.broken = true;
      this.apply('miss');
      return { noteIndex: i, kind: 'tail', grade: 'miss', tSong };
    }
    const grade = st.head ?? 'ok';
    st.tail = grade;
    this.apply(grade);
    return { noteIndex: i, kind: 'tail', grade, tSong };
  }

  private completeHold(i: number, tSong: number): Hit {
    const st = this.states[i]!;
    const grade = st.head ?? 'ok';
    st.holding = false;
    st.tail = grade;
    this.activeHold = -1;
    this.apply(grade);
    return { noteIndex: i, kind: 'tail', grade, tSong };
  }

  private missNote(i: number, tSong: number): Hit {
    const st = this.states[i]!;
    st.head = 'miss';
    this.apply('miss');
    if (this.notes[i]!.type === 'hold') {
      st.tail = 'miss';
      this.apply('miss');
    }
    return { noteIndex: i, kind: 'head', grade: 'miss', tSong };
  }

  private isResolved(i: number): boolean {
    const st = this.states[i]!;
    if (st.head === null) return false;
    return this.notes[i]!.type !== 'hold' || st.tail !== null;
  }

  /** 推进到 tSong：漏掉的音符记 Miss，到点的 hold 结算尾部 */
  advance(tSong: number): Hit[] {
    const hits: Hit[] = [];
    const deadline = tSong - this.okWin - this.missGraceSec;

    for (let i = this.cursor; i < this.notes.length; i++) {
      const n = this.notes[i]!;
      if (n.t >= deadline) break;
      if (this.isResolved(i)) continue;
      if (this.states[i]!.head === null && i !== this.activeHold) {
        hits.push(this.missNote(i, tSong));
      }
    }
    while (this.cursor < this.notes.length && this.isResolved(this.cursor)) this.cursor++;

    if (this.activeHold >= 0) {
      const n = this.notes[this.activeHold]!;
      const end = n.t + (n.d ?? 0);
      if (tSong >= end) hits.push(this.completeHold(this.activeHold, end));
    }
    return hits;
  }

  /** 已判定单元的准确率（0..100），用于实时显示 */
  get accuracy(): number {
    return this.judged ? (this.weightSum / this.judged) * 100 : 100;
  }

  /** 按全部单元计算的最终准确率 */
  get finalAccuracy(): number {
    return this.totalUnits ? (this.weightSum / this.totalUnits) * 100 : 100;
  }

  get score(): number {
    return this.totalUnits ? Math.round((this.weightSum / this.totalUnits) * 1_000_000) : 0;
  }

  get judgedUnits(): number {
    return this.judged;
  }

  /** 按键时机统计（命中偏差 + 落空偏差），供界面诊断与偏移校准 */
  timingStats(): TimingStats {
    const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
    const combined = [...this.hitDeltas, ...this.ghostDeltas];
    return {
      avgMs: avg(this.hitDeltas),
      count: this.hitDeltas.length,
      ghostCount: this.ghostDeltas.length,
      combinedMs: avg(combined),
    };
  }

  result(playedSeconds: number, completed: boolean): GameResult {
    const accuracy = this.finalAccuracy;
    return {
      counts: { ...this.counts },
      score: this.score,
      accuracy,
      maxCombo: this.maxCombo,
      rank: completed ? rankFor(accuracy) : ('D' as Rank),
      totalUnits: this.totalUnits,
      judgedUnits: this.judged,
      playedSeconds,
      completed,
      timing: this.timingStats(),
    };
  }
}
