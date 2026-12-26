import {
  MIN_GAP,
  MIN_HOLD,
  chartDuration,
  chartFileName,
  makeChart,
  normalizeNotes,
  parseChart,
  serializeChart,
} from '../core/chart';
import { Clock } from '../core/clock';
import { speedToApproach, type Chart, type Note, type SongEntry } from '../core/types';
import { GameRenderer } from '../render/gameCanvas';
import { downloadText } from '../platform/exportText.web';
import * as db from '../storage/db';
import type { App, LoadingTask } from '../ui/app';
import { clear, h, toast } from '../ui/dom';
import { SNAP_OPTIONS, snapTime, type Snap } from './grid';
import { mergeRecordedNote, recordedDuration } from './record';

const SNAP_STORAGE_KEY = 'gg_editor_snap';
const SNAP_VALUES: Snap[] = ['off', '1/4', '1/8'];

export function openEditor(app: App, song: SongEntry): void {
  const task = app.beginLoading(`正在打开「${song.meta.title}」的编辑器`, '准备音频与草稿…');
  if (!task) return;
  void new Editor(app, song).open(task);
}

class Editor {
  private notes: Note[] = [];
  private selected: number | null = null;
  private dirty = false;
  private playing = false;
  private t = 0;
  private speed = 1;
  /** 默认 1/8 拍（比 1/4 细一半，实录时更不容易冲突）；用户改过会记住 */
  private snap: Snap = '1/8';
  private buffer: AudioBuffer | null = null;
  private clock: Clock | null = null;
  private renderer: GameRenderer | null = null;
  private raf = 0;
  private alive = true;
  private down = false;
  private pressStart = 0;
  private skipped = 0;
  private canvas!: HTMLCanvasElement;
  private listEl!: HTMLElement;
  private timeEl!: HTMLElement;
  private tlFill!: HTMLElement;
  private tlTicks!: HTMLElement;
  private timeline!: HTMLElement;
  // ---- 跟拍录入 ----
  private recording = false;
  /** 冲突时是否用新录音符覆盖旧音符（默认关：跳过并计数） */
  private overwrite = false;
  private recCount = 0;
  private recSkipped = 0;
  private recReplaced = 0;
  private recBtn!: HTMLButtonElement;
  private recStatusEl!: HTMLElement;
  private overwriteBtn!: HTMLButtonElement;
  private countIn: { token: number; timer: number; interval: number } | null = null;
  private countToken = 0;

  constructor(
    private readonly app: App,
    private readonly song: SongEntry,
  ) {}

