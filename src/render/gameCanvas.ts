import { gridLines, type Snap } from '../editor/grid';
import type { Hit } from '../core/judge';
import type { SessionView } from '../core/scheduler';
import type { Grade, Note, PadSkinId } from '../core/types';
import { PixelScene } from './backdrop';
import { beatAt, beatTimes } from './beat';
import { FxLayer } from './fx';
import { PadController } from './pads';
import { pixelText, rgba, snap, sprite } from './sprites';
import type { Theme } from './theme';

export interface EditorView {
  tSong: number;
  duration: number;
  notes: Note[];
  selected: number | null;
  down: boolean;
  bpm: number;
  offset: number;
  grid: Snap;
}

export interface Layout {
  laneX: number;
  laneW: number;
  hitY: number;
  travel: number;
  /** 美术像素边长（CSS px） */
  px: number;
  gemW: number;
  bodyW: number;
  /** 画布高度（CSS px），判定台皮肤判断可用垂直空间用 */
  viewH: number;
}

type NoteState = 'pending' | 'holding' | 'done';

export class GameRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly low = document.createElement('canvas');
  private readonly lctx: CanvasRenderingContext2D = this.low.getContext('2d')!;
  private readonly scene = new PixelScene();
  private readonly fx: FxLayer;
  private readonly pad = new PadController();
  private w = 1;
  private h = 1;
  private _theme: Theme;
  private lastNow = 0;
  private comboPopAt = -10;
  private lastCombo = 0;
  private shakeAmp = 0;
  private shakeOn = true;
  private displayScore = 0;
  private flashAt = -10;
  private missAt = -10;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    theme: Theme,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D 不可用');
    this.ctx = ctx;
    this._theme = theme;
    this.fx = new FxLayer(theme);
    this.resize();
  }

  get theme(): Theme {
    return this._theme;
  }

  setTheme(theme: Theme): void {
    this._theme = theme;
    this.fx.setTheme(theme);
    this.scene.resize(0, 0, theme);
    this.resize();
  }

  setShake(on: boolean): void {
    this.shakeOn = on;
  }

  /** 切换下方判定台外观（花朵 / 双腿） */
  setPadSkin(id: PadSkinId): void {
    this.pad.setSkin(id);
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = rect.width;
    this.h = rect.height;
    const px = this.layout().px;
    this.low.width = Math.max(1, Math.ceil(this.w / px));
    this.low.height = Math.max(1, Math.ceil(this.h / px));
    this.scene.resize(this.low.width, this.low.height, this._theme);
    this.fx.setPixel(px);
  }

  layout(): Layout {
    const laneW = Math.max(140, Math.round(Math.min(this.w * 0.64, this.h * 0.36, 340)));
    const px = Math.min(10, Math.max(3, Math.round(laneW / 24)));
    const laneX = snap((this.w - laneW) / 2, px);
    const hitY = snap(this.h * 0.76, px);
    const gemW = 14 * px;
    return { laneX, laneW, hitY, travel: hitY + gemW / 2, px, gemW, bodyW: 7 * px, viewH: this.h };
  }

  /** 音符头部的 y 坐标 */
  noteY(t: number, tSong: number, approachSec: number, lay: Layout): number {
    return lay.hitY - ((t - tSong) / approachSec) * lay.travel;
  }

  private fontUnit(px: number): number {
    return px >= 6 ? 24 : 12;
  }

  // ---------------- 游戏 ----------------

  render(view: SessionView, approachSec: number, nowSec: number): void {
    const ctx = this.ctx;
    const th = this._theme;
    const lay = this.layout();
    const px = lay.px;
    const u = this.fontUnit(px);
    const dt = this.lastNow ? Math.min(0.1, nowSec - this.lastNow) : 0;
    this.lastNow = nowSec;
    const beat = beatAt(view.tSong, view.meta.bpm, view.meta.offset ?? 0, th.canvas.beatsPerBar);
    const pulse = beat.pulse * th.canvas.beatPulse;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (this.shakeOn && this.shakeAmp > 0.3) {
      ctx.translate(snap((Math.random() * 2 - 1) * this.shakeAmp, 2), snap((Math.random() * 2 - 1) * this.shakeAmp, 2));
    }
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 16);

    this.drawBackdrop(pulse, dt, nowSec);
    this.drawLane(view.tSong, pulse, lay);

    // 节拍线
    const offset = view.meta.offset ?? 0;
    if (view.meta.bpm > 0) {
      const perBeat = 60 / view.meta.bpm;
      const beatsPerBar = th.canvas.beatsPerBar;
      for (const t of beatTimes(view.tSong - perBeat, view.tSong + approachSec + perBeat, view.meta.bpm, offset)) {
        const y = Math.round(this.noteY(t, view.tSong, approachSec, lay));
        if (y < -px || y > this.h) continue;
        const k = Math.round((t - offset) / perBeat);
        const strong = ((k % beatsPerBar) + beatsPerBar) % beatsPerBar === 0;
        const lh = strong ? Math.max(2, Math.round(px / 2)) : 1;
        ctx.fillStyle = strong ? th.canvas.beatLineStrong : th.canvas.beatLine;
        ctx.fillRect(lay.laneX + px, y, lay.laneW - 2 * px, lh);
        if (strong) {
          ctx.fillRect(lay.laneX - 2 * px, y, 2 * px, lh);
          ctx.fillRect(lay.laneX + lay.laneW, y, 2 * px, lh);
        }
      }
    }

    // 判定台（花朵/双腿）画在音符下面：花心对齐判定线，花瓣不会盖住正在落下的宝石
    this.pad.update(dt, view.down, nowSec);
    this.pad.draw(ctx, th, lay, nowSec, pulse, dt);

    for (const nv of view.notes) this.drawNote(nv.note, nv.state, nv.grade, view.tSong, approachSec, lay, pulse, null);

    // 传感器压力条
    if (view.p !== null) this.drawMeter(view.p, lay, u);

    // 命中闪白 / Miss 红边
    const fa = 1 - (nowSec - this.flashAt) / 0.15;
    if (fa > 0) {
      ctx.fillStyle = rgba(th.canvas.flash, fa * 0.3);
      ctx.fillRect(lay.laneX, 0, lay.laneW, lay.hitY + lay.gemW / 2);
    }
    const ma = 1 - (nowSec - this.missAt) / 0.4;
    if (ma > 0) {
      const bands: [number, number][] = [[8, 0.25], [4, 0.4], [2, 0.6]];
      for (const [bw, ba] of bands) {
        ctx.fillStyle = rgba(th.canvas.miss, ma * ba);
        ctx.fillRect(0, 0, bw, this.h);
        ctx.fillRect(this.w - bw, 0, bw, this.h);
      }
    }

    this.fx.step(dt, nowSec);
    this.fx.draw(ctx, nowSec, u);
    ctx.restore();

    // ---------------- HUD ----------------
    const prog = Math.min(1, Math.max(0, view.tSong / Math.max(0.01, view.duration)));
    ctx.fillStyle = th.outline;
    ctx.fillRect(0, 0, this.w, px + 2);
    ctx.fillStyle = th.accent;
    ctx.fillRect(0, 0, Math.round(this.w * prog), px);

    const narrow = this.w < 720;
    if (!narrow) pixelText(ctx, view.meta.title, 2 * px, px + 2 * px + u / 2, { font: th.font, size: u, fill: th.fgMuted, outline: th.outline, align: 'left' });

    this.displayScore += (view.score - this.displayScore) * Math.min(1, dt * 12);
    if (Math.abs(view.score - this.displayScore) < 1) this.displayScore = view.score;
    pixelText(ctx, String(Math.round(this.displayScore)).padStart(7, '0'), this.w - 2 * px, px + 2 * px + u * 0.8, {
      font: th.font,
      size: Math.round(u * 1.5),
      fill: th.fg,
      outline: th.outline,
      align: 'right',
      shadow: 3,
    });
    pixelText(ctx, `${view.accuracy.toFixed(2)}%`, this.w - 2 * px, px + 2 * px + u * 2.3, { font: th.font, size: u, fill: th.fgMuted, outline: th.outline, align: 'right' });

    // 连击：右上角准确率下方，弹跳一下
    if (view.combo !== this.lastCombo) {
      if (view.combo > this.lastCombo) this.comboPopAt = nowSec;
      this.lastCombo = view.combo;
    }
    if (view.combo >= 2) {
      const age = nowSec - this.comboPopAt;
      const pop = age < 0.1 ? 1.25 : 1;
      const digits = String(view.combo).length;
      const size = Math.round(u * (digits >= 3 ? 1.5 : 2) * pop);
      const cx = this.w - 3 * px;
      const cy = px + 2 * px + u * 3.6 + u + (narrow ? u * 1.6 : 0);
      pixelText(ctx, String(view.combo), cx, cy, { font: th.font, size, fill: th.accent, outline: th.outline, shadow: 4, bold: true, align: 'right' });
      pixelText(ctx, 'COMBO', cx, cy + u * 1.6, { font: th.font, size: u, fill: th.fgMuted, outline: th.outline, align: 'right' });
    }

    // 节拍条：当前拍亮起并向上跳一格
    const beatsPerBar = th.canvas.beatsPerBar;
    const bw = 2 * px;
    const gap = px;
    const totalW = beatsPerBar * bw + (beatsPerBar - 1) * gap;
    let bx = snap((this.w - totalW) / 2, px);
    const by = 2 * px + px + (narrow ? u * 3.2 : 0);
    for (let i = 0; i < beatsPerBar; i++) {
      if (i === beat.inBar) {
        const lift = pulse > 0.5 ? px : 0;
        ctx.fillStyle = th.outline;
        ctx.fillRect(bx - 2, by - px - lift - 2, bw + 4, bw + 2 * px + 4);
        ctx.fillStyle = th.accent;
        ctx.fillRect(bx, by - px - lift, bw, bw + 2 * px);
      } else {
        ctx.strokeStyle = rgba(th.fgMuted, 0.7);
        ctx.lineWidth = 2;
        ctx.strokeRect(bx + 1, by - px + 1, bw - 2, bw + 2 * px - 2);
      }
      bx += bw + gap;
    }
  }

  // ---------------- 编辑模式 ----------------

  /** 播放头固定在判定台，网格线随时间滚动 */
  renderEditor(view: EditorView, approachSec: number, nowSec: number): void {
    const ctx = this.ctx;
    const th = this._theme;
    const lay = this.layout();
    const px = lay.px;
    const dt = this.lastNow ? Math.min(0.1, nowSec - this.lastNow) : 0;
    this.lastNow = nowSec;
    const beat = beatAt(view.tSong, view.bpm, view.offset, th.canvas.beatsPerBar);
    const pulse = beat.pulse * th.canvas.beatPulse;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    this.drawBackdrop(pulse, dt, nowSec);
    this.drawLane(view.tSong, pulse, lay);

    for (const g of gridLines(view.tSong - 0.3, view.tSong + approachSec, view.bpm, view.offset, view.grid)) {
      const y = Math.round(this.noteY(g.t, view.tSong, approachSec, lay));
      if (y < 0 || y > this.h) continue;
      ctx.fillStyle = g.strong ? th.canvas.beatLineStrong : th.canvas.beatLine;
      ctx.fillRect(lay.laneX + px, y, lay.laneW - 2 * px, g.strong ? 2 : 1);
    }

    this.pad.update(dt, view.down, nowSec);
    this.pad.draw(ctx, th, lay, nowSec, pulse, dt);

    view.notes.forEach((n, i) => this.drawNote(n, 'pending', null, view.tSong, approachSec, lay, pulse, i === view.selected ? i : null));

    this.fx.step(dt, nowSec);
    ctx.restore();

    // 顶部时间读数
    const u = this.fontUnit(px);
    const text = `${view.tSong.toFixed(2)}s`;
    pixelText(ctx, text, 2 * px, 2 * px + u / 2, { font: th.font, size: u, fill: th.fgMuted, outline: th.outline, align: 'left' });
  }

  // ---------------- 组件 ----------------

  private drawBackdrop(pulse: number, dt: number, nowSec: number): void {
    this.scene.draw(this.lctx, this._theme, nowSec, pulse, dt);
    const px = this.layout().px;
    this.ctx.drawImage(this.low, 0, 0, this.low.width * px, this.low.height * px);
    this.ctx.fillStyle = rgba(this._theme.outline, 0.45);
    this.ctx.fillRect(0, 0, this.w, this.h);
  }

  private drawLane(tSong: number, pulse: number, lay: Layout): void {
    const ctx = this.ctx;
    const th = this._theme;
    const { laneX, laneW, px } = lay;
    ctx.fillStyle = th.canvas.lane;
    ctx.fillRect(laneX, 0, laneW, this.h);
    ctx.fillStyle = rgba(th.outline, 0.5);
    ctx.fillRect(laneX, 0, px, this.h);
    ctx.fillRect(laneX + laneW - px, 0, px, this.h);

    // 护栏：棋盘格随歌曲下移，拍点变亮
    const scroll = Math.floor(tSong * 4);
    for (let r = 0; r * px < this.h + px; r++) {
      const y = r * px;
      for (let side = 0; side < 2; side++) {
        const bx = side === 0 ? laneX - 2 * px : laneX + laneW;
        for (let c = 0; c < 2; c++) {
          const lit = (r + scroll + c + side) % 2 === 0;
          ctx.globalAlpha = lit ? 0.3 + 0.7 * pulse : 0.85;
          ctx.fillStyle = lit ? th.canvas.laneEdgeLit : th.canvas.laneEdge;
          ctx.fillRect(bx + c * px, y, px, px);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawMeter(p: number, lay: Layout, u: number): void {
    const ctx = this.ctx;
    const th = this._theme;
    const px = lay.px;
    const mh = 30 * px;
    const mw = 3 * px;
    const mx = lay.laneX - 3 * px - mw - px;
    const my = lay.hitY + lay.gemW / 2 - mh;
    ctx.fillStyle = th.outline;
    ctx.fillRect(mx - px, my - px, mw + 2 * px, mh + 2 * px);
    ctx.fillStyle = th.canvas.hud.panel;
    ctx.fillRect(mx, my, mw, mh);
    const fill = Math.min(1, Math.max(0, p));
    const fh = px * Math.floor(fill * 30);
    ctx.fillStyle = th.hold;
    ctx.fillRect(mx, my + mh - fh, mw, fh);
    pixelText(ctx, 'P', mx + mw / 2, my - px - u / 2, { font: th.font, size: u, fill: th.fgMuted, outline: th.outline });
  }

  private drawNote(
    note: Note,
    state: NoteState,
    grade: Grade | null,
    tSong: number,
    approachSec: number,
    lay: Layout,
    pulse: number,
    selected: number | null,
  ): void {
    const ctx = this.ctx;
    const th = this._theme;
    const { px } = lay;
    const headY = this.noteY(note.t, tSong, approachSec, lay);
    const tailY = note.type === 'hold' ? this.noteY(note.t + (note.d ?? 0), tSong, approachSec, lay) : headY;
    if (tailY > this.h + lay.gemW || headY < -lay.gemW) return;

    const missed = state === 'done';
    if (missed && grade !== 'miss') return;
    const holding = state === 'holding';
    const cx = lay.laneX + lay.laneW / 2;
    const bodyX = Math.round(cx - lay.bodyW / 2);
    const padTop = lay.hitY + lay.gemW / 2;

    if (note.type === 'hold') {
      const bottom = holding ? Math.min(headY, padTop) : headY;
      this.drawHoldBody(bodyX, lay.bodyW, tailY, bottom, px, holding, missed);
    }

    if (holding) return;
    const squash = pulse > 0.5 && !missed ? px : 0;
    const img = sprite(`${th.id}:${note.type === 'hold' ? 'hold' : 'tap'}`, note.type === 'hold' ? th.canvas.holdHead : th.canvas.tap, note.type === 'hold' ? { ...th.canvas.palette, ...th.canvas.holdPalette } : th.canvas.palette, px);
    ctx.globalAlpha = missed ? 0.45 : 1;
    ctx.drawImage(img, Math.round(cx - lay.gemW / 2), Math.round(headY - lay.gemW / 2 + squash / 2), lay.gemW, lay.gemW - squash);
    ctx.globalAlpha = 1;

    if (selected !== null) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.strokeRect(Math.round(cx - lay.gemW / 2) - 3, Math.round(headY - lay.gemW / 2) - 3, lay.gemW + 6, lay.gemW + 6);
    }
  }

  private drawHoldBody(x: number, w: number, top: number, bottom: number, px: number, lit: boolean, missed: boolean): void {
    const ctx = this.ctx;
    const th = this._theme;
    const hb = th.canvas.holdPalette.b ?? th.hold;
    const hh = th.canvas.holdPalette.h ?? th.hold;
    const hs = th.canvas.holdPalette.s ?? th.hold;
    const h = Math.round(bottom - top);
    if (h < px) return;
    const y = Math.round(top);
    ctx.fillStyle = th.outline;
    ctx.fillRect(x - px, y, w + 2 * px, h);
    ctx.fillStyle = lit ? hh : hb;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = lit ? '#ffffff' : hh;
    ctx.fillRect(x, y, px, h);
    ctx.fillStyle = hs;
    ctx.fillRect(x + w - px, y, px, h);
    const seg = Math.max(1, Math.round(px / 2));
    ctx.fillStyle = rgba(hs, lit ? 0.8 : 0.6);
    for (let sy = y + 4 * px; sy < y + h - px; sy += 4 * px) ctx.fillRect(x, sy, w, seg);
    // 尾端标记
    ctx.fillStyle = lit ? '#ffffff' : hh;
    ctx.fillRect(x, y + px, w, seg);
    if (missed) {
      ctx.fillStyle = rgba(th.outline, 0.5);
      ctx.fillRect(x - px, y, w + 2 * px, h);
    }
  }

  // ---------------- 反馈 ----------------

  addHits(hits: Hit[], nowSec: number): void {
    if (!hits.length) return;
    this.pad.onHits(hits, nowSec);
    const lay = this.layout();
    const th = this._theme;
    const cx = lay.laneX + lay.laneW / 2;
    for (const h of hits) {
      this.fx.burst(cx, lay.hitY - 3 * lay.px, h.grade, nowSec, lay.laneW, h.deltaMs);
      if (h.grade === 'miss') {
        this.missAt = nowSec;
        this.shakeAmp = Math.max(this.shakeAmp, 2.2 * th.canvas.shake);
      } else {
        this.flashAt = nowSec;
        this.shakeAmp = Math.max(this.shakeAmp, (h.grade === 'perfect' ? 1.2 : 0.7) * th.canvas.shake);
      }
    }
  }

  resetFx(): void {
    this.fx.clear();
    this.pad.reset();
    this.lastNow = 0;
    this.comboPopAt = -10;
    this.lastCombo = 0;
    this.displayScore = 0;
    this.shakeAmp = 0;
    this.flashAt = -10;
    this.missAt = -10;
  }
}
