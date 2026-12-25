import type { Grade } from './types';

/** 浏览器能解码的音频类型（实际支持取决于浏览器编解码器） */
export const AUDIO_EXTENSIONS = ['.mp3', '.ogg', '.wav', '.m4a', '.aac', '.flac', '.opus', '.webm'];

export function audioExtOk(name: string): boolean {
  const lower = name.toLowerCase();
  return AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export class AudioEngine {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  private source: AudioBufferSourceNode | null = null;
  private _volume = 0.8;

  constructor() {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctor({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.gain.value = this._volume;
    this.master.connect(this.ctx.destination);
  }

  get volume(): number {
    return this._volume;
  }

  setVolume(v: number): void {
    this._volume = Math.min(1, Math.max(0, v));
    this.master.gain.setTargetAtTime(this._volume, this.ctx.currentTime, 0.02);
  }

  /** 必须在用户手势（点击/按键）内调用 */
  async ensureRunning(): Promise<void> {
    if (this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        /* 某些浏览器在无手势时拒绝，忽略 */
      }
    }
  }

  decode(blob: Blob): Promise<AudioBuffer> {
    return blob
      .arrayBuffer()
      .then((buf) => this.ctx.decodeAudioData(buf.slice(0)))
      .catch((err) => {
        throw new Error(`音频解码失败：${(err as Error).message ?? err}`);
      });
  }

  /** 整段播放；返回 source 以便停止。rate < 1 为慢速（打谱用） */
  play(buffer: AudioBuffer, offsetSec: number, delaySec = 0, rate = 1): AudioBufferSourceNode {
    this.stop();
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    src.connect(this.master);
    const when = this.ctx.currentTime + delaySec;
    src.start(when, Math.min(Math.max(0, offsetSec), buffer.duration));
    this.source = src;
    return src;
  }

  stop(): void {
    if (this.source) {
      try {
        this.source.stop();
      } catch {
        /* 已停止 */
      }
      this.source.disconnect();
      this.source = null;
    }
  }

  /** 节拍器滴答（标定 / 打谱用） */
  click(atTime: number, accent = false): void {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = accent ? 1500 : 1000;
    gain.gain.setValueAtTime(0, atTime);
    gain.gain.linearRampToValueAtTime(accent ? 0.5 : 0.3, atTime + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.001, atTime + 0.08);
    osc.connect(gain).connect(this.master);
    osc.start(atTime);
    osc.stop(atTime + 0.1);
  }

  /** 命中音效：等级越高音越亮 */
  hitSfx(grade: Grade): void {
    if (grade === 'miss') return;
    const freq = grade === 'perfect' ? 1320 : grade === 'great' ? 990 : 740;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.5, t + 0.06);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.18, t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  /** 界面音效：菜单移动 / 确认 / 返回（方波小喇叭） */
  uiSfx(kind: 'move' | 'ok' | 'back'): void {
    if (this.ctx.state !== 'running') return;
    const seq: [number, number][] = kind === 'move' ? [[880, 0.04]] : kind === 'ok' ? [[1046, 0.05], [1568, 0.08]] : [[660, 0.05], [440, 0.08]];
    let at = this.ctx.currentTime;
    for (const [freq, dur] of seq) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(0.08, at + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc.connect(gain).connect(this.master);
      osc.start(at);
      osc.stop(at + dur + 0.01);
      at += dur;
    }
  }
}