  async open(task: LoadingTask): Promise<void> {
    const app = this.app;
    const saved = await db.getPref<Snap>(SNAP_STORAGE_KEY);
    if (saved && SNAP_VALUES.includes(saved)) this.snap = saved;
    try {
      await app.audio.ensureRunning();
      if (task.cancelled) return;
      task.setDetail(
        this.song.audioUrl ? '正在加载音频…' : this.song.builtin || this.song.demoAudio ? '正在合成音频…' : '正在解码音频…',
      );
      this.buffer = await app.loadBuffer(this.song);
      if (task.cancelled) return;
      task.setDetail('正在读取草稿…');
      const draft = await db.getDraft(this.song.id);
      if (task.cancelled) return;
      this.notes = (draft ?? this.song.chart.notes).map((n) => ({ ...n }));
    } catch (e) {
      app.endLoading(task);
      toast((e as Error).message);
      return;
    }

    this.canvas = h('canvas', { style: 'position:absolute;top:0;left:0;width:100%;height:100%;touch-action:none' }) as HTMLCanvasElement;
    this.listEl = h('div', { class: 'note-list' });
    this.timeEl = h('div', { class: 'editor-time' }, '0.00s');
    this.tlFill = h('div', { class: 'fill' });
    this.tlTicks = h('div', { style: 'position:absolute;top:0;left:0;width:100%;height:100%' });
    this.timeline = h(
      'div',
      {
        class: 'timeline',
        onclick: (e: MouseEvent) => {
          const r = this.timeline.getBoundingClientRect();
          this.seek(((e.clientX - r.left) / r.width) * this.duration());
        },
      },
      this.tlFill,
      this.tlTicks,
    );

    const playBtn = h('button', { class: 'primary sm editor-play-btn', onclick: () => this.togglePlay() }, '播放');
    this.recBtn = h('button', { class: 'sm rec-btn', onclick: () => this.toggleRecording() }, '● 跟拍录入') as HTMLButtonElement;
    this.recStatusEl = h('div', { class: 'rec-status' }, '点「跟拍录入」开始边听边录');
    this.overwriteBtn = h('button', { class: 'sm toggle' }, '覆盖已有：关') as HTMLButtonElement;
    this.overwriteBtn.addEventListener('click', () => this.toggleOverwrite());
    const speedSel = h(
      'select',
      { onchange: (e: Event) => this.setSpeed(Number((e.target as HTMLSelectElement).value)) },
      ...[0.5, 0.75, 1].map((v) => h('option', { value: v, selected: v === 1 }, `${v}x`)),
    );
    const snapSel = h(
      'select',
      {
        onchange: (e: Event) => {
          this.snap = (e.target as HTMLSelectElement).value as Snap;
          // 记不住也不影响本次使用，因此不提示失败
          void db.setPref(SNAP_STORAGE_KEY, this.snap);
        },
      },
      ...SNAP_OPTIONS.map((o) => h('option', { value: o.value, selected: o.value === this.snap }, o.label)),
    );

    const side = h(
      'div',
      { class: 'editor-side' },
      h('div', { class: 'inline' }, playBtn, this.recBtn),
      this.recStatusEl,
      h('div', { class: 'inline' }, h('button', { class: 'sm', onclick: () => this.seek(this.t - 1) }, '−1s'), h('button', { class: 'sm', onclick: () => this.seek(this.t + 1) }, '+1s'), h('button', { class: 'sm', onclick: () => this.seek(0) }, '回到开头')),
      this.timeEl,
      this.timeline,
      h('div', { class: 'inline' }, h('span', { class: 'hint' }, '速度'), speedSel, h('span', { class: 'hint' }, '吸附'), snapSel),
      h('div', { class: 'inline' }, this.overwriteBtn, h('button', { class: 'sm danger', onclick: () => this.clearAll() }, '清空全部音符')),
      h('div', { class: 'hint' }, '跟拍录入：按 空格 / J / F 或按住画布；短按 tap，按住 ≥0.3s 为 hold。未播放时按空格可在播放头补一个 tap。'),
      h('div', { class: 'hint', id: 'ed-stats' }),
      h(
        'div',
        { class: 'inline' },
        h('button', { class: 'sm', onclick: () => this.adjust(-0.01) }, '−10ms'),
        h('button', { class: 'sm', onclick: () => this.adjust(0.01) }, '+10ms'),
        h('button', { class: 'sm', onclick: () => this.toggleType() }, '转 tap/hold'),
        h('button', { class: 'sm', onclick: () => this.adjustHold(-0.1) }, '长度−0.1'),
        h('button', { class: 'sm', onclick: () => this.adjustHold(0.1) }, '长度+0.1'),
        h('button', { class: 'sm danger', onclick: () => this.removeSelected() }, '删除'),
      ),
      this.listEl,
    );

    const root = h(
      'div',
      { class: 'screen editor-root' },
      h(
        'div',
        { class: 'topbar' },
        h('h1', {}, `打谱 · ${this.song.meta.title}`),
        h(
          'div',
          { class: 'inline' },
          h('button', { class: 'primary sm', onclick: () => void this.testPlay() }, '试玩'),
          h('button', { class: 'sm', onclick: () => void this.saveAsSong() }, '保存为新谱面'),
          h('button', { class: 'sm', onclick: () => this.exportJson() }, '导出 JSON'),
          h('button', { class: 'sm ghost', onclick: () => void this.back() }, '返回'),
        ),
      ),
      h('div', { class: 'editor-body' }, h('div', { class: 'editor-canvas' }, this.canvas), side),
    );
    app.setScreen(root, 'editor');
    app.endLoading(task);

    this.renderer = new GameRenderer(this.canvas, app.theme);
    this.renderer.setPadSkin(app.settings.padSkin);
    this.renderer.resize();
    this.clock = new Clock(app.audio.ctx, app.settings.audioOffsetMs / 1000);

    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('blur', this.onBlur);
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp);

