import type { AudioEngine } from './audio';
import { chartDuration } from './chart';
import type { Clock } from './clock';
import type { InputEvent, InputProvider } from './input';
import type { Hit, Judge } from './judge';
import type { Chart, GameResult, Grade, Note } from './types';

export interface NoteView {
  note: Note;
  state: 'pending' | 'holding' | 'done';
  grade: Grade | null;
  broken: boolean;
}

export interface SessionView {
  tSong: number;
  duration: number;
  notes: NoteView[];
  combo: number;
  accuracy: number;
  score: number;
  down: boolean;
  /** 最近一次压力值 0..1（仅传感器） */
  p: number | null;
  meta: Chart['meta'];
}

export interface SessionDeps {
  audio: AudioEngine;
  clock: Clock;
  judge: Judge;
  provider: InputProvider;
  buffer: AudioBuffer;
  chart: Chart;
  /** 最后一个音符结束后再等多少秒结算 */
  endPadSec?: number;
}

/**
 * 一局游戏的会话：把输入事件送进判定，按帧推进 Miss/hold 结算，管理暂停/恢复。
 * 不碰 DOM；由 UI 层用 rAF 调用 update() 并渲染 view()。
 */
export class GameSession {
  onPressHit?: (hit: Hit) => void;
  onPause?: () => void;
  readonly judge: Judge;
  private readonly deps: SessionDeps;
  private readonly duration: number;
  private readonly endPadSec: number;
  private unsub: () => void;
  private pendingHits: Hit[] = [];
  private paused = true;
  private started = false;
  private lastP: number | null = null;
  finished = false;
  result: GameResult | null = null;
  pausedAt = 0;

  constructor(deps: SessionDeps) {
    this.deps = deps;
    this.judge = deps.judge;
    this.duration = chartDuration(deps.chart);
    this.endPadSec = deps.endPadSec ?? 1.5;
    this.unsub = deps.provider.onEvent((e) => this.onInput(e));
  }

  private onInput(e: InputEvent): void {
    if (this.paused || this.finished) return;
    if (e.p !== undefined) this.lastP = e.p;
    const hit = e.type === 'press' ? this.judge.onPress(e.tSong) : this.judge.onRelease(e.tSong);
    if (hit) {
      if (e.type === 'press') this.onPressHit?.(hit);
      this.deps.audio.hitSfx(hit.grade);
      this.pendingHits.push(hit);
    } else if (e.type === 'press' && this.judge.lastGhostDeltaMs !== null) {
      // 附近有音符但相差超出判定窗：给一个"落空"提示（带偏早/偏晚毫秒数），并重置 Miss 的视觉反馈
      this.pendingHits.push({ noteIndex: -1, kind: 'ghost', grade: 'miss', tSong: e.tSong, deltaMs: this.judge.lastGhostDeltaMs });
    }
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get isStarted(): boolean {
    return this.started;
  }

  /** 从 offsetSec 开始播放；delaySec 用于倒计时后在未来某个时刻起播 */
  start(offsetSec = 0, delaySec = 0): void {
    this.deps.audio.play(this.deps.buffer, offsetSec, delaySec);
    this.deps.clock.start(offsetSec, delaySec);
    this.pausedAt = offsetSec;
    this.paused = false;
    this.started = true;
  }

  /** 返回暂停时的歌曲位置（原始音频时间） */
  pause(): number {
    if (this.paused) return this.pausedAt;
    this.pausedAt = this.deps.clock.stop();
    this.onPause?.();
    this.deps.audio.stop();
    this.paused = true;
    return this.pausedAt;
  }

  resume(delaySec = 0): void {
    if (!this.paused || this.finished) return;
    this.deps.audio.play(this.deps.buffer, this.pausedAt, delaySec);
    this.deps.clock.start(this.pausedAt, delaySec);
    this.paused = false;
  }

  /** 每帧调用：返回本帧产生的判定（含输入产生的），并检测结束 */
  update(): Hit[] {
    const hits = this.pendingHits;
    this.pendingHits = [];
    if (this.paused || this.finished) return hits;
    const t = this.deps.clock.songTime();
    hits.push(...this.judge.advance(t));
    if (t >= this.duration + this.endPadSec) {
      this.finished = true;
      this.result = this.judge.result(this.duration, true);
    }
    return hits;
  }

  /** 中途退出：按已玩部分结算（rank 固定 D，不保存成绩） */
  abort(): GameResult {
    this.finished = true;
    this.pause();
    return this.judge.result(Math.min(this.deps.clock.songTime(), this.duration), false);
  }

  view(): SessionView {
    const t = this.deps.clock.songTime();
    const notes: NoteView[] = this.judge.notes.map((note, i) => {
      const st = this.judge.states[i]!;
      let state: NoteView['state'] = 'pending';
      if (st.holding) state = 'holding';
      else if (st.head !== null && (note.type !== 'hold' || st.tail !== null)) state = 'done';
      return { note, state, grade: st.head, broken: st.broken };
    });
    return {
      tSong: t,
      duration: this.duration,
      notes,
      combo: this.judge.combo,
      accuracy: this.judge.accuracy,
      score: this.judge.score,
      down: this.deps.provider.isDown(),
      p: this.lastP,
      meta: this.deps.chart.meta,
    };
  }

  dispose(): void {
    this.unsub();
    this.deps.audio.stop();
  }
}
