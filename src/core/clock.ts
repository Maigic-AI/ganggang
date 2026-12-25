/**
 * 以 AudioContext.currentTime 为主时钟，把歌曲时间换算到"听到的时间"域：
 *   songTime = raw − outputLatency − userOffset
 * 判定与画面都用 songTime，这样音符落到判定线的瞬间正好是用户听到该时刻的瞬间。
 */
export class Clock {
  private t0 = 0;
  private startAt = 0;
  private running = false;
  private _userOffsetSec: number;
  /** 播放速率（打谱慢速回放时 < 1） */
  rate = 1;

  constructor(
    private readonly ctx: AudioContext,
    userOffsetSec = 0,
  ) {
    this._userOffsetSec = userOffsetSec;
  }

  get userOffsetSec(): number {
    return this._userOffsetSec;
  }

  setUserOffset(sec: number): void {
    this._userOffsetSec = sec;
  }

  get outputLatency(): number {
    const c = this.ctx as AudioContext & { outputLatency?: number };
    if (typeof c.outputLatency === 'number' && Number.isFinite(c.outputLatency)) return c.outputLatency;
    return this.ctx.baseLatency ?? 0;
  }

  /**
   * 从歌曲时间 atSongTime 开始走；delaySec > 0 表示在音频时间线的 delaySec 秒后才真正开始
   * （用于倒计时期间先把音频排程好）。
   */
  start(atSongTime = 0, delaySec = 0): void {
    this.t0 = this.ctx.currentTime + Math.max(0, delaySec);
    this.startAt = atSongTime;
    this.running = true;
  }

  /** 停止走时，返回此刻的原始音频时间（用于之后恢复） */
  stop(): number {
    const at = this.rawTime();
    this.startAt = at;
    this.running = false;
    return at;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** 不含补偿的音频时间线（用于暂停/恢复的精确定位） */
  rawTime(): number {
    if (!this.running) return this.startAt;
    return (this.ctx.currentTime - this.t0) * this.rate + this.startAt;
  }

  /** "听到"的歌曲时间；delay 期间会略小于起点 */
  songTime(): number {
    return this.rawTime() - this.outputLatency - this._userOffsetSec;
  }
}