    this.renderList();
    this.updateStats();
    this.updateTime();
    this.frame();
  }

  // ---------------- 播放控制 ----------------

  private duration(): number {
    return this.buffer?.duration ?? this.song.chart.notes[this.song.chart.notes.length - 1]?.t ?? 0;
  }

  private togglePlay(): void {
    if (this.recording) {
      this.stopRecording();
      return;
    }
    if (this.playing) this.pause();
    else this.play();
  }

  private play(): void {
    if (!this.buffer || !this.clock) return;
    if (this.t >= this.duration() - 0.05) this.t = 0;
    this.playing = true;
    this.clock.rate = this.speed;
    this.app.audio.play(this.buffer, this.t, 0, this.speed);
    this.clock.start(this.t);
    this.updatePlayBtn();
  }

  private pause(): void {
    if (!this.clock) return;
    if (this.recording) {
      this.stopRecording();
      return;
    }
    this.t = this.clock.stop();
    this.app.audio.stop();
    this.playing = false;
    this.updatePlayBtn();
  }

  private seek(t: number): void {
    if (this.recording) this.stopRecording();
    this.t = Math.min(Math.max(0, t), this.duration());
    if (this.playing) {
      this.app.audio.stop();
      this.play();
    } else {
      this.renderOnce();
    }
    this.updateTime();
  }

  private setSpeed(v: number): void {
    this.speed = v;
    if (this.playing) {
      this.pause();
      this.play();
    }
  }

  private updatePlayBtn(): void {
    const btn = document.querySelector('.editor-play-btn') as HTMLButtonElement | null;
    if (btn) btn.textContent = this.playing ? '暂停' : '播放';
  }

  // ---------------- 跟拍录入 ----------------

  private toggleRecording(): void {
    if (this.recording) this.stopRecording();
    else this.startRecording();
  }

  /** 开始跟拍录入：3 声滴答倒计时后自动开始播放，期间按拍自动生成音符 */
  private startRecording(): void {
    if (!this.buffer || !this.clock) return;
    if (this.playing) this.pause();
    if (this.t >= this.duration() - 0.2) {
      this.t = 0;
      this.renderOnce();
      this.updateTime();
    }
    this.cancelCountIn();
    this.recording = true;
    this.recCount = 0;
    this.recSkipped = 0;
    this.recReplaced = 0;
    this.down = false;
    this.updateRecUi();
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.beginCountIn(3, () => {
      if (!this.alive || !this.recording) return;
      this.play();
      this.setRecStatus();
    });
  }

  private stopRecording(): void {
    if (!this.recording) return;
    this.recording = false;
    this.down = false;
    this.cancelCountIn();
    if (this.playing) this.pause();
    this.updateRecUi();
    this.setRecStatus(
      `本次跟拍录入结束：新增 ${this.recCount} 个音符${this.recReplaced ? `，覆盖/裁短 ${this.recReplaced} 个旧音符` : ''}${this.recSkipped ? `，跳过 ${this.recSkipped} 个冲突` : ''}。`,
    );
  }

  /** 3-2-1 倒计时：按音频时钟排程滴声，结束后回调开始播放 */
  private beginCountIn(seconds: number, done: () => void): void {
    this.cancelCountIn();
    const token = ++this.countToken;
    const ctx = this.app.audio.ctx;
    const t0 = ctx.currentTime + 0.05;
    for (let k = 0; k < seconds; k++) this.app.audio.click(t0 + k, false);
    const started = performance.now();
    const tick = () => {
      if (token !== this.countToken) return;
      const left = seconds - (performance.now() - started) / 1000;
      this.recStatusEl.textContent = left > 0.05 ? `准备… ${Math.max(1, Math.ceil(left))}（滴声结束后开始，听到音乐再按拍）` : '开始！';
    };
    tick();
    const interval = window.setInterval(tick, 100);
    const timer = window.setTimeout(() => {
      window.clearInterval(interval);
      if (token !== this.countToken) return;
      this.countIn = null;
      done();
    }, seconds * 1000);
    this.countIn = { token, timer, interval };
  }

  private cancelCountIn(): void {
    this.countToken++;
    if (!this.countIn) return;
    window.clearTimeout(this.countIn.timer);
    window.clearInterval(this.countIn.interval);
    this.countIn = null;
  }

  private toggleOverwrite(): void {
    this.overwrite = !this.overwrite;
    this.overwriteBtn.classList.toggle('on', this.overwrite);
    this.overwriteBtn.textContent = `覆盖已有：${this.overwrite ? '开' : '关'}`;
    if (!this.recording) {
      this.recStatusEl.textContent = this.overwrite
        ? '覆盖已开启：新录音符优先，冲突的旧 hold 会尽量裁短保留。'
        : '覆盖已关闭：冲突的新录音符会被跳过并计数。';
    }
  }

  private updateRecUi(): void {
    if (!this.recBtn) return;
    this.recBtn.textContent = this.recording ? '■ 停止录入' : '● 跟拍录入';
    this.recBtn.classList.toggle('rec-on', this.recording);
    this.updatePlayBtn();
  }

  /** 实录中的实时状态：已记数量 / 覆盖 / 跳过冲突 */
  private setRecStatus(finalText?: string): void {
    if (!this.recStatusEl) return;
    if (finalText !== undefined) {
      this.recStatusEl.textContent = finalText;
      return;
    }
    if (!this.recording) return;
    const parts = [`实录中 · 已记 ${this.recCount} 个`];
    if (this.recReplaced) parts.push(`覆盖/裁短 ${this.recReplaced} 个`);
    if (this.recSkipped) parts.push(`跳过冲突 ${this.recSkipped} 个`);
    this.recStatusEl.textContent = parts.join(' · ');
  }

  /** 合并一个实录音符：「覆盖已有」关闭→冲突跳过并计数；开启→替换冲突的旧音符 */
  private insertRecorded(t: number, d: number): void {
    if (t < 0 || t > this.duration()) return;
    const dur = d >= MIN_HOLD ? Math.round(d * 1000) / 1000 : 0;
    const candidate: Note = dur > 0 ? { t, type: 'hold', d: dur } : { t, type: 'tap' };
    const res = mergeRecordedNote(this.notes, candidate, this.overwrite);
    if (!res.inserted) {
      this.skipped++;
      this.recSkipped++;
      this.updateStats();
      this.setRecStatus();
      return;
    }
    this.notes = res.notes;
    this.recCount++;
    this.recReplaced += res.replaced;
    this.selected = this.notes.indexOf(candidate);
    this.dirty = true;
    this.renderList();
    this.updateStats();
    this.setRecStatus();
  }

  private clearAll(): void {
    if (!this.notes.length) {
      toast('当前谱面没有音符');
      return;
    }
    if (!window.confirm(`清空当前谱面全部 ${this.notes.length} 个音符？此操作不可撤销。`)) return;
    if (this.recording) this.stopRecording();
    this.notes = [];
    this.selected = null;
    this.dirty = true;
    this.renderList();
    this.updateStats();
    this.setRecStatus('已清空全部音符。');
  }

  // ---------------- 打点 ----------------

  private onPointerDown = (e: PointerEvent): void => {
    e.preventDefault();
    this.press();
  };

  private onPointerUp = (): void => this.release();

  private onKey = (e: KeyboardEvent): void => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
    if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyF') {
      e.preventDefault();
      if (!e.repeat) this.press();
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      this.seek(this.t - (e.shiftKey ? 5 : 1));
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      this.seek(this.t + (e.shiftKey ? 5 : 1));
    } else if (e.code === 'Delete' || e.code === 'Backspace') {
      if (this.selected !== null) {
        e.preventDefault();
        this.removeSelected();
      }
    } else if (e.code === 'Escape') {
      e.preventDefault();
      if (this.recording) this.stopRecording();
      else if (this.playing) this.pause();
      else this.back();
    } else if (e.code === 'KeyP') {
      this.togglePlay();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyF') this.release();
  };

  private now(): number {
    return this.clock?.songTime() ?? this.t;
  }

  private press(): void {
    if (this.down) return;
    this.down = true;
    if (!this.playing) {
      // 未播放：在播放头手动补一个 tap（跟拍录入的倒计时阶段忽略）
      if (this.recording) {
        this.down = false;
        return;
      }
      this.insert(this.snapT(this.t), 0);
      return;
    }
    // 普通「播放」只用于试听，不写入谱面；只有跟拍录入时才记录
    if (!this.recording) {
      this.down = false;
      return;
    }
    this.pressStart = this.now();
  }

  private release(): void {
    if (!this.down) return;
    this.down = false;
    if (!this.playing || !this.recording) return;
    const end = this.now();
    const start = this.pressStart;
    const dur = end - start;
    if (dur < 0.05) return;
    const s0 = this.snapT(start);
    const s1 = this.snapT(end);
    // 短按 → tap；按住 ≥0.3s → hold。吸附把 hold 压没时退回实际按住时长，避免被记成 tap
    const d = recordedDuration(dur, s1 - s0);
    if (d === null) return;
    this.insertRecorded(s0, d);
  }

  private snapT(t: number): number {
    return snapTime(Math.max(0, t), this.song.chart.meta.bpm, this.song.chart.meta.offset ?? 0, this.snap);
  }

  private insert(t: number, d: number): void {
    if (t < 0 || t > this.duration()) return;
    let dur = d >= MIN_HOLD ? Math.round(d * 1000) / 1000 : 0;
    const idx = this.notes.findIndex((n) => n.t > t);
    const insertAt = idx < 0 ? this.notes.length : idx;
    const prev = this.notes[insertAt - 1];
    const next = this.notes[insertAt];
    const prevEnd = prev ? prev.t + (prev.d ?? 0) : -Infinity;
    // 长音符太长时自动截短到下一个音符之前
    if (next && t + dur > next.t - MIN_GAP) dur = Math.floor((next.t - MIN_GAP - t) * 1000) / 1000;
    if (dur < MIN_HOLD) dur = 0;
    if (prev && t < prevEnd + MIN_GAP) {
      this.skipped++;
      this.updateStats();
      return;
    }
    const note: Note = dur > 0 ? { t, type: 'hold', d: dur } : { t, type: 'tap' };
    this.notes.splice(insertAt, 0, note);
    this.selected = insertAt;
    this.dirty = true;
    this.renderList();
    this.updateStats();
  }

  // ---------------- 列表编辑 ----------------

  private renderList(): void {
    clear(this.listEl);
    this.notes.forEach((n, i) => {
      const item = h(
        'div',
        {
          class: 'note-item' + (i === this.selected ? ' selected' : ''),
          onclick: () => {
            this.selected = i;
            this.seek(Math.max(0, n.t - 1.5));
            this.renderList();
          },
        },
        h('span', { class: 'idx' }, `#${i + 1}`),
        h('span', { class: 'time' }, `${n.t.toFixed(3)}s`),
        h('span', { class: 'type ' + n.type }, n.type === 'hold' ? `hold ${((n.d ?? 0) * 1000).toFixed(0)}ms` : 'tap'),
      );
      this.listEl.appendChild(item);
    });
    const sel = this.listEl.querySelector('.selected');
    sel?.scrollIntoView({ block: 'nearest' });

    // 时间轴上的音符刻度
    const total = Math.max(0.01, this.duration());
    clear(this.tlTicks);
    for (const n of this.notes) {
      const tick = h('div', { class: 'tick' + (n.type === 'hold' ? ' hold' : ''), style: `left:${(n.t / total) * 100}%` });
      this.tlTicks.appendChild(tick);
    }
  }

  private updateStats(): void {
    const el = document.getElementById('ed-stats');
    if (!el) return;
    const holds = this.notes.filter((n) => n.type === 'hold').length;
    el.textContent = `${this.notes.length} 个音符（${holds} 个长音符）· 谱面时长 ${chartDuration(this.chart()).toFixed(1)}s${this.skipped ? ` · 跳过 ${this.skipped} 个冲突` : ''}`;
  }

  private adjust(delta: number): void {
    if (this.selected === null) return;
    const n = this.notes[this.selected]!;
    const next = this.notes[this.selected + 1];
    const prev = this.notes[this.selected - 1];
    let t = Math.round((n.t + delta) * 1000) / 1000;
    if (t < 0) t = 0;
    if (prev && t < prev.t + (prev.d ?? 0) + MIN_GAP) return;
    if (next && t + (n.d ?? 0) > next.t - MIN_GAP) return;
    n.t = t;
    if (next && n.t > next.t) {
      this.notes.sort((a, b) => a.t - b.t);
      this.selected = this.notes.indexOf(n);
    }
    this.dirty = true;
    this.renderList();
    this.updateStats();
  }

  private adjustHold(delta: number): void {
    if (this.selected === null) return;
    const n = this.notes[this.selected]!;
    if (n.type !== 'hold') return;
    const next = this.notes[this.selected + 1];
    let d = Math.round(((n.d ?? MIN_HOLD) + delta) * 1000) / 1000;
    if (d < MIN_HOLD) d = MIN_HOLD;
    if (next && n.t + d > next.t - MIN_GAP) d = Math.floor((next.t - MIN_GAP - n.t) * 1000) / 1000;
    n.d = Math.max(MIN_HOLD, d);
    this.dirty = true;
    this.renderList();
    this.updateStats();
  }

  private toggleType(): void {
    if (this.selected === null) return;
    const n = this.notes[this.selected]!;
    const next = this.notes[this.selected + 1];
    if (n.type === 'tap') {
      let d = 0.5;
      if (next && n.t + d > next.t - MIN_GAP) d = Math.floor((next.t - MIN_GAP - n.t) * 1000) / 1000;
      if (d < MIN_HOLD) {
        toast('后面太近，放不下长音符');
        return;
      }
      this.notes[this.selected] = { t: n.t, type: 'hold', d };
    } else {
      this.notes[this.selected] = { t: n.t, type: 'tap' };
    }
    this.dirty = true;
    this.renderList();
    this.updateStats();
  }

  private removeSelected(): void {
    if (this.selected === null) return;
    this.notes.splice(this.selected, 1);
    this.selected = null;
    this.dirty = true;
    this.renderList();
    this.updateStats();
  }

  // ---------------- 输出 ----------------

  private chart(): Chart {
    return makeChart({ ...this.song.chart.meta }, normalizeNotes(this.notes));
  }

  private validate(): Chart | null {
    try {
      return parseChart(JSON.parse(JSON.stringify(this.chart())));
    } catch (e) {
      toast((e as Error).message);
      return null;
    }
  }

  private exportJson(): void {
    const chart = this.validate();
    if (!chart) return;
    downloadText(chartFileName(chart.meta.title), serializeChart(chart));
    toast('已导出谱面 JSON');
  }

  private async saveAsSong(): Promise<void> {
    const chart = this.validate();
    if (!chart) return;
    const entry: SongEntry = this.song.builtin
      ? {
          id: db.newSongId(),
          meta: { ...chart.meta },
          chart,
          ...(this.song.audioUrl ? { audioUrl: this.song.audioUrl } : { demoAudio: true }),
          createdAt: Date.now(),
        }
      : { ...this.song, chart };
    if (!(await db.saveSong(entry))) {
      toast('保存失败：当前环境的本地存储不可用');
      return;
    }
    await db.clearDraft(this.song.id);
    this.dirty = false;
    this.close();
    toast(this.song.builtin ? '已保存为新歌曲（可在选歌列表游玩）' : '已更新这首歌的谱面');
    void this.app.showSelect();
  }

  /** 试玩：先存草稿并关闭编辑器（卸载按键监听），退出试玩后重新打开 */
  private async testPlay(): Promise<void> {
    const chart = this.validate();
    if (!chart) return;
    this.pause();
    if (!(await db.saveDraft(this.song.id, this.notes))) toast('草稿未能保存：当前环境的本地存储不可用');
    this.dirty = false;
    this.close();
    void this.app.startPlay(this.song, chart, { record: false, leadInSec: 2, onExit: () => this.app.openEditorFor(this.song) });
  }

  // ---------------- 生命周期 ----------------

  private async back(): Promise<void> {
    if (this.dirty) {
      if (this.notes.length) {
        if (!(await db.saveDraft(this.song.id, this.notes))) toast('草稿未能保存：当前环境的本地存储不可用');
      } else await db.clearDraft(this.song.id);
    }
    this.close();
    void this.app.showSelect();
  }

  private close(): void {
    this.alive = false;
    this.cancelCountIn();
    this.recording = false;
    cancelAnimationFrame(this.raf);
    this.app.audio.stop();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('blur', this.onBlur);
    this.canvas?.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
  }

  private onResize = (): void => this.renderer?.resize();

  /** 失焦时按键抬起可能收不到：清掉按下状态，避免之后按拍被卡住 */
  private onBlur = (): void => {
    this.down = false;
  };

  private updateTime(): void {
    if (this.timeEl) this.timeEl.textContent = `${this.t.toFixed(2)}s / ${this.duration().toFixed(1)}s`;
    if (this.tlFill) this.tlFill.style.width = `${(this.t / Math.max(0.01, this.duration())) * 100}%`;
  }

  private renderOnce(): void {
    if (!this.renderer || !this.clock) return;
    this.renderer.renderEditor(
      { tSong: this.t, duration: this.duration(), notes: this.notes, selected: this.selected, down: this.down, bpm: this.song.chart.meta.bpm, offset: this.song.chart.meta.offset ?? 0, grid: this.snap },
      speedToApproach(this.app.settings.speedLevel),
      performance.now() / 1000,
    );
  }

  private frame = (): void => {
    if (!this.alive) return;
    if (this.playing && this.clock) {
      this.t = this.clock.songTime();
      if (this.t >= this.duration()) this.pause();
      this.updateTime();
      // 播放时列表高亮跟随播放头之前最近的一个音符
      if (this.selected === null || this.notes[this.selected] === undefined || this.notes[this.selected]!.t > this.t) {
        let idx = -1;
        for (let i = 0; i < this.notes.length; i++) if (this.notes[i]!.t <= this.t) idx = i;
        if (idx >= 0 && idx !== this.selected) {
          this.selected = idx;
          this.renderList();
        }
      }
    }
    this.renderOnce();
    this.raf = requestAnimationFrame(this.frame);
  };
}
